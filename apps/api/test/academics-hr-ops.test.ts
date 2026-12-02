import { todayISO } from '@erp/shared';
import { describe, expect, it } from 'vitest';
import { ACCOUNTS, ADMIN, LIBRARIAN, OFFICE, PRIYA, PRINCIPAL, as, login, parentLogin } from './helpers';

const sectionId = async (label: string) =>
  (await as(await login(PRINCIPAL)).get('/api/r/sections/options')).body.find((o: { label: string }) => o.label === label).id as string;

describe('timetable', () => {
  it('rejects a teacher double-booked in the same period', async () => {
    const o = as(await login(OFFICE));
    const periods = (await o.get('/api/timetable/periods')).body;
    const staff = (await o.get('/api/r/staff?q=Priya')).body.items[0];
    const maths = (await o.get('/api/r/subjects?q=Mathematics')).body.items[0];
    // Priya teaches 8 B in period 1 every day
    const r = await o.put('/api/timetable/slots', { sectionId: await sectionId('Grade 10 A'), day: 1, periodId: periods[0].id, subjectId: maths.id, teacherId: staff.id });
    expect(r.status).toBe(409);
    expect(r.body.error).toContain('Grade 8 B');
  });

  it("shows a teacher today's classes", async () => {
    const t = as(await login(PRIYA));
    const r = await t.get('/api/timetable/today?date=2026-11-30'); // a Monday
    expect(r.body.classes[0].section).toBe('Grade 8 B');
  });
});

describe('homework and exams', () => {
  it('posts homework, the parent submits, the teacher reviews', async () => {
    const t = as(await login(PRIYA));
    const g8b = await sectionId('Grade 8 B');
    const maths = (await t.get('/api/r/subjects/options')).body.find((s: { label: string }) => s.label === 'Mathematics');
    const hw = await t.post('/api/academics/homework', { sectionId: g8b, subjectId: maths.id, title: 'Exercise 7.1', dueDate: '2099-01-10' });
    expect(hw.status).toBe(201);
    const p = as(await parentLogin());
    const kid = (await p.get('/api/family/children')).body.find((k: { student: { name: string } }) => k.student.name === 'Ananya Sharma');
    const sub = await p.post(`/api/academics/homework/${hw.body.id}/submit`, { studentId: kid.student.id, text: 'Done' });
    expect(sub.status).toBe(201);
    expect((await t.patch(`/api/academics/submissions/${sub.body.id}`, { status: 'checked', remarks: 'Good' })).status).toBe(200);
  });

  it('enters marks within limits, locks, publishes and produces report cards', async () => {
    const t = as(await login(PRIYA));
    const pr = as(await login(PRINCIPAL));
    const exams = (await pr.get('/api/r/exams')).body.items;
    const half = exams.find((e: { name: string }) => e.name.startsWith('Half'));
    const term1 = exams.find((e: { name: string }) => e.name.startsWith('Term 1'));
    const g8b = await sectionId('Grade 8 B');
    const papers = (await pr.get(`/api/exams/${half.id}/papers`)).body.papers;
    const mathsG8 = papers.find((p: { className: string; subject: string }) => p.className === 'Grade 8' && p.subject === 'Mathematics');
    const sheet = await t.get(`/api/exams/marks-sheet?examSubjectId=${mathsG8.id}&sectionId=${g8b}`);
    expect(sheet.body.editable).toBe(true);
    const first = sheet.body.students[0].studentId;
    expect((await t.post('/api/exams/marks', { examSubjectId: mathsG8.id, sectionId: g8b, entries: [{ studentId: first, marks: 95 }] })).status).toBe(400);
    expect((await t.post('/api/exams/marks', { examSubjectId: mathsG8.id, sectionId: g8b, entries: [{ studentId: first, marks: 72 }] })).status).toBe(200);
    // a teacher can't publish
    expect((await t.post(`/api/exams/${half.id}/status`, { status: 'locked' })).status).toBe(403);
    expect((await pr.post(`/api/exams/${half.id}/status`, { status: 'locked' })).status).toBe(200);
    expect((await t.post('/api/exams/marks', { examSubjectId: mathsG8.id, sectionId: g8b, entries: [{ studentId: first, marks: 70 }] })).status).toBe(409);

    const res = await pr.get(`/api/exams/${term1.id}/results?sectionId=${g8b}`);
    expect(res.body.results[0].rank).toBe(1);
    const an = await pr.get(`/api/exams/${term1.id}/analytics`);
    expect(an.body.subjects.length).toBe(5);

    const p = as(await parentLogin());
    const kid = (await p.get('/api/family/children')).body.find((k: { student: { name: string } }) => k.student.name === 'Ananya Sharma');
    const card = await p.get(`/api/exams/${term1.id}/report-card/${kid.student.id}`);
    expect(card.status).toBe(200);
    expect(card.headers['content-type']).toBe('application/pdf');
    expect((await p.get(`/api/exams/${half.id}/report-card/${kid.student.id}`)).status).toBe(403); // not published
  });

  it('runs an online test without leaking answers', async () => {
    const p = as(await parentLogin());
    const kid = (await p.get('/api/family/children')).body.find((k: { student: { name: string } }) => k.student.name === 'Ananya Sharma');
    const quizzes = (await p.get(`/api/exams/quizzes/for/${kid.student.id}`)).body;
    expect(JSON.stringify(quizzes)).not.toContain('"answer"');
    const r = await p.post(`/api/exams/quizzes/${quizzes[0].id}/attempt`, { studentId: kid.student.id, answers: [1, 0, 1] });
    expect(r.body).toEqual({ score: 3, total: 3 });
    expect((await p.post(`/api/exams/quizzes/${quizzes[0].id}/attempt`, { studentId: kid.student.id, answers: [0, 0, 0] })).status).toBe(409);
  });
});

