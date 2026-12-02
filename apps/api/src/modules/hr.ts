import { PayrollRunSchema, formatINR } from '@erp/shared';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { Router, type Request } from 'express';
import { db, schema } from '../db';
import { audit } from '../lib/audit';
import { hasPerm, me, requirePerm } from '../lib/auth';
import { toCsv } from '../lib/csv';
import { badRequest, conflict, forbidden, notFound, parse } from '../lib/errors';
import { notifyUsers } from '../lib/notify';
import { kv, rs, signature, startPdf, table } from '../lib/pdf';

export const hr = Router();

/**
 * Statutory rules used by payroll. These are common defaults; confirm with the school's CA:
 * - EPF employee share 12% of basic, on basic capped at ₹15,000 (when PF applies)
 * - Professional tax ₹200/month when gross > ₹15,000 (Karnataka/Maharashtra-style slab; varies by state)
 * - TDS is not computed here (needs each employee's declarations); add it as a manual deduction.
 */
export const PAYROLL_RULES = { pfRate: 0.12, pfWageCap: 15000, ptThreshold: 15000, ptAmount: 200 };

function daysOf(month: string) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

async function leaveBalance(schoolId: string, staffId: string, year: number) {
  const types = await db.select().from(schema.leaveTypes).where(eq(schema.leaveTypes.schoolId, schoolId));
  const used = await db
    .select({
      leaveTypeId: schema.leaveRequests.leaveTypeId,
      days: sql<number>`sum(least(${schema.leaveRequests.toDate}, ${`${year}-12-31`}::date) - greatest(${schema.leaveRequests.fromDate}, ${`${year}-01-01`}::date) + 1)::int`,
    })
    .from(schema.leaveRequests)
    .where(
      and(
        eq(schema.leaveRequests.staffId, staffId),
        eq(schema.leaveRequests.status, 'approved'),
        lte(schema.leaveRequests.fromDate, `${year}-12-31`),
        gte(schema.leaveRequests.toDate, `${year}-01-01`),
      ),
    )
    .groupBy(schema.leaveRequests.leaveTypeId);
  const u = new Map(used.map((x) => [x.leaveTypeId, x.days]));
  return types.map((t) => ({ leaveTypeId: t.id, name: t.name, quota: t.annualQuota, used: u.get(t.id) ?? 0, left: Math.max(0, t.annualQuota - (u.get(t.id) ?? 0)), paid: t.paid }));
}

hr.get('/staff/:id/leave-balance', async (req, res) => {
  const u = me(req);
  const staffId = req.params.id === 'me' ? u.staffId : String(req.params.id);
  if (!staffId) throw badRequest('No staff profile linked');
  if (staffId !== u.staffId && !hasPerm(req, 'hr:view')) throw forbidden();
  res.json(await leaveBalance(u.schoolId, staffId, Number(req.query.year ?? new Date().getFullYear())));
});

hr.get('/my/leave', async (req, res) => {
  const u = me(req);
  if (!u.staffId) throw badRequest('No staff profile linked');
  const rows = await db
    .select({
      id: schema.leaveRequests.id,
      fromDate: schema.leaveRequests.fromDate,
      toDate: schema.leaveRequests.toDate,
      reason: schema.leaveRequests.reason,
      status: schema.leaveRequests.status,
      type: sql<string | null>`(select name from leave_types where id = ${schema.leaveRequests.leaveTypeId})`,
    })
    .from(schema.leaveRequests)
    .where(eq(schema.leaveRequests.staffId, u.staffId))
    .orderBy(desc(schema.leaveRequests.fromDate));
  res.json({ requests: rows, balance: await leaveBalance(u.schoolId, u.staffId, new Date().getFullYear()) });
});

