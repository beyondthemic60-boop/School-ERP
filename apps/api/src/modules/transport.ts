import { LocationPingSchema, todayISO } from '@erp/shared';
import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../lib/audit';
import { hasPerm, me, requirePerm } from '../lib/auth';
import { badRequest, forbidden, notFound, parse } from '../lib/errors';
import { guardianUserIds, notifyUsers } from '../lib/notify';
import { familyStudentIds } from '../lib/scope';

export const transport = Router();

const NEAR_STOP_METRES = 1000;

/** Great-circle distance in metres */
export function haversine(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

transport.get('/overview', requirePerm('transport:view'), async (req, res) => {
  const sid = me(req).schoolId;
  const routes = await db
    .select({
      id: schema.routes.id,
      name: schema.routes.name,
      annualFee: schema.routes.annualFee,
      vehicle: schema.vehicles.regNo,
      vehicleId: schema.vehicles.id,
      driver: schema.vehicles.driverName,
      driverPhone: schema.vehicles.driverPhone,
      capacity: schema.vehicles.capacity,
      students: sql<number>`(select count(*) from students st join stops sp on sp.id = st.transport_stop_id where sp.route_id = ${schema.routes.id} and st.status = 'active')::int`,
      lastSeen: sql<string | null>`(select max(at) from vehicle_locations vl where vl.vehicle_id = ${schema.vehicles.id})`,
    })
    .from(schema.routes)
    .leftJoin(schema.vehicles, eq(schema.vehicles.id, schema.routes.vehicleId))
    .where(eq(schema.routes.schoolId, sid))
    .orderBy(schema.routes.name);
  const stops = await db
    .select({
      id: schema.stops.id,
      routeId: schema.stops.routeId,
      name: schema.stops.name,
      sortOrder: schema.stops.sortOrder,
      pickupTime: schema.stops.pickupTime,
      // table-qualified: single-table selects render columns without a prefix
      students: sql<number>`(select count(*) from students st where st.transport_stop_id = stops.id and st.status = 'active')::int`,
    })
    .from(schema.stops)
    .where(eq(schema.stops.schoolId, sid))
    .orderBy(schema.stops.sortOrder);
  res.json(routes.map((r) => ({ ...r, stops: stops.filter((s) => s.routeId === r.id) })));
});

/** Assign a student to a stop; optionally add the route's transport fee as a fee line */
transport.post('/assign', requirePerm('transport:edit'), async (req, res) => {
  const b = parse(z.object({ studentId: z.string().uuid(), stopId: z.string().uuid().nullable(), addFee: z.boolean().default(false), dueDate: z.string().optional() }), req.body);
  const sid = me(req).schoolId;
  const s = await db.query.students.findFirst({ where: and(eq(schema.students.id, b.studentId), eq(schema.students.schoolId, sid)) });
  if (!s) throw notFound('Student not found');
  let route: typeof schema.routes.$inferSelect | undefined;
  if (b.stopId) {
    const stop = await db.query.stops.findFirst({ where: and(eq(schema.stops.id, b.stopId), eq(schema.stops.schoolId, sid)) });
    if (!stop) throw notFound('Stop not found');
    route = await db.query.routes.findFirst({ where: eq(schema.routes.id, stop.routeId) });
    if (route?.vehicleId) {
      const v = await db.query.vehicles.findFirst({ where: eq(schema.vehicles.id, route.vehicleId) });
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.students)
        .innerJoin(schema.stops, eq(schema.stops.id, schema.students.transportStopId))
        .where(and(eq(schema.stops.routeId, route.id), eq(schema.students.status, 'active')));
      if (v?.capacity && n >= v.capacity && s.transportStopId === null) throw badRequest(`The bus on ${route.name} is full (${v.capacity} seats)`);
    }
  }
  await db.update(schema.students).set({ transportStopId: b.stopId }).where(eq(schema.students.id, s.id));
  if (b.addFee && route?.annualFee && Number(route.annualFee) > 0) {
    await db.insert(schema.studentFees).values({ schoolId: sid, studentId: s.id, title: `Transport · ${route.name}`, amount: route.annualFee, dueDate: b.dueDate ?? todayISO() });
  }
  await audit(req, 'update', 'students', s.id, { transportStopId: s.transportStopId }, { transportStopId: b.stopId });
  res.json({ ok: true });
});

/**
 * Location ping from the driver app or a GPS device integration.
 * When the bus comes within 1 km of a stop, parents of children at that stop get one alert per day.
 */
