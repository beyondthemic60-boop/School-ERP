/**
 * Data scoping beyond school-level tenancy:
 *  - teachers act only on sections they teach or are class teacher of,
 *  - parents and students see only their own children / themselves.
 */
import { and, eq, inArray, or } from 'drizzle-orm';
import type { Request } from 'express';
import { db, schema } from '../db';
import { me } from './auth';
import { forbidden } from './errors';

const ADMIN_ROLES = ['super_admin', 'principal', 'office_admin'];

/** null = unrestricted; otherwise the section ids this user may act on */
export async function teacherSectionIds(req: Request): Promise<string[] | null> {
  const u = me(req);
  if (u.roles.some((r) => ADMIN_ROLES.includes(r))) return null;
  if (!u.staffId) return [];
  const [ct, tt] = await Promise.all([
    db.select({ id: schema.sections.id }).from(schema.sections).where(eq(schema.sections.classTeacherId, u.staffId)),
    db
      .selectDistinct({ id: schema.timetableSlots.sectionId })
      .from(schema.timetableSlots)
      .where(eq(schema.timetableSlots.teacherId, u.staffId)),
  ]);
  return [...new Set([...ct, ...tt].map((r) => r.id))];
}

export async function assertSectionAccess(req: Request, sectionId: string) {
  const sec = await db.query.sections.findFirst({
    where: and(eq(schema.sections.id, sectionId), eq(schema.sections.schoolId, me(req).schoolId)),
  });
  if (!sec) throw forbidden('Unknown section');
  const allowed = await teacherSectionIds(req);
  if (allowed && !allowed.includes(sectionId)) throw forbidden('You are not assigned to this class');
  return sec;
}

/** Students the signed-in parent/student may see. */
export async function familyStudentIds(req: Request): Promise<string[]> {
  const u = me(req);
  const ids: string[] = [];
  if (u.studentId) ids.push(u.studentId);
  if (u.guardianId) {
    const rows = await db
      .select({ id: schema.studentGuardians.studentId })
      .from(schema.studentGuardians)
      .where(eq(schema.studentGuardians.guardianId, u.guardianId));
    ids.push(...rows.map((r) => r.id));
  }
  return [...new Set(ids)];
}

export async function assertFamilyStudent(req: Request, studentId: string) {
  const ids = await familyStudentIds(req);
  if (!ids.includes(studentId)) throw forbidden('This student is not linked to your account');
}

/** Students in the given sections that belong to this school. */
export async function sectionStudents(schoolId: string, sectionIds: string[]) {
  if (!sectionIds.length) return [];
  return db
    .select()
    .from(schema.students)
    .where(
      and(
        eq(schema.students.schoolId, schoolId),
        inArray(schema.students.sectionId, sectionIds),
        eq(schema.students.status, 'active'),
      ),
    )
    .orderBy(schema.students.rollNo, schema.students.firstName);
}


