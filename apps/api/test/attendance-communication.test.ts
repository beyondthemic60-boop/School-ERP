import { todayISO } from '@erp/shared';
import { describe, expect, it } from 'vitest';
import { sentLog } from '../src/lib/notify';
import { OFFICE, PRIYA, PRINCIPAL, as, login, parentLogin } from './helpers';

async function section(token: string, label: string) {
  const opts = await as(await login(PRINCIPAL)).get('/api/r/sections/options');
  void token;
  return opts.body.find((o: { label: string }) => o.label === label).id as string;
}

describe('attendance', () => {
  it('lets a class teacher mark her class and alerts parents of absentees', async () => {
    const t = as(await login(PRIYA));
    const mine = await t.get('/api/attendance/my-sections');
    const g8b = mine.body.find((s: { label: string }) => s.label === 'Grade 8 B');
    expect(g8b).toBeTruthy();
    expect(g8b.markedAt).toBeNull(); // seed leaves 8 B unmarked today

    const sheet = await t.get(`/api/attendance/sheet?sectionId=${g8b.id}&date=${todayISO()}`);
    const ananya = sheet.body.students.find((s: { name: string }) => s.name === 'Ananya Sharma');
    const before = sentLog.length;
    const r = await t.post('/api/attendance/mark', { sectionId: g8b.id, date: todayISO(), period: null, records: [{ studentId: ananya.id, status: 'A' }] });
    expect(r.status).toBe(201);
    expect(r.body.counts.A).toBe(1);
    expect(r.body.counts.P).toBe(sheet.body.students.length - 1);
    const alerts = sentLog.slice(before);
    expect(alerts.some((a) => a.channel === 'sms' && a.to === '+919876543210' && a.text.includes('absent'))).toBe(true);

    // parent sees it on the home screen
    const p = as(await parentLogin());
    const kids = await p.get('/api/family/children');
    expect(kids.body.find((k: { student: { name: string } }) => k.student.name === 'Ananya Sharma').today.status).toBe('A');
  });

  it("lets a teacher correct today's attendance, but only the office can change past days", async () => {
    const id = await section('', 'Grade 8 B');
    const t = as(await login(PRIYA));
    expect((await t.post('/api/attendance/mark', { sectionId: id, date: todayISO(), period: null, records: [] })).status).toBe(201);
    const reg = await t.get(`/api/attendance/register?sectionId=${id}&month=${todayISO().slice(0, 7)}`);
    const past = reg.body.days.find((d: string) => d < todayISO()) ?? reg.body.days[0];
    expect((await t.post('/api/attendance/mark', { sectionId: id, date: past, period: null, records: [] })).status).toBe(409);
    const o = as(await login(OFFICE));
    expect((await o.post('/api/attendance/mark', { sectionId: id, date: past, period: null, records: [] })).status).toBe(201);
  });

  it("blocks teachers from classes they don't teach", async () => {
    const id = await section('', 'Grade 1 A');
    const t = as(await login(PRIYA));
    expect((await t.post('/api/attendance/mark', { sectionId: id, date: todayISO(), period: null, records: [] })).status).toBe(403);
  });

  it('refuses future dates', async () => {
    const id = await section('', 'Grade 8 B');
    const o = as(await login(OFFICE));
    expect((await o.post('/api/attendance/mark', { sectionId: id, date: '2099-01-01', period: null, records: [] })).status).toBe(400);
  });

  it('builds a monthly register and a low-attendance list', async () => {
    const id = await section('', 'Grade 8 B');
    const pr = as(await login(PRINCIPAL));
    const reg = await pr.get(`/api/attendance/register?sectionId=${id}&month=${todayISO().slice(0, 7)}`);
    expect(reg.status).toBe(200);
    expect(reg.body.rows.length).toBeGreaterThan(20);
    const low = await pr.get('/api/attendance/low');
    expect(Array.isArray(low.body)).toBe(true);
  });

  it('parents apply for leave and the class teacher approves it', async () => {
    const p = as(await parentLogin());
    const kids = (await p.get('/api/family/children')).body;
    const ananya = kids.find((k: { student: { name: string } }) => k.student.name === 'Ananya Sharma').student;
    const req = await p.post('/api/family/leave', { studentId: ananya.id, fromDate: '2099-02-01', toDate: '2099-02-02', reason: 'Family travel' });
    expect(req.status).toBe(201);
    const t = as(await login(PRIYA));
    const pending = await t.get('/api/attendance/leave/pending');
    expect(pending.body.some((l: { id: string }) => l.id === req.body.id)).toBe(true);
    expect((await t.post(`/api/attendance/leave/${req.body.id}/decision`, { decision: 'approved' })).status).toBe(200);
    expect((await t.post(`/api/attendance/leave/${req.body.id}/decision`, { decision: 'rejected' })).status).toBe(409);
  });
});

describe('communication', () => {
  it('sends a notice to one section, tracks reads, and hides it from other parents', async () => {
    const id = await section('', 'Grade 8 B');
    const t = as(await login(PRIYA));
    const n = await t.post('/api/communication/notices', { title: 'Science fair', body: 'Bring your model on Friday.', audience: { type: 'sections', ids: [id] } });
    expect(n.status).toBe(201);
    expect(n.body.recipients).toBeGreaterThan(0);

    const p = as(await parentLogin());
    const list = await p.get('/api/communication/notices');
    expect(list.body.some((x: { id: string }) => x.id === n.body.id)).toBe(true);
    await p.post(`/api/communication/notices/${n.body.id}/read`);
    const reads = await as(await login(PRINCIPAL)).get(`/api/communication/notices/${n.body.id}/reads`);
    expect(reads.body.read.length).toBe(1);

    // a teacher may not message the whole school
    expect((await t.post('/api/communication/notices', { title: 'All', body: 'x', audience: { type: 'all' } })).status).toBe(403);
  });

  it('lets a parent and the class teacher chat without sharing numbers', async () => {
    const p = as(await parentLogin());
    const kids = (await p.get('/api/family/children')).body;
    const ananya = kids.find((k: { student: { name: string } }) => k.student.name === 'Ananya Sharma').student;
    expect((await p.post('/api/communication/messages', { studentId: ananya.id, body: 'Is the science fair on Friday?' })).status).toBe(201);
    const t = as(await login(PRIYA));
    const thread = await t.get(`/api/communication/threads/${ananya.id}`);
    expect(thread.body.messages.at(-1).body).toContain('science fair');
    expect(JSON.stringify(thread.body)).not.toContain('9876543210');
    expect((await t.post('/api/communication/messages', { studentId: ananya.id, body: 'Yes, 10 am.' })).status).toBe(201);
  });
});