describe('HR and payroll', () => {
  it('runs payroll with PF and professional tax, then approves it', async () => {
    const acc = as(await login(ACCOUNTS));
    const month = todayISO().slice(0, 7);
    const run = await acc.post('/api/hr/payroll/run', { month });
    expect(run.status).toBe(201);
    const detail = await acc.get(`/api/hr/payroll/${run.body.runId}`);
    expect(detail.body.payslips.length).toBe(30);
    const priya = detail.body.payslips.find((p: { name: string }) => p.name === 'Priya Nair');
    expect(priya.deductions.map((d: { name: string }) => d.name)).toContain('EPF (12%)');
    expect(Number(priya.net)).toBeLessThan(Number(priya.gross));
    expect((await acc.get(`/api/hr/payroll/${run.body.runId}/bank-file`)).status).toBe(409); // approve first
    const pr = as(await login(PRINCIPAL));
    expect((await pr.post(`/api/hr/payroll/${run.body.runId}/approve`)).status).toBe(200);
    const t = as(await login(PRIYA));
    const mine = await t.get('/api/hr/my/payslips');
    expect(mine.body[0].month).toBe(month);
    expect((await t.get(`/api/hr/payslips/${mine.body[0].id}/pdf`)).status).toBe(200);
  });

  it('teachers request their own leave and see balances', async () => {
    const t = as(await login(PRIYA));
    const r = await t.post('/api/r/leaveRequests', { kind: 'staff', fromDate: '2099-03-01', toDate: '2099-03-02', reason: 'Conference' });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('pending');
    const mine = await t.get('/api/hr/my/leave');
    expect(mine.body.balance.length).toBe(3);
  });
});

describe('transport, library, inventory, hostel', () => {
  it('alerts parents when the bus is near their stop, once a day', async () => {
    const ad = as(await login(ADMIN));
    const routes = (await ad.get('/api/transport/overview')).body;
    const r3 = routes.find((r: { name: string }) => r.name.includes('Lake Road'));
    const first = await ad.post('/api/transport/location', { vehicleId: r3.vehicleId, lat: 12.9285, lng: 77.6265 });
    expect(first.body.parentsAlerted).toBeGreaterThan(0);
    const second = await ad.post('/api/transport/location', { vehicleId: r3.vehicleId, lat: 12.9283, lng: 77.6268 });
    expect(second.body.parentsAlerted).toBe(0);
    const p = as(await parentLogin());
    const kid = (await p.get('/api/family/children')).body[0];
    const bus = await p.get(`/api/transport/my-bus/${kid.student.id}`);
    expect(bus.body.stop).toBe('Lake Road');
    expect(bus.body.distanceMetres).toBeLessThan(500);
  });

  it('issues and returns books with late fines', async () => {
    const lib = as(await login(LIBRARIAN));
    const issues = (await lib.get('/api/ops/library/issues')).body;
    const overdue = issues.find((i: { overdue: boolean }) => i.overdue);
    const r = await lib.post(`/api/ops/library/return/${overdue.id}`);
    expect(r.body.fine).toBeGreaterThan(0);
    expect((await lib.post(`/api/ops/library/return/${overdue.id}`)).status).toBe(409);
  });

  it('refuses to issue more stock than exists', async () => {
    const acc = as(await login(ACCOUNTS));
    const items = (await acc.get('/api/r/items?q=trousers')).body.items;
    expect((await acc.post('/api/ops/inventory/move', { itemId: items[0].id, kind: 'out', qty: 999 })).status).toBe(409);
    expect((await acc.post('/api/ops/inventory/move', { itemId: items[0].id, kind: 'in', qty: 20 })).body.stock).toBe(32);
  });

  it('will not over-fill a hostel room', async () => {
    const ad = as(await login(ADMIN));
    const rooms = (await ad.get('/api/ops/hostel/occupancy')).body;
    const room = rooms.find((r: { roomNo: string }) => r.roomNo === 'A-101'); // 3 of 4 beds used
    const students = (await ad.get('/api/students?pageSize=5&classId=')).body.items;
    expect((await ad.post('/api/ops/hostel/allocate', { roomId: room.id, studentId: students[0].id, fromDate: todayISO() })).status).toBe(201);
    expect((await ad.post('/api/ops/hostel/allocate', { roomId: room.id, studentId: students[1].id, fromDate: todayISO() })).status).toBe(409);
  });
});

describe('dashboard and reports', () => {
  it('summarises the school for the principal', async () => {
    const r = await as(await login(PRINCIPAL)).get('/api/dashboard');
    expect(r.body.students.total).toBeGreaterThan(400);
    expect(r.body.attendanceWeek.length).toBe(6);
  });

  it('runs every report and exports CSV', async () => {
    const pr = as(await login(ADMIN));
    const list = (await pr.get('/api/reports')).body;
    expect(list.length).toBeGreaterThanOrEqual(18);
    const exam = (await pr.get('/api/r/exams')).body.items[0];
    for (const r of list) {
      const res = await pr.get(`/api/reports/${r.key}?examId=${exam.id}`);
      expect(res.status, r.key).toBe(200);
    }
    const csv = await pr.get('/api/reports/student-list?format=csv');
    expect(csv.text.split('\n').length).toBeGreaterThan(400);
  });
});
