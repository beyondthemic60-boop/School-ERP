import { describe, expect, it } from 'vitest';
import { ACCOUNTS, OFFICE, PRINCIPAL, api, as, login, parentLogin } from './helpers';

async function ananya() {
  const p = as(await parentLogin());
  const kids = (await p.get('/api/family/children')).body;
  return kids.find((k: { student: { name: string } }) => k.student.name === 'Ananya Sharma');
}

describe('fees', () => {
  it('shows the parent what is due and lets them pay online', async () => {
    const p = as(await parentLogin());
    const a = await ananya();
    expect(a.feesDue.total).toBeGreaterThan(0);
    const fees = await p.get(`/api/family/children/${a.student.id}/fees`);
    const open = fees.body.lines.filter((l: { balance: number }) => l.balance > 0);
    const order = await p.post('/api/fees/orders', { studentId: a.student.id, studentFeeIds: open.map((l: { id: string }) => l.id) });
    expect(order.status).toBe(201);
    expect(order.body.amountPaise).toBe(Math.round(a.feesDue.total * 100));

    // a forged signature is rejected
    const forged = await p.post('/api/fees/orders/confirm', { orderId: order.body.orderId, gatewayPaymentId: 'pay_x', signature: 'deadbeef' });
    expect(forged.status).toBe(400);

    const checkout = await p.post(`/api/fees/orders/${order.body.orderId}/sandbox-pay`);
    const done = await p.post('/api/fees/orders/confirm', checkout.body);
    expect(done.status).toBe(200);
    expect(done.body.receiptNo).toMatch(/^GPS-\d{4}-\d{6}$/);
    // confirming twice is harmless
    const again = await p.post('/api/fees/orders/confirm', checkout.body);
    expect(again.body.alreadyConfirmed).toBe(true);
    expect((await ananya()).feesDue.total).toBe(0);

    const pdf = await p.get(`/api/fees/receipts/${done.body.paymentId}`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
  });

  it('serves the mobile checkout page and accepts a URL token only for downloads', async () => {
    const token = await parentLogin();
    const p = as(token);
    const kid = (await ananya()).student;
    const acc = as(await login(ACCOUNTS));
    const line = (await acc.post('/api/fees/lines', { studentId: kid.id, title: 'Field trip', amount: 450, dueDate: '2099-01-01' })).body;
    const order = await p.post('/api/fees/orders', { studentId: kid.id, studentFeeIds: [line.id] });
    const page = await api().get(`/api/payments/checkout/${order.body.orderId}?access_token=${token}`);
    expect(page.status).toBe(200);
    expect(page.text).toContain('Pay now');
    // a GET download may use ?access_token=, a write may not
    expect((await api().get(`/api/family/children?access_token=${token}`)).status).toBe(200);
    expect((await api().post(`/api/family/leave?access_token=${token}`).send({})).status).toBe(401);
  });

  it('collects at the counter and refuses to collect the same item twice', async () => {
    const acc = as(await login(ACCOUNTS));
    const def = await acc.get('/api/fees/defaulters?overdueDays=0');
    const student = def.body[0];
    const f = await acc.get(`/api/fees/students/${student.studentId}`);
    const line = f.body.lines.find((l: { balance: number }) => l.balance > 0);
    expect((await acc.post('/api/fees/collect', { studentId: student.studentId, studentFeeIds: [line.id], mode: 'cheque' })).status).toBe(400); // cheque needs a number
    const r = await acc.post('/api/fees/collect', { studentId: student.studentId, studentFeeIds: [line.id], mode: 'cash' });
    expect(r.status).toBe(201);
    expect(r.body.amount).toBe(line.balance);
    expect((await acc.post('/api/fees/collect', { studentId: student.studentId, studentFeeIds: [line.id], mode: 'cash' })).status).toBe(409);
    const tx = await acc.get('/api/fees/transactions');
    expect(tx.body.some((t: { receiptNo: string }) => t.receiptNo === r.body.receiptNo)).toBe(true);
  });

  it('applies an approved concession as a discount', async () => {
    const pr = as(await login(PRINCIPAL));
    const list = await pr.get('/api/r/concessions?f_status=pending');
    const c = list.body.items.find((x: { name: string }) => x.name.startsWith('Sibling'));
    const before = (await pr.get(`/api/fees/students/${c.studentId}`)).body.totalDue;
    expect((await pr.post(`/api/fees/concessions/${c.id}/decision`, { decision: 'approved' })).status).toBe(200);
    const after = (await pr.get(`/api/fees/students/${c.studentId}`)).body.totalDue;
    expect(after).toBeLessThan(before);
  });

  it('sends reminders and exports receipts for Tally', async () => {
    const acc = as(await login(ACCOUNTS));
    const r = await acc.post('/api/fees/reminders', { overdueDays: 30 });
    expect(r.status).toBe(200);
    expect(r.body.students).toBeGreaterThan(0);
    const csv = await acc.get('/api/fees/export/tally?from=2000-01-01');
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.split('\n')[0]).toContain('voucher_no');
  });
});

