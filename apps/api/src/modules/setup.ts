import { ROLES } from '@erp/shared';
import bcrypt from 'bcryptjs';
import { and, count, eq, inArray } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../lib/audit';
import { me, requirePerm } from '../lib/auth';
import { badRequest, conflict, notFound, parse } from '../lib/errors';
import { normalizePhone } from '../lib/phone';

export const setup = Router();

setup.get('/overview', async (req, res) => {
  const sid = me(req).schoolId;
  const [school, year, [cls], [sec], [stu], [stf]] = await Promise.all([
    db.query.schools.findFirst({ where: eq(schema.schools.id, sid) }),
    db.query.academicYears.findFirst({ where: and(eq(schema.academicYears.schoolId, sid), eq(schema.academicYears.isCurrent, true)) }),
    db.select({ n: count() }).from(schema.classes).where(eq(schema.classes.schoolId, sid)),
    db.select({ n: count() }).from(schema.sections).where(eq(schema.sections.schoolId, sid)),
    db.select({ n: count() }).from(schema.students).where(and(eq(schema.students.schoolId, sid), eq(schema.students.status, 'active'))),
    db.select({ n: count() }).from(schema.staff).where(and(eq(schema.staff.schoolId, sid), eq(schema.staff.status, 'active'))),
  ]);
  res.json({ school, currentYear: year ?? null, counts: { classes: cls!.n, sections: sec!.n, students: stu!.n, staff: stf!.n } });
});

setup.patch('/school', requirePerm('setup:edit'), async (req, res) => {
  const body = parse(
    z.object({
      name: z.string().min(2).optional(),
      board: z.string().optional(),
      address: z.string().optional(),
      phone: z.string().optional(),
      email: z.string().email().optional(),
      logoUrl: z.string().optional(),
      settings: z
        .object({ lowAttendanceThreshold: z.number().min(0).max(100).optional(), receiptPrefix: z.string().max(10).optional(), gstin: z.string().optional() })
        .optional(),
    }),
    req.body,
  );
  const sid = me(req).schoolId;
  const before = await db.query.schools.findFirst({ where: eq(schema.schools.id, sid) });
  const [row] = await db
    .update(schema.schools)
    .set({ ...body, settings: body.settings ? { ...(before?.settings ?? {}), ...body.settings } : undefined })
    .where(eq(schema.schools.id, sid))
    .returning();
  await audit(req, 'update', 'school', sid, before, body);
  res.json(row);
});

/** Create a login (email + password) for a staff member and link it. */
setup.post('/staff/:staffId/login', requirePerm('users:create'), async (req, res) => {
  const body = parse(
    z.object({ email: z.string().email(), password: z.string().min(8), roles: z.array(z.enum(ROLES)).min(1) }),
    req.body,
  );
  const u = me(req);
  if (body.roles.includes('super_admin') && !u.roles.includes('super_admin')) throw badRequest('Only a Super Admin can grant Super Admin');
  const st = await db.query.staff.findFirst({ where: and(eq(schema.staff.id, String(req.params.staffId)), eq(schema.staff.schoolId, u.schoolId)) });
  if (!st) throw notFound('Staff member not found');
  if (st.userId) throw conflict('This staff member already has a login');
  const created = await db.transaction(async (tx) => {
    const [user] = await tx
      .insert(schema.users)
      .values({ schoolId: u.schoolId, name: st.name, email: body.email.toLowerCase(), phone: normalize(st.phone), roles: body.roles, passwordHash: await bcrypt.hash(body.password, 10) })
      .returning({ id: schema.users.id });
    await tx.update(schema.staff).set({ userId: user!.id }).where(eq(schema.staff.id, st.id));
    return user!;
  });
  await audit(req, 'create', 'users', created.id, null, { staffId: st.id, roles: body.roles });
  res.status(201).json({ userId: created.id });
});

setup.post('/users/:id/reset-password', requirePerm('users:edit'), async (req, res) => {
  const { password } = parse(z.object({ password: z.string().min(8) }), req.body);
  const r = await db
    .update(schema.users)
    .set({ passwordHash: await bcrypt.hash(password, 10) })
    .where(and(eq(schema.users.id, String(req.params.id)), eq(schema.users.schoolId, me(req).schoolId)))
    .returning({ id: schema.users.id });
  if (!r.length) throw notFound('User not found');
  await audit(req, 'update', 'users', String(req.params.id), null, { passwordReset: true });
  res.status(204).end();
});

/**
 * Year-end promotion: move every active student of each source section to its target section.
 * `detained` students stay where they are; `graduating` sections mark students as alumni.
 */
setup.post('/promote', requirePerm('setup:edit'), async (req, res) => {
  const body = parse(
    z.object({
      moves: z.array(z.object({ fromSectionId: z.string().uuid(), toSectionId: z.string().uuid().nullable() })).min(1),
      detainedStudentIds: z.array(z.string().uuid()).default([]),
    }),
    req.body,
  );
  const sid = me(req).schoolId;
  const result = await db.transaction(async (tx) => {
    let promoted = 0;
    let graduated = 0;
    // process from the highest class down is unnecessary: we select ids first, then move
    const plan: { ids: string[]; to: string | null }[] = [];
    for (const m of body.moves) {
      const rows = await tx
        .select({ id: schema.students.id })
        .from(schema.students)
        .where(and(eq(schema.students.schoolId, sid), eq(schema.students.sectionId, m.fromSectionId), eq(schema.students.status, 'active')));
      plan.push({ ids: rows.map((r) => r.id).filter((id) => !body.detainedStudentIds.includes(id)), to: m.toSectionId });
    }
    for (const p of plan) {
      if (!p.ids.length) continue;
      if (p.to) {
        await tx.update(schema.students).set({ sectionId: p.to, rollNo: null }).where(inArray(schema.students.id, p.ids));
        promoted += p.ids.length;
      } else {
        await tx.update(schema.students).set({ status: 'alumni' }).where(inArray(schema.students.id, p.ids));
        graduated += p.ids.length;
      }
    }
    await audit(req, 'promote', 'students', null, null, { ...body, promoted, graduated }, tx);
    return { promoted, graduated, detained: body.detainedStudentIds.length };
  });
  res.json(result);
});

setup.get('/audit', requirePerm('audit:view'), async (req, res) => {
  const rows = await db.query.auditLogs.findMany({
    where: eq(schema.auditLogs.schoolId, me(req).schoolId),
    orderBy: (a, { desc }) => desc(a.at),
    limit: Math.min(500, Number(req.query.limit) || 100),
  });
  res.json(rows);
});

const normalize = normalizePhone;
