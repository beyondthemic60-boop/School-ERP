import {
  CollectPaymentSchema,
  ConfirmOnlinePaymentSchema,
  DecisionSchema,
  GenerateInvoicesSchema,
  ReminderSchema,
  formatDate,
  formatINR,
  fullName,
} from '@erp/shared';
import { and, desc, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm';
import express, { Router, type Request } from 'express';
import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../lib/audit';
import { hasPerm, me, requirePerm } from '../lib/auth';
import { toCsv } from '../lib/csv';
import { env } from '../lib/env';
import { badRequest, conflict, forbidden, notFound, parse } from '../lib/errors';
import { applyConcession, fromPaise, generateForStructure, openBalance, settleLines, toPaise } from '../lib/fees';
import { guardianUserIds, notifyUsers } from '../lib/notify';
import { createOrder, sandboxCheckout, verifyPayment } from '../lib/payments';
import { kv, rs, signature, startPdf, table } from '../lib/pdf';
import { familyStudentIds } from '../lib/scope';
import { feeSummary } from '../lib/stats';

export const fees = Router();

const monthStart = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
};
const monthEnd = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10);
};

fees.get('/summary', requirePerm('fees:view'), async (req, res) => {
  const sid = me(req).schoolId;
  const [[paid], [due], [od], [online]] = await Promise.all([
    db
      .select({ v: sql<number>`coalesce(sum(${schema.payments.amount}),0)::float` })
      .from(schema.payments)
      .where(and(eq(schema.payments.schoolId, sid), eq(schema.payments.status, 'success'), gte(schema.payments.paidAt, new Date(monthStart())))),
    db
      .select({
        outstanding: sql<number>`coalesce(sum(${schema.studentFees.amount} - ${schema.studentFees.discount} - ${schema.studentFees.paid}),0)::float`,
        dueThisMonth: sql<number>`coalesce(sum(case when ${schema.studentFees.dueDate} between ${monthStart()} and ${monthEnd()} then ${schema.studentFees.amount} - ${schema.studentFees.discount} else 0 end),0)::float`,
      })
      .from(schema.studentFees)
      .where(and(eq(schema.studentFees.schoolId, sid), inArray(schema.studentFees.status, ['due', 'partial', 'paid']))),
    db
      .select({ n: sql<number>`count(distinct ${schema.studentFees.studentId})::int` })
      .from(schema.studentFees)
      .where(and(eq(schema.studentFees.schoolId, sid), inArray(schema.studentFees.status, ['due', 'partial']), lt(schema.studentFees.dueDate, sql`current_date - 30`))),
    db
      .select({
        all: sql<number>`coalesce(sum(${schema.payments.amount}),0)::float`,
        online: sql<number>`coalesce(sum(case when ${schema.payments.mode} in ('online','upi','card','netbanking') then ${schema.payments.amount} else 0 end),0)::float`,
      })
      .from(schema.payments)
      .where(and(eq(schema.payments.schoolId, sid), eq(schema.payments.status, 'success'))),
  ]);
  // "outstanding" above includes paid lines' zero balances; recompute only open lines
  const [{ open }] = await db
    .select({ open: sql<number>`coalesce(sum(${schema.studentFees.amount} - ${schema.studentFees.discount} - ${schema.studentFees.paid}),0)::float` })
    .from(schema.studentFees)
    .where(and(eq(schema.studentFees.schoolId, sid), inArray(schema.studentFees.status, ['due', 'partial'])));
  res.json({
    collectedThisMonth: paid!.v,
    dueThisMonth: due!.dueThisMonth,
    outstanding: open,
    overdue30Students: od!.n,
    onlineShare: online!.all ? Math.round((online!.online / online!.all) * 100) : 0,
  });
});

fees.get('/students/:id', async (req, res) => {
  const id = String(req.params.id);
  await canSeeStudentFees(req, id);
  const [summary, history] = await Promise.all([
    feeSummary(id),
    db
      .select()
      .from(schema.payments)
      .where(and(eq(schema.payments.studentId, id), eq(schema.payments.status, 'success')))
      .orderBy(desc(schema.payments.paidAt)),
  ]);
  res.json({ ...summary, payments: history });
});