transport.post('/location', async (req, res) => {
  const b = parse(LocationPingSchema, req.body);
  const u = me(req);
  if (!hasPerm(req, 'transport:edit') && !u.roles.includes('transport_manager')) throw forbidden();
  const v = await db.query.vehicles.findFirst({ where: and(eq(schema.vehicles.id, b.vehicleId), eq(schema.vehicles.schoolId, u.schoolId)) });
  if (!v) throw notFound('Vehicle not found');
  await db.insert(schema.vehicleLocations).values({ schoolId: u.schoolId, vehicleId: v.id, lat: b.lat, lng: b.lng });
  const near = await db
    .select({ id: schema.stops.id, name: schema.stops.name, lat: schema.stops.lat, lng: schema.stops.lng })
    .from(schema.stops)
    .innerJoin(schema.routes, eq(schema.routes.id, schema.stops.routeId))
    .where(and(eq(schema.routes.vehicleId, v.id), isNotNull(schema.stops.lat), isNotNull(schema.stops.lng)));
  let alerted = 0;
  for (const stop of near) {
    if (haversine(b.lat, b.lng, stop.lat!, stop.lng!) > NEAR_STOP_METRES) continue;
    const [{ already }] = await db
      .select({ already: sql<number>`count(*)::int` })
      .from(schema.notifications)
      .where(and(eq(schema.notifications.schoolId, u.schoolId), sql`${schema.notifications.data}->>'stopId' = ${stop.id}`, sql`${schema.notifications.sentAt}::date = current_date`));
    if (already) continue;
    const kids = await db.select({ id: schema.students.id }).from(schema.students).where(and(eq(schema.students.transportStopId, stop.id), eq(schema.students.status, 'active')));
    const parents = await guardianUserIds(kids.map((k) => k.id));
    alerted += await notifyUsers(u.schoolId, parents.map((p) => p.userId), {
      title: 'Bus is nearby',
      body: `The bus is about ${Math.round(NEAR_STOP_METRES / 1000)} km from ${stop.name}.`,
      data: { type: 'bus', stopId: stop.id, vehicleId: v.id },
    });
  }
  res.status(201).json({ ok: true, parentsAlerted: alerted });
});

transport.get('/vehicles/:id/location', requirePerm('transport:view'), async (req, res) => {
  const loc = await db.query.vehicleLocations.findFirst({
    where: and(eq(schema.vehicleLocations.vehicleId, String(req.params.id)), eq(schema.vehicleLocations.schoolId, me(req).schoolId)),
    orderBy: desc(schema.vehicleLocations.at),
  });
  res.json(loc ?? null);
});

/** Parent view: the child's route, stop, pickup time and the bus's latest position */
transport.get('/my-bus/:studentId', async (req, res) => {
  const studentId = String(req.params.studentId);
  if (!(await familyStudentIds(req)).includes(studentId) && !hasPerm(req, 'transport:view')) throw forbidden();
  const s = await db.query.students.findFirst({ where: and(eq(schema.students.id, studentId), eq(schema.students.schoolId, me(req).schoolId)) });
  if (!s?.transportStopId) {
    res.json(null);
    return;
  }
  const [row] = await db
    .select({
      stop: schema.stops.name,
      pickupTime: schema.stops.pickupTime,
      stopLat: schema.stops.lat,
      stopLng: schema.stops.lng,
      route: schema.routes.name,
      vehicleId: schema.vehicles.id,
      vehicle: schema.vehicles.regNo,
      driver: schema.vehicles.driverName,
      driverPhone: schema.vehicles.driverPhone,
    })
    .from(schema.stops)
    .innerJoin(schema.routes, eq(schema.routes.id, schema.stops.routeId))
    .leftJoin(schema.vehicles, eq(schema.vehicles.id, schema.routes.vehicleId))
    .where(eq(schema.stops.id, s.transportStopId));
  const loc = row?.vehicleId
    ? await db.query.vehicleLocations.findFirst({ where: eq(schema.vehicleLocations.vehicleId, row.vehicleId), orderBy: desc(schema.vehicleLocations.at) })
    : null;
  res.json({
    ...row,
    location: loc ? { lat: loc.lat, lng: loc.lng, at: loc.at } : null,
    distanceMetres: loc && row?.stopLat && row?.stopLng ? Math.round(haversine(loc.lat, loc.lng, row.stopLat, row.stopLng)) : null,
  });
});
