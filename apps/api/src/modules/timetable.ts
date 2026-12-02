import { SlotSchema, SubstitutionSchema, WEEKDAYS, todayISO } from '@erp/shared';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { Router } from 'express';
import { db, schema } from '../db';
import { audit } from '../lib/audit';
import { me, requirePerm } from '../lib/auth';
import { badRequest, conflict, notFound, parse } from '../lib/errors';
import { notifyUsers } from '../lib/notify';

export const timetable = Router();

const slotSelect = {
  id: schema.timetableSlots.id,
  sectionId: schema.timetableSlots.sectionId,
  day: schema.timetableSlots.day,
  periodId: schema.timetableSlots.periodId,
  periodNo: schema.periods.number,
  startTime: schema.periods.startTime,
  endTime: schema.periods.endTime,
  subjectId: schema.timetableSlots.subjectId,
  subject: schema.subjects.name,
  teacherId: schema.timetableSlots.teacherId,
  teacher: schema.staff.name,
  section: sql<string>`(select c.name || ' ' || s.name from sections s join classes c on c.id = s.class_id where s.id = ${schema.timetableSlots.sectionId})`,
};

const slotQuery = () =>
  db
    .select(slotSelect)
    .from(schema.timetableSlots)
    .innerJoin(schema.periods, eq(schema.periods.id, schema.timetableSlots.periodId))
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.timetableSlots.subjectId))
    .innerJoin(schema.staff, eq(schema.staff.id, schema.timetableSlots.teacherId));

timetable.get('/periods', async (req, res) => {
  res.json(await db.select().from(schema.periods).where(eq(schema.periods.schoolId, me(req).schoolId)).orderBy(schema.periods.number));
});

timetable.get('/section/:sectionId', requirePerm('timetable:view'), async (req, res) => {
  const sid = me(req).schoolId;
  const slots = await slotQuery()
    .where(and(eq(schema.timetableSlots.schoolId, sid), eq(schema.timetableSlots.sectionId, String(req.params.sectionId))))
    .orderBy(schema.timetableSlots.day, schema.periods.number);
  res.json({ days: WEEKDAYS, slots });
});

timetable.get('/teacher/:staffId', requirePerm('timetable:view'), async (req, res) => {
  const u = me(req);
  const staffId = req.params.staffId === 'me' ? u.staffId : String(req.params.staffId);
  if (!staffId) throw badRequest('No staff profile linked to this account');
  const slots = await slotQuery()
    .where(and(eq(schema.timetableSlots.schoolId, u.schoolId), eq(schema.timetableSlots.teacherId, staffId)))
    .orderBy(schema.timetableSlots.day, schema.periods.number);
  res.json({ days: WEEKDAYS, slots });
});

/** Today's classes for the signed-in teacher, including substitutions assigned to them */
timetable.get('/today', async (req, res) => {
  const u = me(req);
  const date = String(req.query.date ?? todayISO());
  const day = new Date(`${date}T00:00:00`).getDay(); // 0 = Sunday
  if (!u.staffId || day === 0) {
    res.json({ date, classes: [] });
    return;
  }
  const own = await slotQuery().where(and(eq(schema.timetableSlots.teacherId, u.staffId), eq(schema.timetableSlots.day, day)));
  const subs = await db.select().from(schema.substitutions).where(and(eq(schema.substitutions.schoolId, u.schoolId), eq(schema.substitutions.date, date)));
  const givenAway = new Set(subs.filter((s) => s.substituteTeacherId !== u.staffId).map((s) => s.slotId));
  const taken = subs.filter((s) => s.substituteTeacherId === u.staffId).map((s) => s.slotId);
  const extra = taken.length ? await slotQuery().where(inArray(schema.timetableSlots.id, taken)) : [];
  const classes = [...own.filter((s) => !givenAway.has(s.id)), ...extra.map((s) => ({ ...s, substitution: true }))].sort((a, b) => a.periodNo - b.periodNo);
  res.json({ date, classes });
});