/** Compute (or recompute while in draft) the payroll for a month */
hr.post('/payroll/run', requirePerm('payroll:create'), async (req, res) => {
  const { month } = parse(PayrollRunSchema, req.body);
  const u = me(req);
  const existing = await db.query.payrollRuns.findFirst({ where: and(eq(schema.payrollRuns.schoolId, u.schoolId), eq(schema.payrollRuns.month, month)) });
  if (existing && existing.status !== 'draft') throw conflict('Payroll for this month is already approved');
  const days = daysOf(month);
  const holidays = new Set(
    (
      await db
        .select({ d: schema.events.startDate })
        .from(schema.events)
        .where(and(eq(schema.events.schoolId, u.schoolId), eq(schema.events.kind, 'holiday'), gte(schema.events.startDate, days[0]!), lte(schema.events.startDate, days.at(-1)!)))
    ).map((r) => r.d),
  );
  const working = days.filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0 && !holidays.has(d));
  const staffRows = await db.select().from(schema.staff).where(and(eq(schema.staff.schoolId, u.schoolId), eq(schema.staff.status, 'active')));
  const att = await db
    .select()
    .from(schema.staffAttendance)
    .where(and(eq(schema.staffAttendance.schoolId, u.schoolId), gte(schema.staffAttendance.date, days[0]!), lte(schema.staffAttendance.date, days.at(-1)!)));
  const leaves = await db
    .select({ staffId: schema.leaveRequests.staffId, from: schema.leaveRequests.fromDate, to: schema.leaveRequests.toDate, paid: sql<boolean>`coalesce((select paid from leave_types where id = ${schema.leaveRequests.leaveTypeId}), true)` })
    .from(schema.leaveRequests)
    .where(and(eq(schema.leaveRequests.schoolId, u.schoolId), eq(schema.leaveRequests.kind, 'staff'), eq(schema.leaveRequests.status, 'approved'), lte(schema.leaveRequests.fromDate, days.at(-1)!), gte(schema.leaveRequests.toDate, days[0]!)));

  const slips = staffRows.map((s) => {
    const basic = Number(s.basicSalary ?? 0);
    const allow = Number(s.allowances ?? 0);
    let lop = 0; // loss-of-pay days
    for (const d of working) {
      const a = att.find((x) => x.staffId === s.id && x.date === d);
      const leave = leaves.find((l) => l.staffId === s.id && l.from <= d && l.to >= d);
      if (leave) {
        if (!leave.paid) lop += 1;
      } else if (a?.status === 'A') lop += 1;
      else if (a?.status === 'H') lop += 0.5;
    }
    const paidDays = Math.max(0, working.length - lop);
    const factor = working.length ? paidDays / working.length : 0;
    const gross = Math.round((basic + allow) * factor * 100) / 100;
    const deductions: { name: string; amount: number }[] = [];
    if (s.pfApplicable && basic > 0) deductions.push({ name: 'EPF (12%)', amount: Math.round(Math.min(basic * factor, PAYROLL_RULES.pfWageCap) * PAYROLL_RULES.pfRate) });
    if (gross > PAYROLL_RULES.ptThreshold) deductions.push({ name: 'Professional tax', amount: PAYROLL_RULES.ptAmount });
    const net = Math.round((gross - deductions.reduce((a, d) => a + d.amount, 0)) * 100) / 100;
    return { staffId: s.id, workingDays: working.length, paidDays: paidDays.toFixed(1), gross: gross.toFixed(2), deductions, net: net.toFixed(2) };
  });

  const run = await db.transaction(async (tx) => {
    let run = existing;
    if (run) await tx.delete(schema.payslips).where(eq(schema.payslips.runId, run.id));
    else [run] = await tx.insert(schema.payrollRuns).values({ schoolId: u.schoolId, month, createdBy: u.id }).returning();
    if (slips.length) await tx.insert(schema.payslips).values(slips.map((p) => ({ ...p, runId: run!.id, schoolId: u.schoolId })));
    const total = slips.reduce((a, p) => a + Number(p.net), 0);
    await tx.update(schema.payrollRuns).set({ totalNet: total.toFixed(2) }).where(eq(schema.payrollRuns.id, run!.id));
    await audit(req, existing ? 'update' : 'create', 'payroll_runs', run!.id, null, { month, staff: slips.length, total }, tx);
    return run!;
  });
  res.status(201).json({ runId: run.id, month, staff: slips.length, workingDays: working.length });
});

hr.get('/payroll', requirePerm('payroll:view'), async (req, res) => {
  res.json(await db.select().from(schema.payrollRuns).where(eq(schema.payrollRuns.schoolId, me(req).schoolId)).orderBy(desc(schema.payrollRuns.month)));
});

hr.get('/payroll/:id', requirePerm('payroll:view'), async (req, res) => {
  const run = await db.query.payrollRuns.findFirst({ where: and(eq(schema.payrollRuns.id, String(req.params.id)), eq(schema.payrollRuns.schoolId, me(req).schoolId)) });
  if (!run) throw notFound();
  const slips = await db
    .select({ id: schema.payslips.id, staffId: schema.payslips.staffId, name: schema.staff.name, designation: schema.staff.designation, workingDays: schema.payslips.workingDays, paidDays: schema.payslips.paidDays, gross: schema.payslips.gross, deductions: schema.payslips.deductions, net: schema.payslips.net })
    .from(schema.payslips)
    .innerJoin(schema.staff, eq(schema.staff.id, schema.payslips.staffId))
    .where(eq(schema.payslips.runId, run.id))
    .orderBy(schema.staff.name);
  res.json({ run, payslips: slips });
});