async function canSeeStudentFees(req: Request, studentId: string) {
  const s = await db.query.students.findFirst({ where: and(eq(schema.students.id, studentId), eq(schema.students.schoolId, me(req).schoolId)) });
  if (!s) throw notFound('Student not found');
  if (hasPerm(req, 'fees:view')) return s;
  if ((await familyStudentIds(req)).includes(studentId)) return s;
  throw forbidden();
}

fees.post('/generate', requirePerm('fees:create'), async (req, res) => {
  const { structureId } = parse(GenerateInvoicesSchema, req.body);
  const created = await db.transaction((tx) => generateForStructure(tx, me(req).schoolId, structureId));
  await audit(req, 'generate_invoices', 'fee_structures', structureId, null, { created });
  res.json({ created });
});

fees.post('/lines', requirePerm('fees:create'), async (req, res) => {
  const b = parse(
    z.object({ studentId: z.string().uuid(), title: z.string().min(2), amount: z.number().positive(), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
    req.body,
  );
  await canSeeStudentFees(req, b.studentId);
  const [row] = await db
    .insert(schema.studentFees)
    .values({ schoolId: me(req).schoolId, studentId: b.studentId, title: b.title, amount: b.amount.toFixed(2), dueDate: b.dueDate })
    .returning();
  await audit(req, 'create', 'student_fees', row!.id, null, b);
  res.status(201).json(row);
});

fees.post('/lines/:id/waive', requirePerm('fees:approve'), async (req, res) => {
  const line = await db.query.studentFees.findFirst({ where: and(eq(schema.studentFees.id, String(req.params.id)), eq(schema.studentFees.schoolId, me(req).schoolId)) });
  if (!line) throw notFound();
  if (toPaise(line.paid) > 0) throw conflict('Part of this item is paid; give a concession instead');
  await db.update(schema.studentFees).set({ status: 'waived', discount: line.amount }).where(eq(schema.studentFees.id, line.id));
  await audit(req, 'waive', 'student_fees', line.id, line, { status: 'waived' });
  res.status(204).end();
});

/** Counter collection: cash, cheque, UPI at the counter, bank transfer */
fees.post('/collect', requirePerm('fees:create'), async (req, res) => {
  const b = parse(CollectPaymentSchema, req.body);
  if (['cheque', 'bank_transfer'].includes(b.mode) && !b.reference) throw badRequest('Enter the cheque / UTR number');
  const u = me(req);
  await canSeeStudentFees(req, b.studentId);
  const result = await db.transaction(async (tx) => {
    const r = await settleLines(tx, {
      schoolId: u.schoolId,
      studentId: b.studentId,
      lineIds: b.studentFeeIds,
      mode: b.mode,
      reference: b.reference,
      collectedBy: u.id,
      paidAt: b.paidOn ? new Date(`${b.paidOn}T12:00:00`) : new Date(),
    });
    await audit(req, 'payment', 'payments', r.paymentId, null, { ...b, amount: r.amount, receiptNo: r.receiptNo }, tx);
    return r;
  });
  await notifyPaid(u.schoolId, b.studentId, result.amount, result.receiptNo);
  res.status(201).json(result);
});

async function notifyPaid(schoolId: string, studentId: string, amount: number, receiptNo: string) {
  const g = await guardianUserIds([studentId]);
  await notifyUsers(schoolId, g.map((x) => x.userId), {
    title: 'Fee payment received',
    body: `${formatINR(amount)} received. Receipt ${receiptNo}.`,
    data: { type: 'receipt', studentId },
    sms: true,
  });
}

/** Online payment step 1: create a gateway order (parents in the app, or a payment link from the office) */
fees.post('/orders', async (req, res) => {
  const b = parse(z.object({ studentId: z.string().uuid(), studentFeeIds: z.array(z.string().uuid()).min(1) }), req.body);
  await canSeeStudentFees(req, b.studentId);
  const u = me(req);
  const { totalPaise } = await openBalance(db as never, u.schoolId, b.studentId, b.studentFeeIds);
  const order = await createOrder(totalPaise / 100, `fee-${b.studentId.slice(0, 8)}`);
  await db.insert(schema.payments).values({
    schoolId: u.schoolId,
    studentId: b.studentId,
    amount: fromPaise(totalPaise),
    mode: 'online',
    status: 'pending',
    gatewayOrderId: order.orderId,
    reference: JSON.stringify(b.studentFeeIds),
    collectedBy: u.id,
  });
  res.status(201).json(order);
});

/** Sandbox only: simulate the gateway checkout so the flow works without Razorpay keys */
fees.post('/orders/:orderId/sandbox-pay', async (req, res) => {
  const pay = await db.query.payments.findFirst({
    where: and(eq(schema.payments.gatewayOrderId, String(req.params.orderId)), eq(schema.payments.schoolId, me(req).schoolId)),
  });
  if (!pay) throw notFound('Order not found');
  res.json(sandboxCheckout(pay.gatewayOrderId!));
});

/** Online payment step 2: the client returns the gateway's signed result */
fees.post('/orders/confirm', async (req, res) => {
  const b = parse(ConfirmOnlinePaymentSchema, req.body);
  if (!verifyPayment(b.orderId, b.gatewayPaymentId, b.signature)) throw badRequest('Payment could not be verified');
  const result = await confirmOrder(b.orderId, b.gatewayPaymentId, me(req).schoolId);
  res.json(result);
});

async function confirmOrder(orderId: string, gatewayPaymentId: string, schoolId?: string) {
  const conds = [eq(schema.payments.gatewayOrderId, orderId)];
  if (schoolId) conds.push(eq(schema.payments.schoolId, schoolId));
  const pay = await db.query.payments.findFirst({ where: and(...conds) });
  if (!pay) throw notFound('Order not found');
  if (pay.status === 'success') return { paymentId: pay.id, receiptNo: pay.receiptNo, amount: Number(pay.amount), alreadyConfirmed: true };
  const lineIds = JSON.parse(pay.reference ?? '[]') as string[];
  const r = await db.transaction(async (tx) => {
    await tx.execute(sql`select 1 from payments where id = ${pay.id} for update`);
    return settleLines(tx, {
      schoolId: pay.schoolId,
      studentId: pay.studentId,
      lineIds,
      mode: 'online',
      reference: gatewayPaymentId,
      paymentId: pay.id,
    });
  });
  await db.update(schema.payments).set({ gatewayPaymentId }).where(eq(schema.payments.id, pay.id));
  await db.insert(schema.auditLogs).values({ schoolId: pay.schoolId, userId: pay.collectedBy, action: 'payment', entity: 'payments', entityId: pay.id, after: { orderId, gatewayPaymentId, receiptNo: r.receiptNo } });
  await notifyPaid(pay.schoolId, pay.studentId, r.amount, r.receiptNo);
  return r;
}

/** Razorpay webhook (payment.captured) — a backstop in case the app closes before confirming */
export const gatewayWebhook = Router();
gatewayWebhook.post('/razorpay', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!env.RAZORPAY_WEBHOOK_SECRET) throw notFound();
  const sig = String(req.headers['x-razorpay-signature'] ?? '');
  const expected = createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET).update(req.body as Buffer).digest('hex');
  if (sig !== expected) throw badRequest('Bad signature');
  const evt = JSON.parse((req.body as Buffer).toString('utf8'));
  if (evt.event === 'payment.captured') {
    const p = evt.payload?.payment?.entity;
    if (p?.order_id) await confirmOrder(p.order_id, p.id).catch((e) => console.error('webhook confirm failed', e));
  }
  res.json({ ok: true });
});

