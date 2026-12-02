/** Parent / student API (the mobile app's Family mode). Everything is scoped to linked children. */
import { WEEKDAYS, fullName, todayISO, type ChildSummary } from '@erp/shared';
import { and, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db, schema } from '../db';
import { me } from '../lib/auth';
import { badRequest, parse } from '../lib/errors';
import { assertFamilyStudent, familyStudentIds } from '../lib/scope';
import { attendancePercent, feeSummary } from '../lib/stats';

export const family = Router();

family.get('/children', async (req, res) => {
  const u = me(req);
  const ids = await familyStudentIds(req);
  if (!ids.length) {
    res.json([]);
    return;
  }
  const kids = await db
    .select({
      id: schema.students.id,
      firstName: schema.students.firstName,
      lastName: schema.students.lastName,
      rollNo: schema.students.rollNo,
      admissionNo: schema.students.admissionNo,
      sectionId: schema.students.sectionId,
      section: sql<string>`${schema.classes.name} || ' ' || ${schema.sections.name}`,
    })
    .from(schema.students)
    .innerJoin(schema.sections, eq(schema.sections.id, schema.students.sectionId))
    .innerJoin(schema.classes, eq(schema.classes.id, schema.sections.classId))
    .where(and(inArray(schema.students.id, ids), eq(schema.students.status, 'active')));
  const today = todayISO();
  const att = await attendancePercent(ids);
  const out: ChildSummary[] = [];
  for (const k of kids) {
    const [todayRec] = await db
      .select({ status: schema.attendanceRecords.status, at: schema.attendanceSessions.submittedAt })
      .from(schema.attendanceRecords)
      .innerJoin(schema.attendanceSessions, eq(schema.attendanceSessions.id, schema.attendanceRecords.sessionId))
      .where(and(eq(schema.attendanceRecords.studentId, k.id), eq(schema.attendanceSessions.date, today), isNull(schema.attendanceSessions.period)));
    const fees = await feeSummary(k.id);
    const hw = await db
      .select({
        id: schema.homework.id,
        title: schema.homework.title,
        subject: schema.subjects.name,
        dueDate: schema.homework.dueDate,
        submitted: sql<boolean>`exists(select 1 from homework_submissions s where s.homework_id = ${schema.homework.id} and s.student_id = ${k.id})`,
      })
      .from(schema.homework)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.homework.subjectId))
      .where(and(eq(schema.homework.sectionId, k.sectionId), gte(schema.homework.dueDate, today)))
      .orderBy(schema.homework.dueDate)
      .limit(5);
    const notices = await db
      .select({
        id: schema.notices.id,
        title: schema.notices.title,
        publishedAt: schema.notices.publishedAt,
        read: sql<boolean>`exists(select 1 from notice_reads r where r.notice_id = ${schema.notices.id} and r.user_id = ${u.id})`,
      })
      .from(schema.notices)
      .where(
        and(
          eq(schema.notices.schoolId, u.schoolId),
          sql`((${schema.notices.audience}->>'type') in ('all','parents') or ${schema.notices.audience}->'ids' ? ${k.sectionId} or ${schema.notices.audience}->'ids' ? (select class_id::text from sections where id = ${k.sectionId}))`,
        ),
      )
      .orderBy(desc(schema.notices.publishedAt))
      .limit(5);
    out.push({
      student: { id: k.id, name: fullName(k), section: k.section, rollNo: k.rollNo, admissionNo: k.admissionNo },
      today: { status: (todayRec?.status as ChildSummary['today']['status']) ?? null, markedAt: todayRec?.at ? String(todayRec.at) : null },
      attendancePercent: att.get(k.id) ?? null,
      feesDue: { total: fees.totalDue, nextDueDate: fees.nextDueDate },
      homework: hw,
      notices: notices.map((n) => ({ ...n, publishedAt: String(n.publishedAt) })),
    });
  }
  res.json(out);
});

