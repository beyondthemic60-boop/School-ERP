/**
 * Fee money logic. Every student owes "student_fees" lines; payments are allocated to lines.
 * Amounts are numeric(12,2) in the DB; we compute in paise (integers) to avoid float errors.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { schema, type Tx } from '../db';
import { badRequest, conflict } from './errors';

export const toPaise = (v: string | number | null | undefined) => Math.round(Number(v ?? 0) * 100);
export const fromPaise = (p: number) => (p / 100).toFixed(2);

/** Create fee lines for every active student of the structure's class (idempotent). */
export async function generateForStructure(tx: Tx, schoolId: string, structureId: string, onlyStudentId?: string) {
  const st = await tx.query.feeStructures.findFirst({
    where: and(eq(schema.feeStructures.id, structureId), eq(schema.feeStructures.schoolId, schoolId)),
  });
  if (!st) throw badRequest('Fee structure not found');
  const insts = await tx.select().from(schema.feeInstallments).where(eq(schema.feeInstallments.structureId, st.id));
  if (!insts.length) throw badRequest('Add instalments to this fee structure first');
  const conds = [eq(schema.students.schoolId, schoolId), eq(schema.sections.classId, st.classId), eq(schema.students.status, 'active')];
  if (onlyStudentId) conds.push(eq(schema.students.id, onlyStudentId));
  const studs = await tx
    .select({ id: schema.students.id })
    .from(schema.students)
    .innerJoin(schema.sections, eq(schema.sections.id, schema.students.sectionId))
    .where(and(...conds));
  if (!studs.length) return 0;
  const values = studs.flatMap((s) =>
    insts.map((i) => ({ schoolId, studentId: s.id, installmentId: i.id, title: i.name, amount: i.amount, dueDate: i.dueDate })),
  );
  const inserted = await tx.insert(schema.studentFees).values(values).onConflictDoNothing().returning({ id: schema.studentFees.id, studentId: schema.studentFees.studentId });
  // apply already-approved concessions to the new lines
  const touched = [...new Set(inserted.map((r) => r.studentId))];
  if (touched.length) {
    const cons = await tx
      .select()
      .from(schema.concessions)
      .where(and(inArray(schema.concessions.studentId, touched), eq(schema.concessions.status, 'approved')));
    for (const c of cons) await applyConcession(tx, c, inserted.filter((r) => r.studentId === c.studentId).map((r) => r.id));
  }
  return inserted.length;
}

/** Apply an approved concession as a discount to open fee lines (optionally only some lines). */
export async function applyConcession(tx: Tx, c: typeof schema.concessions.$inferSelect, lineIds?: string[]) {
  const conds = [eq(schema.studentFees.studentId, c.studentId), inArray(schema.studentFees.status, ['due', 'partial'])];
  if (lineIds) {
    if (!lineIds.length) return;
    conds.push(inArray(schema.studentFees.id, lineIds));
  }
  const lines = await tx.select().from(schema.studentFees).where(and(...conds)).orderBy(schema.studentFees.dueDate);
  let remaining = c.kind === 'amount' ? toPaise(c.value) : Infinity;
  for (const l of lines) {
    const open = toPaise(l.amount) - toPaise(l.discount) - toPaise(l.paid);
    if (open <= 0) continue;
    let d = c.kind === 'percent' ? Math.round((toPaise(l.amount) * Number(c.value)) / 100) : Math.min(open, remaining);
    d = Math.min(d, open);
    if (c.kind === 'amount') remaining -= d;
    const newDiscount = toPaise(l.discount) + d;
    const paidUp = toPaise(l.paid) + newDiscount >= toPaise(l.amount);
    await tx
      .update(schema.studentFees)
      .set({ discount: fromPaise(newDiscount), status: paidUp ? (toPaise(l.paid) > 0 ? 'paid' : 'waived') : l.status })
      .where(eq(schema.studentFees.id, l.id));
    if (remaining <= 0) break;
  }
}

async function nextReceiptNo(tx: Tx, schoolId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${schoolId}))`);
  const school = await tx.query.schools.findFirst({ where: eq(schema.schools.id, schoolId) });
  const prefix = school?.settings?.receiptPrefix || 'RCPT';
  const year = new Date().getFullYear();
  const [{ n }] = (await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.payments)
    .where(and(eq(schema.payments.schoolId, schoolId), sql`${schema.payments.receiptNo} like ${`${prefix}-${year}-%`}`))) as [{ n: number }];
  return `${prefix}-${year}-${String(n + 1).padStart(6, '0')}`;
}

/** Outstanding total of the selected lines; throws if any line is not open or not the student's. */
export async function openBalance(tx: Tx, schoolId: string, studentId: string, lineIds: string[]) {
  const lines = await tx
    .select()
    .from(schema.studentFees)
    .where(and(eq(schema.studentFees.schoolId, schoolId), eq(schema.studentFees.studentId, studentId), inArray(schema.studentFees.id, lineIds)));
  if (lines.length !== new Set(lineIds).size) throw badRequest('Some fee items were not found for this student');
  const open = lines.map((l) => ({ line: l, open: toPaise(l.amount) - toPaise(l.discount) - toPaise(l.paid) }));
  if (open.some((o) => o.open <= 0)) throw conflict('Some selected items are already paid');
  return { open, totalPaise: open.reduce((a, o) => a + o.open, 0) };
}

/** Record a successful payment that settles the selected lines in full. */
export async function settleLines(
  tx: Tx,
  p: { schoolId: string; studentId: string; lineIds: string[]; mode: string; reference?: string | null; collectedBy?: string | null; paidAt?: Date; paymentId?: string },
) {
  const { open, totalPaise } = await openBalance(tx, p.schoolId, p.studentId, p.lineIds);
  const receiptNo = await nextReceiptNo(tx, p.schoolId);
  let paymentId = p.paymentId;
  if (paymentId) {
    await tx
      .update(schema.payments)
      .set({ status: 'success', receiptNo, paidAt: p.paidAt ?? new Date(), reference: p.reference ?? undefined })
      .where(eq(schema.payments.id, paymentId));
  } else {
    const [pay] = await tx
      .insert(schema.payments)
      .values({
        schoolId: p.schoolId,
        studentId: p.studentId,
        amount: fromPaise(totalPaise),
        mode: p.mode,
        reference: p.reference ?? null,
        receiptNo,
        status: 'success',
        paidAt: p.paidAt ?? new Date(),
        collectedBy: p.collectedBy ?? null,
      })
      .returning({ id: schema.payments.id });
    paymentId = pay!.id;
  }
  for (const o of open) {
    await tx.insert(schema.paymentAllocations).values({ paymentId, studentFeeId: o.line.id, amount: fromPaise(o.open) });
    await tx
      .update(schema.studentFees)
      .set({ paid: fromPaise(toPaise(o.line.paid) + o.open), status: 'paid' })
      .where(eq(schema.studentFees.id, o.line.id));
  }
  return { paymentId, receiptNo, amount: totalPaise / 100 };
}