fees.get('/receipts/:paymentId', async (req, res) => {
  const pay = await db.query.payments.findFirst({
    where: and(eq(schema.payments.id, String(req.params.paymentId)), eq(schema.payments.schoolId, me(req).schoolId), eq(schema.payments.status, 'success')),
  });
  if (!pay) throw notFound('Receipt not found');
  const s = await canSeeStudentFees(req, pay.studentId);
  const [school, alloc, sec] = await Promise.all([
    db.query.schools.findFirst({ where: eq(schema.schools.id, pay.schoolId) }),
    db
      .select({ title: schema.studentFees.title, amount: schema.paymentAllocations.amount })
      .from(schema.paymentAllocations)
      .innerJoin(schema.studentFees, eq(schema.studentFees.id, schema.paymentAllocations.studentFeeId))
      .where(eq(schema.paymentAllocations.paymentId, pay.id)),
    db
      .select({ label: sql<string>`${schema.classes.name} || ' ' || ${schema.sections.name}` })
      .from(schema.sections)
      .innerJoin(schema.classes, eq(schema.classes.id, schema.sections.classId))
      .where(eq(schema.sections.id, s.sectionId)),
  ]);
  const doc = startPdf(res, `${pay.receiptNo}.pdf`, school!, 'Fee Receipt');
  kv(doc, [
    ['Receipt no.', pay.receiptNo ?? ''],
    ['Date', formatDate(pay.paidAt)],
    ['Student', `${fullName(s)} (${s.admissionNo})`],
    ['Class', sec[0]?.label ?? ''],
    ['Payment mode', pay.mode.replace('_', ' ').toUpperCase() + (pay.reference && pay.mode !== 'online' ? ` · ${pay.reference}` : pay.gatewayPaymentId ? ` · ${pay.gatewayPaymentId}` : '')],
    ...(school?.settings?.gstin ? ([['GSTIN', school.settings.gstin]] as [string, string][]) : []),
  ]);
  table(doc, ['Item', 'Amount'], [...alloc.map((a) => [a.title, rs(a.amount)]), ['Total', rs(pay.amount)]], [345, 150], ['left', 'right']);
  doc.fontSize(9).fillColor('#555').text('This is a computer-generated receipt.');
  signature(doc, 'Accountant');
  doc.end();
});

