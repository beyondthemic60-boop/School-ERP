import { DecisionSchema, MarkAttendanceSchema, StaffCheckInSchema, fullName, todayISO } from '@erp/shared';
import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../lib/audit';
import { hasPerm, me, requirePerm } from '../lib/auth';
import { badRequest, conflict, forbidden, notFound, parse } from '../lib/errors';
import { guardianUserIds, notifyUsers } from '../lib/notify';
import { assertSectionAccess, sectionStudents, teacherSectionIds } from '../lib/scope';
import { attendancePercent } from '../lib/stats';

export const attendance = Router();

const STATUS_LABEL: Record<string, string> = { P: 'present', A: 'absent', L: 'late', H: 'half-day' };

/** Sections the user can mark, with today's marking status */
attendance.get('/my-sections', requirePerm('attendance:view'), async (req, res) => {
  const sid = me(req).schoolId;
  const allowed = await teacherSectionIds(req);
  const date = String(req.query.date ?? todayISO());
  const conds = [eq(schema.sections.schoolId, sid)];
  if (allowed) {
    if (!allowed.length) {
      res.json([]);
      return;
    }
    conds.push(inArray(schema.sections.id, allowed));
  }
  const rows = await db
    .select({
      id: schema.sections.id,
      label: sql<string>`${schema.classes.name} || ' ' || ${schema.sections.name}`,
      isClassTeacher: sql<boolean>`${schema.sections.classTeacherId} = ${me(req).staffId ?? '00000000-0000-0000-0000-000000000000'}`,
      students: sql<number>`(select count(*) from students s where s.section_id = ${schema.sections.id} and s.status = 'active')::int`,
      markedAt: sql<string | null>`(select a.submitted_at from attendance_sessions a where a.section_id = ${schema.sections.id} and a.date = ${date} and a.period is null)`,
      absent: sql<number>`(select count(*) from attendance_records r join attendance_sessions a on a.id = r.session_id where a.section_id = ${schema.sections.id} and a.date = ${date} and a.period is null and r.status = 'A')::int`,
    })
    .from(schema.sections)
    .innerJoin(schema.classes, eq(schema.classes.id, schema.sections.classId))
    .where(and(...conds))
    .orderBy(schema.classes.sortOrder, schema.sections.name);
  res.json(rows);
});

attendance.get('/sheet', requirePerm('attendance:view'), async (req, res) => {
  const q = parse(
    z.object({ sectionId: z.string().uuid(), date: z.string().default(todayISO()), period: z.coerce.number().int().optional() }),
    req.query,
  );
  await assertSectionAccess(req, q.sectionId);
  const studs = await sectionStudents(me(req).schoolId, [q.sectionId]);
  const session = await db.query.attendanceSessions.findFirst({
    where: and(
      eq(schema.attendanceSessions.sectionId, q.sectionId),
      eq(schema.attendanceSessions.date, q.date),
      q.period ? eq(schema.attendanceSessions.period, q.period) : isNull(schema.attendanceSessions.period),
    ),
  });
  const recs = session
    ? await db.select().from(schema.attendanceRecords).where(eq(schema.attendanceRecords.sessionId, session.id))
    : [];
  const recMap = new Map(recs.map((r) => [r.studentId, r.status]));
  // approved leave shows as a hint so teachers don't double-report
  const leaves = await db
    .select({ studentId: schema.leaveRequests.studentId })
    .from(schema.leaveRequests)
    .where(
      and(
        eq(schema.leaveRequests.status, 'approved'),
        inArray(schema.leaveRequests.studentId, studs.map((s) => s.id).concat(['00000000-0000-0000-0000-000000000000'])),
        lte(schema.leaveRequests.fromDate, q.date),
        gte(schema.leaveRequests.toDate, q.date),
      ),
    );
  const onLeave = new Set(leaves.map((l) => l.studentId));
  res.json({
    session: session ? { id: session.id, submittedAt: session.submittedAt } : null,
    students: studs.map((s) => ({
      id: s.id,
      name: fullName(s),
      rollNo: s.rollNo,
      status: recMap.get(s.id) ?? (session ? 'P' : null),
      onLeave: onLeave.has(s.id),
    })),
  });
});