describe('admissions', () => {
  it('takes a public enquiry and admits the child end to end', async () => {
    const form = await api().get('/api/public/admissions/GPS');
    const grade3 = form.body.classes.find((c: { name: string }) => c.name === 'Grade 3');
    const e = await api()
      .post('/api/public/admissions')
      .send({ schoolCode: 'GPS', childName: 'Kiara Shetty', classId: grade3.id, parentName: 'Arvind Shetty', phone: '9812312345' });
    expect(e.status).toBe(201);

    const o = as(await login(OFFICE));
    const board = await o.get('/api/admissions/pipeline');
    expect(board.body.columns.new.some((c: { id: string }) => c.id === e.body.id)).toBe(true);
    expect((await o.patch(`/api/admissions/${e.body.id}/stage`, { stage: 'offer' })).status).toBe(200);

    const sections = (await o.get('/api/r/sections/options')).body;
    const wrong = sections.find((s: { label: string }) => s.label === 'Grade 5 A');
    expect((await o.post(`/api/admissions/${e.body.id}/admit`, { sectionId: wrong.id, admissionNo: 'GPS-2026-9001' })).status).toBe(400);
    const right = sections.find((s: { label: string }) => s.label === 'Grade 3 A');
    const adm = await o.post(`/api/admissions/${e.body.id}/admit`, { sectionId: right.id, admissionNo: 'GPS-2026-9001', gender: 'female', relation: 'father' });
    expect(adm.status).toBe(201);
    expect(adm.body.feeLines).toBe(3);

    // the parent can now sign in with OTP and sees the child
    const r1 = await api().post('/api/auth/otp/request').send({ phone: '9812312345' });
    const r2 = await api().post('/api/auth/otp/verify').send({ phone: '9812312345', code: r1.body.devCode });
    const kids = await as(r2.body.accessToken).get('/api/family/children');
    expect(kids.body[0].student.name).toBe('Kiara Shetty');
    expect((await o.post(`/api/admissions/${e.body.id}/admit`, { sectionId: right.id, admissionNo: 'GPS-2026-9002' })).status).toBe(409);
  });

  it('imports students from CSV with a dry run first', async () => {
    const o = as(await login(OFFICE));
    const csv = 'admission_no,first_name,last_name,class,section,roll_no,guardian_name,guardian_phone\nIMP-1,Asha,Kumar,Grade 2,A,31,Ravi Kumar,9811100011\nIMP-2,,Bad,Grade 9,Z,x,,\n';
    const dry = await o.post('/api/students/import', { csv, dryRun: true });
    expect(dry.body.valid).toBe(1);
    expect(dry.body.errors[0].row).toBe(3);
    const good = csv.split('\n').slice(0, 2).join('\n');
    const real = await o.post('/api/students/import', { csv: good, dryRun: false });
    expect(real.body.imported).toBe(1);
  });

  it('issues certificates as PDFs', async () => {
    const pr = as(await login(PRINCIPAL));
    const a = await ananya();
    const r = await pr.get(`/api/students/${a.student.id}/certificate/bonafide`);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
  });
});