fees.get('/defaulters', requirePerm('fees:view'), async (req, res) => {
  const days = Math.max(0, Number(req.query.overdueDays ?? 30));
  const rows = await db
    .select({
      studentId: schema.students.id,
      firstName: schema.students.firstName,
      lastName: schema.students.lastName,
      admissionNo: schema.students.admissionNo,
      section: sql<string>`${schema.classes.name} || ' ' || ${schema.sections.name}`,
      amount: sql<number>`sum(${schema.studentFees.amount} - ${schema.studentFees.discount} - ${schema.studentFees.paid})::float`,
      oldestDue: sql<string>`min(${schema.studentFees.dueDate})`,
      daysOverdue: sql<number>`(current_date - min(${schema.studentFees.dueDate}))::int`,
      lastReminderAt: sql<string | null>`max(${schema.studentFees.lastReminderAt})`,
    })
    .from(schema.studentFees)
    .innerJoin(schema.students, eq(schema.students.id, schema.studentFees.studentId))
    .innerJoin(schema.sections, eq(schema.sections.id, schema.students.sectionId))
    .innerJoin(schema.classes, eq(schema.classes.id, schema.sections.classId))
    .where(
      and(
        eq(schema.studentFees.schoolId, me(req).schoolId),
        inArray(schema.studentFees.status, ['due', 'partial']),
        lte(schema.studentFees.dueDate, sql`current_date - ${days}::int`),
      ),
    )
    .groupBy(schema.students.id, schema.classes.name, schema.sections.name)
    .orderBy(sql`min(${schema.studentFees.dueDate})`);
  res.json(rows.map((r) => ({ ...r, name: fullName(r) })));
});

