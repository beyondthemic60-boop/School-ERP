/**
 * Standard reports. Each report is a parameterised SQL query; results are returned as JSON
 * or downloaded as CSV (?format=csv). Add a report by adding an entry to REPORTS.
 */
import { can, todayISO, type Permission } from '@erp/shared';
import { sql, type SQL } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../db';
import { me } from '../lib/auth';
import { toCsv } from '../lib/csv';
import { badRequest, forbidden, notFound } from '../lib/errors';

export const reports = Router();

interface Ctx {
  sid: string;
  from: string;
  to: string;
  q: Record<string, string>;
}
interface Report {
  key: string;
  title: string;
  group: string;
  perm: Permission;
  params?: ('from' | 'to' | 'sectionId' | 'examId' | 'month')[];
  query: (c: Ctx) => SQL;
}

const monthStart = () => `${todayISO().slice(0, 7)}-01`;

export const REPORTS: Report[] = [
  {
    key: 'student-list', title: 'Student list', group: 'Students', perm: 'students:view', params: ['sectionId'],
    query: (c) => sql`select s.admission_no, s.first_name, s.last_name, c.name as class, sec.name as section, s.roll_no, s.gender, s.dob,
      (select g.name from guardians g join student_guardians sg on sg.guardian_id = g.id where sg.student_id = s.id order by sg.is_primary desc limit 1) as guardian,
      (select g.phone from guardians g join student_guardians sg on sg.guardian_id = g.id where sg.student_id = s.id order by sg.is_primary desc limit 1) as guardian_phone
      from students s join sections sec on sec.id = s.section_id join classes c on c.id = sec.class_id
      where s.school_id = ${c.sid} and s.status = 'active' ${c.q.sectionId ? sql`and s.section_id = ${c.q.sectionId}` : sql``}
      order by c.sort_order, sec.name, s.roll_no, s.first_name`,
  },
  {
    key: 'class-strength', title: 'Class strength (boys / girls)', group: 'Students', perm: 'students:view',
    query: (c) => sql`select c.name as class, sec.name as section, count(s.id)::int as students,
      sum(case when s.gender = 'male' then 1 else 0 end)::int as boys, sum(case when s.gender = 'female' then 1 else 0 end)::int as girls, sec.capacity
      from sections sec join classes c on c.id = sec.class_id left join students s on s.section_id = sec.id and s.status = 'active'
      where sec.school_id = ${c.sid} group by c.sort_order, c.name, sec.name, sec.capacity order by c.sort_order, sec.name`,
  },
  {
    key: 'admissions-funnel', title: 'Admissions funnel', group: 'Admissions', perm: 'admissions:view',
    query: (c) => sql`select c.name as grade, e.stage, count(*)::int as enquiries from enquiries e join classes c on c.id = e.class_id
      where e.school_id = ${c.sid} group by c.sort_order, c.name, e.stage order by c.sort_order, e.stage`,
  },
  {
    key: 'attendance-daily', title: 'Daily attendance by class', group: 'Attendance', perm: 'attendance:view', params: ['from'],
    query: (c) => sql`select c.name || ' ' || sec.name as class, count(r.*)::int as marked,
      sum(case when r.status in ('P','L','H') then 1 else 0 end)::int as present, sum(case when r.status = 'A' then 1 else 0 end)::int as absent,
      round(100.0 * sum(case when r.status in ('P','L','H') then 1 else 0 end) / nullif(count(r.*),0), 1)::float as percent
      from sections sec join classes c on c.id = sec.class_id
      left join attendance_sessions a on a.section_id = sec.id and a.date = ${c.from} and a.period is null
      left join attendance_records r on r.session_id = a.id
      where sec.school_id = ${c.sid} group by c.sort_order, c.name, sec.name order by c.sort_order, sec.name`,
  },
  {
    key: 'attendance-summary', title: 'Attendance % by student (date range)', group: 'Attendance', perm: 'attendance:view', params: ['from', 'to', 'sectionId'],
    query: (c) => sql`select s.admission_no, s.first_name || coalesce(' ' || s.last_name, '') as student, c.name || ' ' || sec.name as class,
      count(r.*)::int as days, sum(case when r.status = 'A' then 1 else 0 end)::int as absent,
      round(100.0 * sum(case when r.status in ('P','L') then 1 when r.status = 'H' then 0.5 else 0 end) / nullif(count(r.*),0), 1)::float as percent
      from students s join sections sec on sec.id = s.section_id join classes c on c.id = sec.class_id
      left join attendance_records r on r.student_id = s.id
      left join attendance_sessions a on a.id = r.session_id
      where s.school_id = ${c.sid} and s.status = 'active' and (a.id is null or (a.period is null and a.date between ${c.from} and ${c.to}))
      ${c.q.sectionId ? sql`and s.section_id = ${c.q.sectionId}` : sql``}
      group by s.id, c.sort_order, c.name, sec.name order by c.sort_order, sec.name, percent nulls last`,
  },
  {
    key: 'fee-collection', title: 'Fee collection by day and mode', group: 'Fees', perm: 'fees:view', params: ['from', 'to'],
    query: (c) => sql`select (p.paid_at at time zone 'Asia/Kolkata')::date as date, p.mode, count(*)::int as receipts, sum(p.amount)::float as amount
      from payments p where p.school_id = ${c.sid} and p.status = 'success' and (p.paid_at at time zone 'Asia/Kolkata')::date between ${c.from} and ${c.to}
      group by 1, 2 order by 1, 2`,
  },
  {
    key: 'fee-by-class', title: 'Fees billed, collected and outstanding by class', group: 'Fees', perm: 'fees:view',
    query: (c) => sql`select c.name as class, sum(f.amount)::float as billed, sum(f.discount)::float as concessions, sum(f.paid)::float as collected,
      sum(case when f.status in ('due','partial') then f.amount - f.discount - f.paid else 0 end)::float as outstanding
      from student_fees f join students s on s.id = f.student_id join sections sec on sec.id = s.section_id join classes c on c.id = sec.class_id
      where f.school_id = ${c.sid} group by c.sort_order, c.name order by c.sort_order`,
  },
  {
    key: 'fee-defaulters', title: 'Fee defaulters (overdue > 30 days)', group: 'Fees', perm: 'fees:view',
    query: (c) => sql`select s.admission_no, s.first_name || coalesce(' ' || s.last_name, '') as student, c.name || ' ' || sec.name as class,
      sum(f.amount - f.discount - f.paid)::float as outstanding, min(f.due_date) as oldest_due, (current_date - min(f.due_date))::int as days_overdue
      from student_fees f join students s on s.id = f.student_id join sections sec on sec.id = s.section_id join classes c on c.id = sec.class_id
      where f.school_id = ${c.sid} and f.status in ('due','partial') and f.due_date < current_date - 30
      group by s.id, c.name, sec.name order by days_overdue desc`,
  },
  {
    key: 'concessions', title: 'Concessions', group: 'Fees', perm: 'fees:view',
    query: (c) => sql`select s.admission_no, s.first_name || coalesce(' ' || s.last_name, '') as student, k.name, k.kind, k.value::float, k.status, k.created_at::date as requested_on
      from concessions k join students s on s.id = k.student_id where k.school_id = ${c.sid} order by k.created_at desc`,
  },
  {
    key: 'expenses', title: 'Expenses by category', group: 'Fees', perm: 'fees:view', params: ['from', 'to'],
    query: (c) => sql`select category, count(*)::int as entries, sum(amount)::float as amount from expenses
      where school_id = ${c.sid} and spent_on between ${c.from} and ${c.to} group by category order by amount desc`,
  },
  {
    key: 'staff-list', title: 'Staff directory', group: 'Staff', perm: 'hr:view',
    query: (c) => sql`select employee_no, name, designation, department, phone, email, join_date, status from staff where school_id = ${c.sid} order by name`,
  },
  {
    key: 'staff-attendance', title: 'Staff attendance (date range)', group: 'Staff', perm: 'hr:view', params: ['from', 'to'],
    query: (c) => sql`select st.employee_no, st.name, sum(case when a.status in ('P','L') then 1 else 0 end)::int as present,
      sum(case when a.status = 'A' then 1 else 0 end)::int as absent, sum(case when a.status = 'H' then 1 else 0 end)::int as half_days
      from staff st left join staff_attendance a on a.staff_id = st.id and a.date between ${c.from} and ${c.to}
      where st.school_id = ${c.sid} and st.status = 'active' group by st.id order by st.name`,
  },
  {
    key: 'payroll-summary', title: 'Payroll summary', group: 'Staff', perm: 'payroll:view', params: ['month'],
    query: (c) => sql`select st.employee_no, st.name, p.working_days, p.paid_days::float, p.gross::float, (p.gross - p.net)::float as deductions, p.net::float
      from payslips p join payroll_runs r on r.id = p.run_id join staff st on st.id = p.staff_id
      where r.school_id = ${c.sid} and r.month = ${c.q.month ?? todayISO().slice(0, 7)} order by st.name`,
  },
  {
    key: 'exam-results', title: 'Exam results by student', group: 'Exams', perm: 'exams:view', params: ['examId', 'sectionId'],
    query: (c) => {
      if (!c.q.examId) throw badRequest('Choose an exam');
      return sql`select s.admission_no, s.first_name || coalesce(' ' || s.last_name, '') as student, c.name || ' ' || sec.name as class,
        sum(coalesce(m.marks,0))::float as total, sum(es.max_marks)::int as max, round(100.0 * sum(coalesce(m.marks,0)) / nullif(sum(es.max_marks),0), 1)::float as percent
        from exam_subjects es join sections sec on sec.class_id = es.class_id join classes c on c.id = sec.class_id
        join students s on s.section_id = sec.id and s.status = 'active'
        left join marks m on m.exam_subject_id = es.id and m.student_id = s.id
        where es.school_id = ${c.sid} and es.exam_id = ${c.q.examId} ${c.q.sectionId ? sql`and sec.id = ${c.q.sectionId}` : sql``}
        group by s.id, c.sort_order, c.name, sec.name order by c.sort_order, sec.name, percent desc`;
    },
  },
  {
    key: 'transport-roster', title: 'Transport roster by route and stop', group: 'Transport', perm: 'transport:view',
    query: (c) => sql`select r.name as route, sp.name as stop, sp.pickup_time, s.first_name || coalesce(' ' || s.last_name, '') as student, cl.name || ' ' || sec.name as class
      from students s join stops sp on sp.id = s.transport_stop_id join routes r on r.id = sp.route_id
      join sections sec on sec.id = s.section_id join classes cl on cl.id = sec.class_id
      where s.school_id = ${c.sid} and s.status = 'active' order by r.name, sp.sort_order, student`,
  },
  {
    key: 'library-overdue', title: 'Library books overdue', group: 'Library', perm: 'library:view',
    query: (c) => sql`select b.accession_no, b.title, coalesce(s.first_name || coalesce(' ' || s.last_name, ''), st.name) as member, i.issued_on, i.due_on, (current_date - i.due_on)::int as days_late
      from book_issues i join books b on b.id = i.book_id left join students s on s.id = i.student_id left join staff st on st.id = i.staff_id
      where i.school_id = ${c.sid} and i.returned_on is null and i.due_on < current_date order by i.due_on`,
  },
  {
    key: 'inventory-stock', title: 'Inventory stock levels', group: 'Inventory', perm: 'inventory:view',
    query: (c) => sql`select name, category, unit, stock, reorder_level, price::float, (stock <= coalesce(reorder_level,0)) as reorder from items where school_id = ${c.sid} order by category, name`,
  },
  {
    key: 'hostel-occupancy', title: 'Hostel occupancy', group: 'Hostel', perm: 'hostel:view',
    query: (c) => sql`select block, room_no, kind, capacity, occupied, capacity - occupied as free from hostel_rooms where school_id = ${c.sid} order by block, room_no`,
  },
  {
    key: 'audit-log', title: 'Audit log', group: 'Admin', perm: 'audit:view', params: ['from', 'to'],
    query: (c) => sql`select a.at, u.name as user, a.action, a.entity, a.entity_id from audit_logs a left join users u on u.id = a.user_id
      where a.school_id = ${c.sid} and a.at::date between ${c.from} and ${c.to} order by a.at desc limit 5000`,
  },
];