family.get('/children/:id/attendance', async (req, res) => {
  const id = String(req.params.id);
  await assertFamilyStudent(req, id);
  const month = String(req.query.month ?? todayISO().slice(0, 7));
  if (!/^\d{4}-\d{2}$/.test(month)) throw badRequest('month must be YYYY-MM');
  const [y, m] = month.split('-').map(Number) as [number, number];
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const days = await db
    .select({ date: schema.attendanceSessions.date, status: schema.attendanceRecords.status })
    .from(schema.attendanceRecords)
    .innerJoin(schema.attendanceSessions, eq(schema.attendanceSessions.id, schema.attendanceRecords.sessionId))
    .where(and(eq(schema.attendanceRecords.studentId, id), isNull(schema.attendanceSessions.period), gte(schema.attendanceSessions.date, `${month}-01`), lte(schema.attendanceSessions.date, to)))
    .orderBy(schema.attendanceSessions.date);
  const pct = await attendancePercent([id], `${month}-01`, to);
  res.json({ month, percent: pct.get(id) ?? null, days });
});

family.get('/children/:id/homework', async (req, res) => {
  const id = String(req.params.id);
  await assertFamilyStudent(req, id);
  const s = await db.query.students.findFirst({ where: eq(schema.students.id, id) });
  const rows = await db
    .select({
      id: schema.homework.id,
      title: schema.homework.title,
      description: schema.homework.description,
      subject: schema.subjects.name,
      dueDate: schema.homework.dueDate,
      attachmentUrl: schema.homework.attachmentUrl,
      submission: sql<{ status: string; remarks: string | null } | null>`(select json_build_object('status', status, 'remarks', remarks) from homework_submissions hs where hs.homework_id = ${schema.homework.id} and hs.student_id = ${id})`,
    })
    .from(schema.homework)
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.homework.subjectId))
    .where(eq(schema.homework.sectionId, s!.sectionId))
    .orderBy(desc(schema.homework.dueDate))
    .limit(50);
  res.json(rows);
});

family.get('/children/:id/timetable', async (req, res) => {
  const id = String(req.params.id);
  await assertFamilyStudent(req, id);
  const s = await db.query.students.findFirst({ where: eq(schema.students.id, id) });
  const slots = await db
    .select({ day: schema.timetableSlots.day, period: schema.periods.number, startTime: schema.periods.startTime, endTime: schema.periods.endTime, subject: schema.subjects.name, teacher: schema.staff.name })
    .from(schema.timetableSlots)
    .innerJoin(schema.periods, eq(schema.periods.id, schema.timetableSlots.periodId))
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.timetableSlots.subjectId))
    .innerJoin(schema.staff, eq(schema.staff.id, schema.timetableSlots.teacherId))
    .where(eq(schema.timetableSlots.sectionId, s!.sectionId))
    .orderBy(schema.timetableSlots.day, schema.periods.number);
  res.json({ days: WEEKDAYS, slots });
});

family.get('/children/:id/fees', async (req, res) => {
  const id = String(req.params.id);
  await assertFamilyStudent(req, id);
  const [summary, payments] = await Promise.all([
    feeSummary(id),
    db.select().from(schema.payments).where(and(eq(schema.payments.studentId, id), eq(schema.payments.status, 'success'))).orderBy(desc(schema.payments.paidAt)),
  ]);
  res.json({ ...summary, payments });
});

family.post('/leave', async (req, res) => {
  const b = parse(
    z.object({ studentId: z.string().uuid(), fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().min(3).max(500) }),
    req.body,
  );
  await assertFamilyStudent(req, b.studentId);
  if (b.toDate < b.fromDate) throw badRequest('End date is before start date');
  const u = me(req);
  const [row] = await db.insert(schema.leaveRequests).values({ schoolId: u.schoolId, kind: 'student', ...b, requestedBy: u.id }).returning();
  // tell the class teacher
  const s = await db.query.students.findFirst({ where: eq(schema.students.id, b.studentId) });
  const sec = s ? await db.query.sections.findFirst({ where: eq(schema.sections.id, s.sectionId) }) : null;
  const ct = sec?.classTeacherId ? await db.query.staff.findFirst({ where: eq(schema.staff.id, sec.classTeacherId) }) : null;
  if (ct?.userId) {
    const { notifyUsers } = await import('../lib/notify');
    await notifyUsers(u.schoolId, [ct.userId], { title: 'Leave request', body: `${s!.firstName}: ${b.fromDate} to ${b.toDate} — ${b.reason}`, data: { type: 'leave', id: row!.id } });
  }
  res.status(201).json(row);
});

family.get('/leave', async (req, res) => {
  const ids = await familyStudentIds(req);
  if (!ids.length) {
    res.json([]);
    return;
  }
  res.json(await db.select().from(schema.leaveRequests).where(inArray(schema.leaveRequests.studentId, ids)).orderBy(desc(schema.leaveRequests.createdAt)).limit(50));
});