fees.post('/reminders', requirePerm('fees:edit'), async (req, res) => {
  const b = parse(ReminderSchema, req.body);
  const sid = me(req).schoolId;
  const conds = [
    eq(schema.studentFees.schoolId, sid),
    inArray(schema.studentFees.status, ['due', 'partial']),
    lte(schema.studentFees.dueDate, sql`current_date - ${b.overdueDays}::int`),
  ];
  if (b.studentIds?.length) conds.push(inArray(schema.studentFees.studentId, b.studentIds));
  const due = await db
    .select({
      studentId: schema.studentFees.studentId,
      name: schema.students.firstName,
      amount: sql<number>`sum(${schema.studentFees.amount} - ${schema.studentFees.discount} - ${schema.studentFees.paid})::float`,
    })
    .from(schema.studentFees)
    .innerJoin(schema.students, eq(schema.students.id, schema.studentFees.studentId))
    .where(and(...conds))
    .groupBy(schema.studentFees.studentId, schema.students.firstName);
  const parents = await guardianUserIds(due.map((d) => d.studentId));
  let sent = 0;
  for (const d of due) {
    const ids = parents.filter((p) => p.studentId === d.studentId).map((p) => p.userId);
    sent += await notifyUsers(sid, ids, {
      title: 'Fee reminder',
      body: `${formatINR(d.amount)} is due for ${d.name}. Pay in the SchoolOS app.`,
      data: { type: 'fee_due', studentId: d.studentId },
      sms: true,
    });
  }
  await db
    .update(schema.studentFees)
    .set({ lastReminderAt: new Date() })
    .where(and(...conds));
  await audit(req, 'reminders', 'student_fees', null, null, { students: due.length, sent });
  res.json({ students: due.length, notified: sent });
});

fees.post('/concessions/:id/decision', requirePerm('fees:approve'), async (req, res) => {
  const { decision } = parse(DecisionSchema, req.body);
  const u = me(req);
  const c = await db.query.concessions.findFirst({ where: and(eq(schema.concessions.id, String(req.params.id)), eq(schema.concessions.schoolId, u.schoolId)) });
  if (!c) throw notFound('Concession not found');
  if (c.status !== 'pending') throw conflict('Already decided');
  await db.transaction(async (tx) => {
    const [updated] = await tx.update(schema.concessions).set({ status: decision, decidedBy: u.id }).where(eq(schema.concessions.id, c.id)).returning();
    if (decision === 'approved') await applyConcession(tx, updated!);
    await audit(req, decision === 'approved' ? 'approve' : 'reject', 'concessions', c.id, c, { status: decision }, tx);
  });
  res.json({ status: decision });
});

fees.get('/transactions', requirePerm('fees:view'), async (req, res) => {
  const from = String(req.query.from ?? new Date().toISOString().slice(0, 10));
  const to = String(req.query.to ?? from);
  const rows = await db
    .select({
      id: schema.payments.id,
      receiptNo: schema.payments.receiptNo,
      amount: schema.payments.amount,
      mode: schema.payments.mode,
      paidAt: schema.payments.paidAt,
      collectedBy: schema.payments.collectedBy,
      studentId: schema.students.id,
      firstName: schema.students.firstName,
      lastName: schema.students.lastName,
      section: sql<string>`${schema.classes.name} || ' ' || ${schema.sections.name}`,
    })
    .from(schema.payments)
    .innerJoin(schema.students, eq(schema.students.id, schema.payments.studentId))
    .innerJoin(schema.sections, eq(schema.sections.id, schema.students.sectionId))
    .innerJoin(schema.classes, eq(schema.classes.id, schema.sections.classId))
    .where(
      and(
        eq(schema.payments.schoolId, me(req).schoolId),
        eq(schema.payments.status, 'success'),
        gte(schema.payments.paidAt, new Date(`${from}T00:00:00`)),
        lte(schema.payments.paidAt, new Date(`${to}T23:59:59.999`)),
      ),
    )
    .orderBy(desc(schema.payments.paidAt));
  res.json(rows.map((r) => ({ ...r, name: fullName(r), amount: Number(r.amount) })));
});