reports.get('/', (req, res) => {
  const u = me(req);
  res.json(
    REPORTS.filter((r) => can(u.permissions, r.perm)).map(({ key, title, group, params }) => ({ key, title, group, params: params ?? [] })),
  );
});

reports.get('/:key', async (req, res) => {
  const r = REPORTS.find((x) => x.key === req.params.key);
  if (!r) throw notFound('Unknown report');
  const u = me(req);
  if (!can(u.permissions, r.perm)) throw forbidden();
  const q = Object.fromEntries(Object.entries(req.query).map(([k, v]) => [k, String(v)]));
  const dateOk = (s?: string) => !s || /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (!dateOk(q.from) || !dateOk(q.to)) throw badRequest('Dates must be YYYY-MM-DD');
  const ctx: Ctx = { sid: u.schoolId, from: q.from ?? (r.params?.includes('to') ? monthStart() : todayISO()), to: q.to ?? todayISO(), q };
  const result = await db.execute(r.query(ctx));
  const rows = result.rows as Record<string, unknown>[];
  if (q.format === 'csv') {
    if (!can(u.permissions, 'reports:export') && !can(u.permissions, r.perm.replace(':view', ':export') as Permission)) throw forbidden('You cannot export reports');
    res.setHeader('content-type', 'text/csv');
    res.setHeader('content-disposition', `attachment; filename="${r.key}-${todayISO()}.csv"`);
    res.send(toCsv(rows));
    return;
  }
  res.json({ key: r.key, title: r.title, columns: rows[0] ? Object.keys(rows[0]) : [], rows });
});
