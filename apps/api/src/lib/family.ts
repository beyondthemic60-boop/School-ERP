import { and, eq } from 'drizzle-orm';
import { schema, type Tx } from '../db';
import { normalizePhone } from './phone';

/**
 * Find or create the guardian record and the parent's app login (OTP by mobile), then link
 * them to the student. One parent account can be linked to several children.
 */
export async function linkGuardian(
  tx: Tx,
  schoolId: string,
  studentId: string,
  g: { name: string; phone: string; email?: string | null; relation?: string | null; occupation?: string | null },
  isPrimary = true,
) {
  const phone = normalizePhone(g.phone);
  let user = await tx.query.users.findFirst({ where: and(eq(schema.users.schoolId, schoolId), eq(schema.users.phone, phone)) });
  if (!user) {
    [user] = await tx.insert(schema.users).values({ schoolId, name: g.name, phone, roles: ['parent'] }).returning();
  } else if (!(user.roles as string[]).includes('parent')) {
    await tx
      .update(schema.users)
      .set({ roles: [...(user.roles as string[]), 'parent'] })
      .where(eq(schema.users.id, user.id));
  }
  let guardian = await tx.query.guardians.findFirst({ where: and(eq(schema.guardians.schoolId, schoolId), eq(schema.guardians.phone, phone)) });
  if (!guardian) {
    [guardian] = await tx
      .insert(schema.guardians)
      .values({ schoolId, userId: user!.id, name: g.name, phone, email: g.email ?? null, relation: g.relation ?? null, occupation: g.occupation ?? null })
      .returning();
  } else if (!guardian.userId) {
    await tx.update(schema.guardians).set({ userId: user!.id }).where(eq(schema.guardians.id, guardian.id));
  }
  await tx
    .insert(schema.studentGuardians)
    .values({ studentId, guardianId: guardian!.id, isPrimary })
    .onConflictDoNothing();
  return guardian!;
}