/** Create or replace the slot at (section, day, period), rejecting teacher clashes */
timetable.put('/slots', requirePerm('timetable:edit'), async (req, res) => {
  const b = parse(SlotSchema, req.body);
  const sid = me(req).schoolId;
  const [sec, per, sub, tea] = await Promise.all([
    db.query.sections.findFirst({ where: and(eq(schema.sections.id, b.sectionId), eq(schema.sections.schoolId, sid)) }),
    db.query.periods.findFirst({ where: and(eq(schema.periods.id, b.periodId), eq(schema.periods.schoolId, sid)) }),
    db.query.subjects.findFirst({ where: and(eq(schema.subjects.id, b.subjectId), eq(schema.subjects.schoolId, sid)) }),
    db.query.staff.findFirst({ where: and(eq(schema.staff.id, b.teacherId), eq(schema.staff.schoolId, sid)) }),
  ]);
  if (!sec || !per || !sub || !tea) throw badRequest('Section, period, subject or teacher not found');
  const clash = await slotQuery().where(
    and(eq(schema.timetableSlots.teacherId, b.teacherId), eq(schema.timetableSlots.day, b.day), eq(schema.timetableSlots.periodId, b.periodId), ne(schema.timetableSlots.sectionId, b.sectionId)),
  );
  if (clash.length) throw conflict(`${tea.name} already teaches ${clash[0]!.section} in period ${per.number} on ${WEEKDAYS[b.day - 1]}`);
  const existing = await db.query.timetableSlots.findFirst({
    where: and(eq(schema.timetableSlots.sectionId, b.sectionId), eq(schema.timetableSlots.day, b.day), eq(schema.timetableSlots.periodId, b.periodId)),
  });
  const [row] = existing
    ? await db.update(schema.timetableSlots).set({ subjectId: b.subjectId, teacherId: b.teacherId }).where(eq(schema.timetableSlots.id, existing.id)).returning()
    : await db.insert(schema.timetableSlots).values({ ...b, schoolId: sid }).returning();
  await audit(req, existing ? 'update' : 'create', 'timetable_slots', row!.id, existing ?? null, b);
  res.json(row);
});

timetable.delete('/slots/:id', requirePerm('timetable:edit'), async (req, res) => {
  const r = await db
    .delete(schema.timetableSlots)
    .where(and(eq(schema.timetableSlots.id, String(req.params.id)), eq(schema.timetableSlots.schoolId, me(req).schoolId)))
    .returning();
  if (!r.length) throw notFound();
  await audit(req, 'delete', 'timetable_slots', String(req.params.id), r[0], null);
  res.status(204).end();
});

/** Teachers free in that period on that day (not teaching, not already substituting, not on leave) */
timetable.get('/substitutions/suggest', requirePerm('timetable:edit'), async (req, res) => {
  const slotId = String(req.query.slotId);
  const date = String(req.query.date ?? todayISO());
  const slot = await db.query.timetableSlots.findFirst({ where: and(eq(schema.timetableSlots.id, slotId), eq(schema.timetableSlots.schoolId, me(req).schoolId)) });
  if (!slot) throw notFound('Slot not found');
  const free = await db
    .select({ id: schema.staff.id, name: schema.staff.name, designation: schema.staff.designation })
    .from(schema.staff)
    .where(
      and(
        eq(schema.staff.schoolId, slot.schoolId),
        eq(schema.staff.status, 'active'),
        ne(schema.staff.id, slot.teacherId),
        sql`not exists(select 1 from timetable_slots t where t.teacher_id = ${schema.staff.id} and t.day = ${slot.day} and t.period_id = ${slot.periodId})`,
        sql`not exists(select 1 from substitutions s join timetable_slots t on t.id = s.slot_id where s.substitute_teacher_id = ${schema.staff.id} and s.date = ${date} and t.period_id = ${slot.periodId})`,
        sql`not exists(select 1 from leave_requests l where l.staff_id = ${schema.staff.id} and l.status = 'approved' and ${date} between l.from_date and l.to_date)`,
        sql`exists(select 1 from timetable_slots t where t.teacher_id = ${schema.staff.id})`,
      ),
    )
    .orderBy(schema.staff.name);
  res.json(free);
});

timetable.post('/substitutions', requirePerm('timetable:edit'), async (req, res) => {
  const b = parse(SubstitutionSchema, req.body);
  const sid = me(req).schoolId;
  const slot = await slotQuery().where(and(eq(schema.timetableSlots.id, b.slotId), eq(schema.timetableSlots.schoolId, sid)));
  if (!slot.length) throw notFound('Slot not found');
  const s = slot[0]!;
  if (new Date(`${b.date}T00:00:00`).getDay() !== s.day) throw badRequest(`That slot is on ${WEEKDAYS[s.day - 1]}, not on ${b.date}`);
  const busy = await db
    .select({ id: schema.timetableSlots.id })
    .from(schema.timetableSlots)
    .where(and(eq(schema.timetableSlots.teacherId, b.substituteTeacherId), eq(schema.timetableSlots.day, s.day), eq(schema.timetableSlots.periodId, s.periodId)));
  if (busy.length) throw conflict('That teacher is teaching another class in this period');
  const [row] = await db
    .insert(schema.substitutions)
    .values({ schoolId: sid, slotId: b.slotId, date: b.date, substituteTeacherId: b.substituteTeacherId })
    .onConflictDoUpdate({ target: [schema.substitutions.slotId, schema.substitutions.date], set: { substituteTeacherId: b.substituteTeacherId } })
    .returning();
  const sub = await db.query.staff.findFirst({ where: eq(schema.staff.id, b.substituteTeacherId) });
  if (sub?.userId) {
    await notifyUsers(sid, [sub.userId], {
      title: 'Substitution assigned',
      body: `${s.section} · ${s.subject} · period ${s.periodNo} on ${b.date}`,
      data: { type: 'substitution', slotId: s.id, date: b.date },
    });
  }
  await audit(req, 'create', 'substitutions', row!.id, null, b);
  res.status(201).json(row);
});