hr.post('/payroll/:id/approve', requirePerm('payroll:approve'), async (req, res) => {
  const run = await db.query.payrollRuns.findFirst({ where: and(eq(schema.payrollRuns.id, String(req.params.id)), eq(schema.payrollRuns.schoolId, me(req).schoolId)) });
  if (!run) throw notFound();
  if (run.status !== 'draft') throw conflict('Already approved');
  await db.update(schema.payrollRuns).set({ status: 'approved' }).where(eq(schema.payrollRuns.id, run.id));
  await audit(req, 'approve', 'payroll_runs', run.id, { status: 'draft' }, { status: 'approved' });
  const slips = await db.select({ userId: schema.staff.userId, net: schema.payslips.net }).from(schema.payslips).innerJoin(schema.staff, eq(schema.staff.id, schema.payslips.staffId)).where(eq(schema.payslips.runId, run.id));
  for (const s of slips) {
    if (s.userId) await notifyUsers(run.schoolId, [s.userId], { title: `Payslip for ${run.month}`, body: `Net pay ${formatINR(s.net)}. View it in the app.`, data: { type: 'payslip', runId: run.id } });
  }
  res.json({ status: 'approved' });
});

hr.post('/payroll/:id/mark-paid', requirePerm('payroll:approve'), async (req, res) => {
  const r = await db
    .update(schema.payrollRuns)
    .set({ status: 'paid' })
    .where(and(eq(schema.payrollRuns.id, String(req.params.id)), eq(schema.payrollRuns.schoolId, me(req).schoolId), eq(schema.payrollRuns.status, 'approved')))
    .returning();
  if (!r.length) throw conflict('Approve the payroll first');
  await audit(req, 'update', 'payroll_runs', r[0]!.id, { status: 'approved' }, { status: 'paid' });
  res.json({ status: 'paid' });
});

/** Bank transfer file (CSV) — map columns to your bank's bulk-upload template */
hr.get('/payroll/:id/bank-file', requirePerm('payroll:export'), async (req, res) => {
  const run = await db.query.payrollRuns.findFirst({ where: and(eq(schema.payrollRuns.id, String(req.params.id)), eq(schema.payrollRuns.schoolId, me(req).schoolId)) });
  if (!run) throw notFound();
  if (run.status === 'draft') throw conflict('Approve the payroll first');
  const rows = await db
    .select({ employee_no: schema.staff.employeeNo, name: schema.staff.name, account_last4: schema.staff.bankAccount, net_pay: schema.payslips.net, narration: sql<string>`'Salary ' || ${run.month}` })
    .from(schema.payslips)
    .innerJoin(schema.staff, eq(schema.staff.id, schema.payslips.staffId))
    .where(eq(schema.payslips.runId, run.id));
  res.setHeader('content-type', 'text/csv');
  res.setHeader('content-disposition', `attachment; filename="salary-${run.month}.csv"`);
  res.send(toCsv(rows));
});

async function payslipAccess(req: Request, id: string) {
  const u = me(req);
  const p = await db.query.payslips.findFirst({ where: and(eq(schema.payslips.id, id), eq(schema.payslips.schoolId, u.schoolId)) });
  if (!p) throw notFound();
  if (p.staffId !== u.staffId && !hasPerm(req, 'payroll:view')) throw forbidden();
  const run = await db.query.payrollRuns.findFirst({ where: eq(schema.payrollRuns.id, p.runId) });
  if (run!.status === 'draft' && !hasPerm(req, 'payroll:view')) throw forbidden('Not yet approved');
  return { p, run: run! };
}

hr.get('/payslips/:id/pdf', async (req, res) => {
  const { p, run } = await payslipAccess(req, String(req.params.id));
  const [st, school] = await Promise.all([db.query.staff.findFirst({ where: eq(schema.staff.id, p.staffId) }), db.query.schools.findFirst({ where: eq(schema.schools.id, p.schoolId) })]);
  const doc = startPdf(res, `payslip-${run.month}-${st!.employeeNo}.pdf`, school!, `Payslip · ${run.month}`);
  kv(doc, [
    ['Employee', `${st!.name} (${st!.employeeNo})`],
    ['Designation', st!.designation ?? '—'],
    ['Working days / paid days', `${p.workingDays} / ${p.paidDays}`],
    ['Bank account', st!.bankAccount ? `XXXX${st!.bankAccount}` : '—'],
  ]);
  table(
    doc,
    ['Earnings / deductions', 'Amount'],
    [['Gross earnings', rs(p.gross)], ...p.deductions.map((d) => [`Less: ${d.name}`, rs(d.amount)]), ['Net pay', rs(p.net)]],
    [345, 150],
    ['left', 'right'],
  );
  signature(doc, 'Accounts');
  doc.end();
});

hr.get('/my/payslips', async (req, res) => {
  const u = me(req);
  if (!u.staffId) throw badRequest('No staff profile linked');
  const rows = await db
    .select({ id: schema.payslips.id, month: schema.payrollRuns.month, net: schema.payslips.net, gross: schema.payslips.gross })
    .from(schema.payslips)
    .innerJoin(schema.payrollRuns, eq(schema.payrollRuns.id, schema.payslips.runId))
    .where(and(eq(schema.payslips.staffId, u.staffId), inArray(schema.payrollRuns.status, ['approved', 'paid'])))
    .orderBy(desc(schema.payrollRuns.month));
  res.json(rows);
});
