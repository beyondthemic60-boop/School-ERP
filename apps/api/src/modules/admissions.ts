import { AdmitSchema, ENQUIRY_STAGES, MoveEnquirySchema, PublicEnquirySchema, todayISO } from '@erp/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { Router } from 'express';
import { db, schema } from '../db';
import { audit } from '../lib/audit';
import { me, requirePerm } from '../lib/auth';
import { badRequest, conflict, notFound, parse } from '../lib/errors';
import { linkGuardian } from '../lib/family';
import { generateForStructure } from '../lib/fees';
import { notifyUsers } from '../lib/notify';
import { normalizePhone } from '../lib/phone';

/** Unauthenticated routes used by the school's public website enquiry form */
export const publicAdmissions = Router();

publicAdmissions.get('/:schoolCode', async (req, res) => {
  const school = await db.query.schools.findFirst({ where: eq(schema.schools.code, String(req.params.schoolCode)) });
  if (!school) throw notFound('School not found');
  const classes = await db
    .select({ id: schema.classes.id, name: schema.classes.name })
    .from(schema.classes)
    .where(eq(schema.classes.schoolId, school.id))
    .orderBy(asc(schema.classes.sortOrder));
  res.json({ school: { name: school.name, address: school.address, phone: school.phone, logoUrl: school.logoUrl }, classes });
});

publicAdmissions.post('/', async (req, res) => {
  const b = parse(PublicEnquirySchema, req.body);
  const school = await db.query.schools.findFirst({ where: eq(schema.schools.code, b.schoolCode) });
  if (!school) throw notFound('School not found');
  const cls = await db.query.classes.findFirst({ where: and(eq(schema.classes.id, b.classId), eq(schema.classes.schoolId, school.id)) });
  if (!cls) throw badRequest('Choose a valid grade');
  const [row] = await db
    .insert(schema.enquiries)
    .values({
      schoolId: school.id,
      childName: b.childName,
      dob: b.dob ?? null,
      classId: b.classId,
      parentName: b.parentName,
      phone: normalizePhone(b.phone),
      email: b.email ?? null,
      notes: b.notes ?? null,
      source: 'website',
      stage: 'new',
    })
    .returning({ id: schema.enquiries.id });
  res.status(201).json({ id: row!.id, message: 'Thank you! The admissions office will contact you shortly.' });
});

export const admissions = Router();

/** Kanban board: stage → cards, plus headline counts and seats left per class */
admissions.get('/pipeline', requirePerm('admissions:view'), async (req, res) => {
  const sid = me(req).schoolId;
  const classId = req.query.classId ? String(req.query.classId) : null;
  const conds = [eq(schema.enquiries.schoolId, sid)];
  if (classId) conds.push(eq(schema.enquiries.classId, classId));
  const rows = await db
    .select({
      id: schema.enquiries.id,
      childName: schema.enquiries.childName,
      parentName: schema.enquiries.parentName,
      phone: schema.enquiries.phone,
      email: schema.enquiries.email,
      classId: schema.enquiries.classId,
      className: schema.classes.name,
      source: schema.enquiries.source,
      stage: schema.enquiries.stage,
      followUpOn: schema.enquiries.followUpOn,
      testScore: schema.enquiries.testScore,
      notes: schema.enquiries.notes,
      createdAt: schema.enquiries.createdAt,
      documents: sql<number>`(select count(*) from documents d where d.owner_type = 'enquiry' and d.owner_id = ${schema.enquiries.id})::int`,
    })
    .from(schema.enquiries)
    .innerJoin(schema.classes, eq(schema.classes.id, schema.enquiries.classId))
    .where(and(...conds))
    .orderBy(sql`${schema.enquiries.followUpOn} nulls last`, sql`${schema.enquiries.createdAt} desc`);
  const seats = await db
    .select({
      classId: schema.classes.id,
      className: schema.classes.name,
      capacity: sql<number>`coalesce((select sum(capacity) from sections s where s.class_id = classes.id),0)::int`,
      enrolled: sql<number>`(select count(*) from students st join sections s on s.id = st.section_id where s.class_id = classes.id and st.status = 'active')::int`,
    })
    .from(schema.classes)
    .where(eq(schema.classes.schoolId, sid))
    .orderBy(asc(schema.classes.sortOrder));
  const columns = Object.fromEntries(ENQUIRY_STAGES.map((s) => [s, rows.filter((r) => r.stage === s)]));
  res.json({
    columns,
    counts: {
      enquiries: rows.length,
      applications: rows.filter((r) => ['visit_test', 'offer', 'admitted'].includes(r.stage)).length,
      admitted: rows.filter((r) => r.stage === 'admitted').length,
      seatsLeft: seats.reduce((a, s) => a + Math.max(0, s.capacity - s.enrolled), 0),
    },
    seats: seats.map((s) => ({ ...s, left: Math.max(0, s.capacity - s.enrolled) })),
  });
});

