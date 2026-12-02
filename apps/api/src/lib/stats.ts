import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db, schema } from '../db';

/** Attendance % per student over an optional date range (late counts as present, half-day as 0.5). */
export async function attendancePercent(studentIds: string[], from?: string, to?: string) {
  if (!studentIds.length) return new Map<string, number | null>();
  const conds = [inArray(schema.attendanceRecords.studentId, studentIds), sql`${schema.attendanceSessions.period} is null`];
  if (from) conds.push(gte(schema.attendanceSessions.date, from));
  if (to) conds.push(lte(schema.attendanceSessions.date, to));
  const rows = await db
    .select({
      studentId: schema.attendanceRecords.studentId,
      total: sql<number>`count(*)::int`,
      present: sql<number>`sum(case when ${schema.attendanceRecords.status} in ('P','L') then 1 when ${schema.attendanceRecords.status} = 'H' then 0.5 else 0 end)::float`,
    })
    .from(schema.attendanceRecords)
    .innerJoin(schema.attendanceSessions, eq(schema.attendanceSessions.id, schema.attendanceRecords.sessionId))
    .where(and(...conds))
    .groupBy(schema.attendanceRecords.studentId);
  const m = new Map<string, number | null>(studentIds.map((id) => [id, null]));
  for (const r of rows) m.set(r.studentId, r.total ? Math.round((r.present / r.total) * 1000) / 10 : null);
  return m;
}

/** Outstanding balance per student-fee line = amount − discount − paid */
export const balanceSql = sql<number>`(${schema.studentFees.amount} - ${schema.studentFees.discount} - ${schema.studentFees.paid})::float`;

export async function feeSummary(studentId: string) {
  const lines = await db
    .select({
      id: schema.studentFees.id,
      title: schema.studentFees.title,
      amount: schema.studentFees.amount,
      discount: schema.studentFees.discount,
      paid: schema.studentFees.paid,
      dueDate: schema.studentFees.dueDate,
      status: schema.studentFees.status,
      balance: balanceSql,
    })
    .from(schema.studentFees)
    .where(eq(schema.studentFees.studentId, studentId))
    .orderBy(schema.studentFees.dueDate);
  const open = lines.filter((l) => l.balance > 0.005 && l.status !== 'waived');
  return {
    lines,
    totalDue: Math.round(open.reduce((a, l) => a + l.balance, 0) * 100) / 100,
    nextDueDate: open[0]?.dueDate ?? null,
  };
}