attendance.post('/mark', requirePerm('attendance:create'), async (req, res) => {
  const b = parse(MarkAttendanceSchema, req.body);
  const u = me(req);
  if (b.date > todayISO()) throw badRequest('Attendance cannot be marked for a future date');
  await assertSectionAccess(req, b.sectionId);
  const studs = await sectionStudents(u.schoolId, [b.sectionId]);
  const ids = new Set(studs.map((s) => s.id));
  const unknown = b.records.find((r) => !ids.has(r.studentId));
  if (unknown) throw badRequest('A student in the list is not in this section');
  const statusOf = new Map(b.records.map((r) => [r.studentId, r.status]));

  const { session, newlyAbsent } = await db.transaction(async (tx) => {
    const existing = await tx.query.attendanceSessions.findFirst({
      where: and(
        eq(schema.attendanceSessions.sectionId, b.sectionId),
        eq(schema.attendanceSessions.date, b.date),
        b.period ? eq(schema.attendanceSessions.period, b.period) : isNull(schema.attendanceSessions.period),
      ),
    });
    // teachers may correct today's attendance; past days are corrected by the office/principal
    if (existing && b.date !== todayISO() && (await teacherSectionIds(req)) !== null) {
      throw conflict('Past attendance can only be corrected by the office');
    }
    let prev = new Map<string, string>();
    let session = existing;
    if (existing) {
      const old = await tx.select().from(schema.attendanceRecords).where(eq(schema.attendanceRecords.sessionId, existing.id));
      prev = new Map(old.map((r) => [r.studentId, r.status]));
      await tx.delete(schema.attendanceRecords).where(eq(schema.attendanceRecords.sessionId, existing.id));
      await tx.update(schema.attendanceSessions).set({ takenBy: u.id, submittedAt: new Date() }).where(eq(schema.attendanceSessions.id, existing.id));
    } else {
      [session] = await tx
        .insert(schema.attendanceSessions)
        .values({ schoolId: u.schoolId, sectionId: b.sectionId, date: b.date, period: b.period, takenBy: u.id })
        .returning();
    }
    if (studs.length) {
      await tx.insert(schema.attendanceRecords).values(studs.map((s) => ({ sessionId: session!.id, studentId: s.id, status: statusOf.get(s.id) ?? 'P' })));
    }
    await audit(req, existing ? 'update' : 'create', 'attendance', session!.id, existing ? Object.fromEntries(prev) : null, Object.fromEntries(statusOf), tx);
    const newlyAbsent = studs.filter((s) => {
      const now = statusOf.get(s.id) ?? 'P';
      return (now === 'A' || now === 'L') && prev.get(s.id) !== now;
    });
    return { session: session!, newlyAbsent };
  });

  // Alert parents (daily attendance only, today only)
  if (b.period === null && b.date === todayISO() && newlyAbsent.length) {
    const parents = await guardianUserIds(newlyAbsent.map((s) => s.id));
    for (const s of newlyAbsent) {
      const st = statusOf.get(s.id)!;
      await notifyUsers(u.schoolId, parents.filter((p) => p.studentId === s.id).map((p) => p.userId), {
        title: st === 'A' ? 'Absent today' : 'Late today',
        body: `${s.firstName} was marked ${STATUS_LABEL[st]} today. Apply for leave in the app if this is planned.`,
        data: { type: 'attendance', studentId: s.id },
        sms: st === 'A',
      });
    }
  }
  const counts = { P: 0, A: 0, L: 0, H: 0 } as Record<string, number>;
  for (const s of studs) counts[statusOf.get(s.id) ?? 'P']!++;
  res.status(201).json({ sessionId: session.id, total: studs.length, counts, parentsNotified: newlyAbsent.length });
});

/** School-wide summary for a day: per section present/absent and which are pending */
attendance.get('/day', requirePerm('attendance:view'), async (req, res) => {
  const date = String(req.query.date ?? todayISO());
  const rows = await db
    .select({
      sectionId: schema.sections.id,
      label: sql<string>`${schema.classes.name} || ' ' || ${schema.sections.name}`,
      students: sql<number>`(select count(*) from students s where s.section_id = ${schema.sections.id} and s.status = 'active')::int`,
      marked: sql<boolean>`exists(select 1 from attendance_sessions a where a.section_id = ${schema.sections.id} and a.date = ${date} and a.period is null)`,
      present: sql<number>`(select count(*) from attendance_records r join attendance_sessions a on a.id = r.session_id where a.section_id = ${schema.sections.id} and a.date = ${date} and a.period is null and r.status in ('P','L','H'))::int`,
      absent: sql<number>`(select count(*) from attendance_records r join attendance_sessions a on a.id = r.session_id where a.section_id = ${schema.sections.id} and a.date = ${date} and a.period is null and r.status = 'A')::int`,
    })
    .from(schema.sections)
    .innerJoin(schema.classes, eq(schema.classes.id, schema.sections.classId))
    .where(eq(schema.sections.schoolId, me(req).schoolId))
    .orderBy(schema.classes.sortOrder, schema.sections.name);
  res.json({ date, sections: rows });
});