/** Tally-friendly export of receipts (one voucher per payment) */
fees.get('/export/tally', requirePerm('fees:export'), async (req, res) => {
  const from = String(req.query.from ?? monthStart());
  const to = String(req.query.to ?? new Date().toISOString().slice(0, 10));
  const rows = await db
    .select({
      date: sql<string>`to_char(${schema.payments.paidAt} at time zone 'Asia/Kolkata', 'DD-MM-YYYY')`,
      voucher_type: sql<string>`'Receipt'`,
      voucher_no: schema.payments.receiptNo,
      ledger: sql<string>`case when ${schema.payments.mode} = 'cash' then 'Cash' else 'Bank' end`,
      party: sql<string>`${schema.students.firstName} || coalesce(' ' || ${schema.students.lastName}, '') || ' (' || ${schema.students.admissionNo} || ')'`,
      amount: schema.payments.amount,
      mode: schema.payments.mode,
      reference: sql<string>`coalesce(${schema.payments.gatewayPaymentId}, ${schema.payments.reference}, '')`,
    })
    .from(schema.payments)
    .innerJoin(schema.students, eq(schema.students.id, schema.payments.studentId))
    .where(
      and(
        eq(schema.payments.schoolId, me(req).schoolId),
        eq(schema.payments.status, 'success'),
        gte(schema.payments.paidAt, new Date(`${from}T00:00:00`)),
        lte(schema.payments.paidAt, new Date(`${to}T23:59:59.999`)),
      ),
    )
    .orderBy(schema.payments.paidAt);
  res.setHeader('content-type', 'text/csv');
  res.setHeader('content-disposition', `attachment; filename="fee-receipts-${from}-to-${to}.csv"`);
  res.send(toCsv(rows));
});

/**
 * Hosted checkout page for the mobile app: the app opens
 *   /api/payments/checkout/<orderId>?access_token=…
 * in an in-app browser. With Razorpay keys set it runs Razorpay Checkout; otherwise a sandbox
 * button simulates it. Either way it confirms the payment and returns to schoolos://payment.
 */
export const checkoutPage = Router();
checkoutPage.get('/:orderId', async (req, res) => {
  const orderId = String(req.params.orderId);
  const token = String(req.query.access_token ?? '');
  // Where to send the parent back to: the installed app (schoolos://) or Expo Go during development (exp://)
  const ret = String(req.query.return ?? '');
  const backTo = /^(schoolos|exp|exps):\/\//.test(ret) ? ret : 'schoolos://payment';
  const pay = await db.query.payments.findFirst({ where: eq(schema.payments.gatewayOrderId, orderId) });
  if (!pay) throw notFound('Order not found');
  const school = await db.query.schools.findFirst({ where: eq(schema.schools.id, pay.schoolId) });
  const live = !!(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
  const cfg = JSON.stringify({ orderId, token, backTo, amount: Math.round(Number(pay.amount) * 100), key: env.RAZORPAY_KEY_ID, name: school?.name ?? 'School fees', live }).replace(/</g, '\\u003c');
  res.setHeader('content-security-policy', "default-src 'self' https://checkout.razorpay.com https://api.razorpay.com; script-src 'unsafe-inline' https://checkout.razorpay.com; style-src 'unsafe-inline'; frame-src https://api.razorpay.com https://checkout.razorpay.com; connect-src 'self' https://api.razorpay.com");
  res.type('html').send(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pay fees</title>
<style>body{font-family:system-ui,sans-serif;margin:0;padding:32px 20px;color:#1a1d23;text-align:center}button{width:100%;height:52px;border:0;border-radius:12px;background:##0d9488;color:#fff;font-size:16px;font-weight:600}p{color:#5b6270}</style>
${live ? '<script src="https://checkout.razorpay.com/v1/checkout.js"></script>' : ''}</head><body>
<h2>${(school?.name ?? '').replace(/[<>&]/g, '')}</h2><p id="m">Amount: ₹${Number(pay.amount).toLocaleString('en-IN')}</p><button id="b">Pay now</button>
<script>
const c=${cfg};
const back=(s)=>{location.href=c.backTo+(c.backTo.includes('?')?'&':'?')+'status='+s};
async function confirm(r){const x=await fetch('/api/fees/orders/confirm',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+c.token},body:JSON.stringify(r)});back(x.ok?'success':'failed')}
document.getElementById('b').onclick=async()=>{
 if(!c.live){const r=await fetch('/api/fees/orders/'+c.orderId+'/sandbox-pay',{method:'POST',headers:{authorization:'Bearer '+c.token}});return confirm(await r.json())}
 new Razorpay({key:c.key,amount:c.amount,currency:'INR',name:c.name,order_id:c.orderId,handler:(r)=>confirm({orderId:r.razorpay_order_id,gatewayPaymentId:r.razorpay_payment_id,signature:r.razorpay_signature}),modal:{ondismiss:()=>back('cancelled')}}).open()};
</script></body></html>`);
});
