import { fullName, todayISO, type DashboardSummary } from '@erp/shared';
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { Router } from 'express';
import { db, schema } from '../db';
import { hasPerm, me } from '../lib/auth';

export const dashboard = Router();

/** Principal / admin home: today's attendance, staff, fees, approvals, week trend, overdue, upcoming */
dashboard.get('/', async (req, res) => {
  const sid = me(req).schoolId;
  const date = todayISO();
  const monday = (() => {
    const d = new Date(`${date}T00:00:00`);
    const dow = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - dow);
    return d;
  })();
  const week = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(d.getDate() + i);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  });

  const [[stu], [att], [stf], [fee], [appr], trend, overdue, upcoming, [pending]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(schema.students).where(and(eq(schema.students.schoolId, sid), eq(schema.students.status, 'active'))),
    db
      .select({
        marked: sql<number>`count(*)::int`,
        present: sql<number>`sum(case when ${schema.attendanceRecords.status} in ('P','H') then 1 else 0 end)::int`,
        late: sql<number>`sum(case when ${schema.attendanceRecords.status} = 'L' then 1 else 0 end)::int`,
        absent: sql<number>`sum(case when ${schema.attendanceRecords.status} = 'A' then 1 else 0 end)::int`,
      })
      .from(schema.attendanceRecords)
      .innerJoin(schema.attendanceSessions, eq(schema.attendanceSessions.id, schema.attendanceRecords.sessionId))
      .where(and(eq(schema.attendanceSessions.schoolId, sid), eq(schema.attendanceSessions.date, date), sql`${schema.attendanceSessions.period} is null`)),
    db
      .select({
        total: sql<number>`count(*)::int`,
        present: sql<number>`(select count(*) from staff_attendance sa where sa.school_id = ${sid} and sa.date = ${date} and sa.status in ('P','L','H'))::int`,
        onLeave: sql<number>`(select count(distinct staff_id) from leave_requests l where l.school_id = ${sid} and l.kind = 'staff' and l.status = 'approved' and ${date} between l.from_date and l.to_date)::int`,
      })
      .from(schema.staff)
      .where(and(eq(schema.staff.schoolId, sid), eq(schema.staff.status, 'active'))),
    db
      .select({
        collected: sql<number>`(select coalesce(sum(amount),0) from payments p where p.school_id = ${sid} and p.status = 'success' and p.paid_at >= date_trunc('month', now()))::float`,
        due: sql<number>`coalesce(sum(case when ${schema.studentFees.dueDate} <= (date_trunc('month', now()) + interval '1 month - 1 day')::date and ${schema.studentFees.dueDate} >= date_trunc('month', now())::date then ${schema.studentFees.amount} - ${schema.studentFees.discount} else 0 end),0)::float`,
        outstanding: sql<number>`coalesce(sum(case when ${schema.studentFees.status} in ('due','partial') then ${schema.studentFees.amount} - ${schema.studentFees.discount} - ${schema.studentFees.paid} else 0 end),0)::float`,
        overdue30: sql<number>`count(distinct case when ${schema.studentFees.status} in ('due','partial') and ${schema.studentFees.dueDate} < current_date - 30 then ${schema.studentFees.studentId} end)::int`,
      })
      .from(schema.studentFees)
      .where(eq(schema.studentFees.schoolId, sid)),
    db
      .select({
        leave: sql<number>`(select count(*) from leave_requests where school_id = ${sid} and status = 'pending')::int`,
        concessions: sql<number>`(select count(*) from concessions where school_id = ${sid} and status = 'pending')::int`,
        marks: sql<number>`(select count(*) from exams where school_id = ${sid} and status = 'locked')::int`,
      })
      .from(schema.schools)
      .where(eq(schema.schools.id, sid)),
    db
      .select({
        date: schema.attendanceSessions.date,
        pct: sql<number>`round(100.0 * sum(case when ${schema.attendanceRecords.status} in ('P','L','H') then 1 else 0 end) / count(*), 1)::float`,
      })
      .from(schema.attendanceRecords)
      .innerJoin(schema.attendanceSessions, eq(schema.attendanceSessions.id, schema.attendanceRecords.sessionId))
      .where(and(eq(schema.attendanceSessions.schoolId, sid), gte(schema.attendanceSessions.date, week[0]!), lte(schema.attendanceSessions.date, week.at(-1)!), sql`${schema.attendanceSessions.period} is null`))
      .groupBy(schema.attendanceSessions.date),
    hasPerm(req, 'fees:view')
      ? db
          .select({
            studentId: schema.students.id,
            firstName: schema.students.firstName,
            lastName: schema.students.lastName,
            section: sql<string>`${schema.classes.name} || ' ' || ${schema.sections.name}`,
            amount: sql<number>`sum(${schema.studentFees.amount} - ${schema.studentFees.discount} - ${schema.studentFees.paid})::float`,
            daysOverdue: sql<number>`(current_date - min(${schema.studentFees.dueDate}))::int`,
          })
          .from(schema.studentFees)
          .innerJoin(schema.students, eq(schema.students.id, schema.studentFees.studentId))
          .innerJoin(schema.sections, eq(schema.sections.id, schema.students.sectionId))
          .innerJoin(schema.classes, eq(schema.classes.id, schema.sections.classId))
          .where(and(eq(schema.studentFees.schoolId, sid), inArray(schema.studentFees.status, ['due', 'partial']), sql`${schema.studentFees.dueDate} < current_date - 30`))
          .groupBy(schema.students.id, schema.classes.name, schema.sections.name)
          .orderBy(sql`min(${schema.studentFees.dueDate})`)
          .limit(5)
      : Promise.resolve([]),
    db
      .select({ id: schema.events.id, title: schema.events.title, startDate: schema.events.startDate, kind: schema.events.kind })
      .from(schema.events)
      .where(and(eq(schema.events.schoolId, sid), gte(schema.events.startDate, date)))
      .orderBy(schema.events.startDate)
      .limit(5),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.sections)
      .where(and(eq(schema.sections.schoolId, sid), sql`not exists(select 1 from attendance_sessions a where a.section_id = ${schema.sections.id} and a.date = ${date} and a.period is null)`)),
  ]);
  const trendMap = new Map(trend.map((t) => [t.date, t.pct]));
  const summary: DashboardSummary = {
    date,
    students: { total: stu!.n, present: (att?.present ?? 0) + (att?.late ?? 0), absent: att?.absent ?? 0, late: att?.late ?? 0, marked: att?.marked ?? 0, sectionsPending: pending!.n },
    staff: { total: stf!.total, present: stf!.present, onLeave: stf!.onLeave },
    fees: { collectedThisMonth: fee!.collected, dueThisMonth: fee!.due, outstanding: fee!.outstanding, overdue30Count: fee!.overdue30 },
    approvals: appr ?? { leave: 0, concessions: 0, marks: 0 },
    attendanceWeek: week.map((d) => ({ date: d, percent: trendMap.get(d) ?? null })),
    overdue: overdue.map((o) => ({ studentId: o.studentId, name: fullName(o), section: o.section, amount: o.amount, daysOverdue: o.daysOverdue })),
    upcoming,
  };
  res.json(summary);
});