/** Monthly register: rows = students, columns = days */
attendance.get('/register', requirePerm('attendance:view'), async (req, res) => {
  const q = parse(z.object({ sectionId: z.string().uuid(), month: z.string().regex(/^\d{4}-\d{2}$/) }), req.query);
  await assertSectionAccess(req, q.sectionId);
  const [y, m] = q.month.split('-').map(Number) as [number, number];
  const from = `${q.month}-01`;
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const studs = await sectionStudents(me(req).schoolId, [q.sectionId]);
  const recs = await db
    .select({ studentId: schema.attendanceRecords.studentId, date: schema.attendanceSessions.date, status: schema.attendanceRecords.status })
    .from(schema.attendanceRecords)
    .innerJoin(schema.attendanceSessions, eq(schema.attendanceSessions.id, schema.attendanceRecords.sessionId))
    .where(and(eq(schema.attendanceSessions.sectionId, q.sectionId), isNull(schema.attendanceSessions.period), gte(schema.attendanceSessions.date, from), lte(schema.attendanceSessions.date, to)));
  const days = [...new Set(recs.map((r) => r.date))].sort();
  const pct = await attendancePercent(studs.map((s) => s.id), from, to);
  res.json({
    days,
    rows: studs.map((s) => ({
      studentId: s.id,
      name: fullName(s),
      rollNo: s.rollNo,
      marks: Object.fromEntries(recs.filter((r) => r.studentId === s.id).map((r) => [r.date, r.status])),
      percent: pct.get(s.id),
    })),
  });
});

/** Students below the threshold (default: school setting or 75%) */
attendance.get('/low', requirePerm('attendance:view'), async (req, res) => {
  const sid = me(req).schoolId;
  const school = await db.query.schools.findFirst({ where: eq(schema.schools.id, sid) });
  const threshold = Number(req.query.threshold ?? school?.settings?.lowAttendanceThreshold ?? 75);
  const studs = await db
    .select({ id: schema.students.id, firstName: schema.students.firstName, lastName: schema.students.lastName, section: sql<string>`${schema.classes.name} || ' ' || ${schema.sections.name}` })
    .from(schema.students)
    .innerJoin(schema.sections, eq(schema.sections.id, schema.students.sectionId))
    .innerJoin(schema.classes, eq(schema.classes.id, schema.sections.classId))
    .where(and(eq(schema.students.schoolId, sid), eq(schema.students.status, 'active')));
  const pct = await attendancePercent(studs.map((s) => s.id));
  res.json(
    studs
      .map((s) => ({ studentId: s.id, name: fullName(s), section: s.section, percent: pct.get(s.id) ?? null }))
      .filter((s) => s.percent !== null && s.percent < threshold)
      .sort((a, b) => a.percent! - b.percent!),
  );
});

// ── Staff attendance ───────────────────────────────────────
attendance.post('/staff/check-in', async (req, res) => {
  parse(StaffCheckInSchema, req.body ?? {});
  const u = me(req);
  if (!u.staffId) throw forbidden('Only staff can check in');
  const [row] = await db
    .insert(schema.staffAttendance)
    .values({ schoolId: u.schoolId, staffId: u.staffId, date: todayISO(), status: 'P', checkInAt: new Date(), source: 'app' })
    .onConflictDoNothing()
    .returning();
  res.status(row ? 201 : 200).json(row ?? { alreadyCheckedIn: true });
});

attendance.post('/staff/mark', requirePerm('hr:edit'), async (req, res) => {
  const b = parse(
    z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), records: z.array(z.object({ staffId: z.string().uuid(), status: z.enum(['P', 'A', 'L', 'H']) })).min(1) }),
    req.body,
  );
  const sid = me(req).schoolId;
  await db.transaction(async (tx) => {
    for (const r of b.records) {
      await tx
        .insert(schema.staffAttendance)
        .values({ schoolId: sid, staffId: r.staffId, date: b.date, status: r.status, source: 'manual' })
        .onConflictDoUpdate({ target: [schema.staffAttendance.staffId, schema.staffAttendance.date], set: { status: r.status, source: 'manual' } });
    }
    await audit(req, 'update', 'staff_attendance', null, null, b, tx);
  });
  res.json({ saved: b.records.length });
});