admissions.patch('/:id/stage', requirePerm('admissions:edit'), async (req, res) => {
  const b = parse(MoveEnquirySchema, req.body);
  if (b.stage === 'admitted') throw badRequest('Use "Admit" to enrol the student');
  const e = await db.query.enquiries.findFirst({ where: and(eq(schema.enquiries.id, String(req.params.id)), eq(schema.enquiries.schoolId, me(req).schoolId)) });
  if (!e) throw notFound('Enquiry not found');
  if (e.stage === 'admitted') throw conflict('This child is already admitted');
  const [row] = await db
    .update(schema.enquiries)
    .set({ stage: b.stage, followUpOn: b.followUpOn === undefined ? e.followUpOn : b.followUpOn })
    .where(eq(schema.enquiries.id, e.id))
    .returning();
  await audit(req, 'update', 'enquiries', e.id, { stage: e.stage }, { stage: b.stage });
  res.json(row);
});

/**
 * Admit: creates the student record, the parent login (OTP by mobile), applies this year's fee
 * structure for the class, copies documents, and sends the parent the app invite.
 */
admissions.post('/:id/admit', requirePerm('admissions:edit'), async (req, res) => {
  const b = parse(AdmitSchema, req.body);
  const sid = me(req).schoolId;
  const e = await db.query.enquiries.findFirst({ where: and(eq(schema.enquiries.id, String(req.params.id)), eq(schema.enquiries.schoolId, sid)) });
  if (!e) throw notFound('Enquiry not found');
  if (e.stage === 'admitted') throw conflict('Already admitted');
  const section = await db.query.sections.findFirst({ where: and(eq(schema.sections.id, b.sectionId), eq(schema.sections.schoolId, sid)) });
  if (!section) throw badRequest('Choose a section');
  if (section.classId !== e.classId) throw badRequest('The section must belong to the grade applied for');
  if (section.capacity) {
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.students)
      .where(and(eq(schema.students.sectionId, section.id), eq(schema.students.status, 'active')));
    if (n >= section.capacity) throw conflict('This section is full');
  }
  const [first, ...rest] = e.childName.trim().split(/\s+/);
  const result = await db.transaction(async (tx) => {
    const [{ next }] = (await tx
      .select({ next: sql<number>`coalesce(max(${schema.students.rollNo}),0)::int + 1` })
      .from(schema.students)
      .where(eq(schema.students.sectionId, section.id))) as [{ next: number }];
    const [student] = await tx
      .insert(schema.students)
      .values({
        schoolId: sid,
        admissionNo: b.admissionNo,
        firstName: first!,
        lastName: rest.join(' ') || null,
        dob: e.dob,
        gender: b.gender ?? null,
        sectionId: section.id,
        rollNo: next,
        admittedOn: todayISO(),
      })
      .returning();
    const guardian = await linkGuardian(tx, sid, student!.id, { name: e.parentName, phone: e.phone, email: e.email, relation: b.relation }, true);
    await tx
      .update(schema.documents)
      .set({ ownerType: 'student', ownerId: student!.id })
      .where(and(eq(schema.documents.ownerType, 'enquiry'), eq(schema.documents.ownerId, e.id)));
    await tx.update(schema.enquiries).set({ stage: 'admitted', studentId: student!.id }).where(eq(schema.enquiries.id, e.id));
    // fee lines from the current year's structure for this class, if one exists
    const year = await tx.query.academicYears.findFirst({ where: and(eq(schema.academicYears.schoolId, sid), eq(schema.academicYears.isCurrent, true)) });
    let feeLines = 0;
    if (year) {
      const st = await tx.query.feeStructures.findFirst({
        where: and(eq(schema.feeStructures.schoolId, sid), eq(schema.feeStructures.classId, e.classId), eq(schema.feeStructures.academicYearId, year.id)),
      });
      if (st) feeLines = await generateForStructure(tx, sid, st.id, student!.id).catch(() => 0);
    }
    await audit(req, 'admit', 'enquiries', e.id, { stage: e.stage }, { studentId: student!.id }, tx);
    return { student: student!, guardian, feeLines };
  });
  if (result.guardian.userId) {
    await notifyUsers(sid, [result.guardian.userId], {
      title: 'Admission confirmed',
      body: `${result.student.firstName} is admitted. Download the SchoolOS app and sign in with this mobile number.`,
      data: { type: 'admission', studentId: result.student.id },
      sms: true,
    });
  }
  res.status(201).json({ studentId: result.student.id, feeLines: result.feeLines });
});