attendance.get('/staff', requirePerm('hr:view'), async (req, res) => {
  const date = String(req.query.date ?? todayISO());
  const rows = await db
    .select({
      staffId: schema.staff.id,
      name: schema.staff.name,
      designation: schema.staff.designation,
      status: schema.staffAttendance.status,
      checkInAt: schema.staffAttendance.checkInAt,
      onLeave: sql<boolean>`exists(select 1 from leave_requests l where l.staff_id = ${schema.staff.id} and l.status = 'approved' and ${date} between l.from_date and l.to_date)`,
    })
    .from(schema.staff)
    .leftJoin(schema.staffAttendance, and(eq(schema.staffAttendance.staffId, schema.staff.id), eq(schema.staffAttendance.date, date)))
    .where(and(eq(schema.staff.schoolId, me(req).schoolId), eq(schema.staff.status, 'active')))
    .orderBy(schema.staff.name);
  res.json({ date, staff: rows });
});

// ── Leave decisions ────────────────────────────────────────
attendance.get('/leave/pending', async (req, res) => {
  const u = me(req);
  const canStaff = hasPerm(req, 'hr:approve');
  const sections = await teacherSectionIds(req);
  const rows = await db
    .select({
      id: schema.leaveRequests.id,
      kind: schema.leaveRequests.kind,
      fromDate: schema.leaveRequests.fromDate,
      toDate: schema.leaveRequests.toDate,
      reason: schema.leaveRequests.reason,
      createdAt: schema.leaveRequests.createdAt,
      studentName: sql<string | null>`(select s.first_name || coalesce(' ' || s.last_name, '') from students s where s.id = ${schema.leaveRequests.studentId})`,
      studentSectionId: sql<string | null>`(select s.section_id from students s where s.id = ${schema.leaveRequests.studentId})`,
      staffName: sql<string | null>`(select st.name from staff st where st.id = ${schema.leaveRequests.staffId})`,
      leaveType: sql<string | null>`(select lt.name from leave_types lt where lt.id = ${schema.leaveRequests.leaveTypeId})`,
    })
    .from(schema.leaveRequests)
    .where(and(eq(schema.leaveRequests.schoolId, u.schoolId), eq(schema.leaveRequests.status, 'pending')))
    .orderBy(schema.leaveRequests.createdAt);
  res.json(
    rows.filter((r) => (r.kind === 'staff' ? canStaff : sections === null || (r.studentSectionId && sections.includes(r.studentSectionId)))),
  );
});

attendance.post('/leave/:id/decision', async (req, res) => {
  const { decision } = parse(DecisionSchema, req.body);
  const u = me(req);
  const l = await db.query.leaveRequests.findFirst({ where: and(eq(schema.leaveRequests.id, String(req.params.id)), eq(schema.leaveRequests.schoolId, u.schoolId)) });
  if (!l) throw notFound('Leave request not found');
  if (l.status !== 'pending') throw conflict('Already decided');
  if (l.kind === 'staff') {
    if (!hasPerm(req, 'hr:approve')) throw forbidden();
  } else {
    const s = await db.query.students.findFirst({ where: eq(schema.students.id, l.studentId!) });
    const sections = await teacherSectionIds(req);
    if (sections && !(s && sections.includes(s.sectionId))) throw forbidden();
  }
  await db.update(schema.leaveRequests).set({ status: decision, decidedBy: u.id, decidedAt: new Date() }).where(eq(schema.leaveRequests.id, l.id));
  await audit(req, decision === 'approved' ? 'approve' : 'reject', 'leave_requests', l.id, { status: l.status }, { status: decision });
  if (l.requestedBy) {
    await notifyUsers(u.schoolId, [l.requestedBy], {
      title: `Leave ${decision}`,
      body: `Your leave request for ${l.fromDate}${l.toDate !== l.fromDate ? ` to ${l.toDate}` : ''} was ${decision}.`,
      data: { type: 'leave', id: l.id },
    });
  }
  res.json({ status: decision });
});
