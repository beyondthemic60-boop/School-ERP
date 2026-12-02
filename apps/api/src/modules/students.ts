import { formatDate, fullName } from '@erp/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../lib/audit';
import { me, requirePerm } from '../lib/auth';
import { parseCsv } from '../lib/csv';
import { badRequest, notFound, parse } from '../lib/errors';
import { linkGuardian } from '../lib/family';
import { kv, signature, startPdf } from '../lib/pdf';
import { attendancePercent, feeSummary } from '../lib/stats';

export const students = Router();

/** Enriched list for the Students screen: section label, primary guardian, attendance %, fee status */
students.get('/', requirePerm('students:view'), async (req, res) => {
  const sid = me(req).schoolId;
  const q = String(req.query.q ?? '').trim();
  const sectionId = req.query.sectionId ? String(req.query.sectionId) : null;
  const classId = req.query.classId ? String(req.query.classId) : null;
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Number(req.query.pageSize) || 25);
  const conds = [eq(schema.students.schoolId, sid), eq(schema.students.status, String(req.query.status ?? 'active'))];
  if (sectionId) conds.push(eq(schema.students.sectionId, sectionId));
  if (classId) conds.push(eq(schema.sections.classId, classId));
  if (q)
    conds.push(
      sql`(${schema.students.firstName} || ' ' || coalesce(${schema.students.lastName},'') || ' ' || ${schema.students.admissionNo}) ilike ${'%' + q + '%'}`,
    );
  const base = db
    .select({
      id: schema.students.id,
      admissionNo: schema.students.admissionNo,
      firstName: schema.students.firstName,
      lastName: schema.students.lastName,
      rollNo: schema.students.rollNo,
      sectionId: schema.students.sectionId,
      section: sql<string>`${schema.classes.name} || ' ' || ${schema.sections.name}`,
      guardian: sql<string | null>`(select g.name from guardians g join student_guardians sg on sg.guardian_id = g.id where sg.student_id = ${schema.students.id} order by sg.is_primary desc limit 1)`,
      balance: sql<number>`coalesce((select sum(sf.amount - sf.discount - sf.paid) from student_fees sf where sf.student_id = ${schema.students.id} and sf.status in ('due','partial')),0)::float`,
      overdue: sql<boolean>`exists(select 1 from student_fees sf where sf.student_id = ${schema.students.id} and sf.status in ('due','partial') and sf.due_date < current_date - 30)`,
    })
    .from(schema.students)
    .innerJoin(schema.sections, eq(schema.sections.id, schema.students.sectionId))
    .innerJoin(schema.classes, eq(schema.classes.id, schema.sections.classId))
    .where(and(...conds));
  const [rows, [{ total }]] = await Promise.all([
    base.orderBy(schema.classes.sortOrder, schema.sections.name, schema.students.rollNo, schema.students.firstName).limit(pageSize).offset((page - 1) * pageSize),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.students)
      .innerJoin(schema.sections, eq(schema.sections.id, schema.students.sectionId))
      .where(and(...conds)),
  ]);
  const att = await attendancePercent(rows.map((r) => r.id));
  res.json({
    items: rows.map((r) => ({
      ...r,
      name: fullName(r),
      attendance: att.get(r.id) ?? null,
      feeStatus: r.balance <= 0.005 ? 'paid' : r.overdue ? 'overdue' : 'due',
    })),
    total,
    page,
    pageSize,
  });
});

students.get('/:id/profile', requirePerm('students:view'), async (req, res) => {
  const sid = me(req).schoolId;
  const id = String(req.params.id);
  const s = await db.query.students.findFirst({ where: and(eq(schema.students.id, id), eq(schema.students.schoolId, sid)) });
  if (!s) throw notFound('Student not found');
  const [section, guardians, att, fees, docs, results] = await Promise.all([
    db
      .select({ label: sql<string>`${schema.classes.name} || ' ' || ${schema.sections.name}` })
      .from(schema.sections)
      .innerJoin(schema.classes, eq(schema.classes.id, schema.sections.classId))
      .where(eq(schema.sections.id, s.sectionId)),
    db
      .select({ id: schema.guardians.id, name: schema.guardians.name, relation: schema.guardians.relation, phone: schema.guardians.phone, email: schema.guardians.email, isPrimary: schema.studentGuardians.isPrimary, hasApp: sql<boolean>`${schema.guardians.userId} is not null` })
      .from(schema.studentGuardians)
      .innerJoin(schema.guardians, eq(schema.guardians.id, schema.studentGuardians.guardianId))
      .where(eq(schema.studentGuardians.studentId, id)),
    attendancePercent([id]),
    feeSummary(id),
    db.select().from(schema.documents).where(and(eq(schema.documents.ownerType, 'student'), eq(schema.documents.ownerId, id))),
    db
      .select({
        exam: schema.exams.name,
        examId: schema.exams.id,
        pct: sql<number>`round(100.0 * sum(coalesce(${schema.marks.marks},0)) / nullif(sum(${schema.examSubjects.maxMarks}),0), 1)::float`,
      })
      .from(schema.marks)
      .innerJoin(schema.examSubjects, eq(schema.examSubjects.id, schema.marks.examSubjectId))
      .innerJoin(schema.exams, eq(schema.exams.id, schema.examSubjects.examId))
      .where(eq(schema.marks.studentId, id))
      .groupBy(schema.exams.id, schema.exams.name),
  ]);
  res.json({ student: s, section: section[0]?.label ?? '', guardians, attendance: att.get(id), fees, documents: docs, results });
});

const GuardianSchema = z.object({
  name: z.string().min(2),
  phone: z.string().regex(/^\+?\d{10,13}$/),
  email: z.string().email().optional().nullable(),
  relation: z.enum(['father', 'mother', 'guardian']).default('guardian'),
  occupation: z.string().optional().nullable(),
  isPrimary: z.boolean().default(false),
});

students.post('/:id/guardians', requirePerm('students:edit'), async (req, res) => {
  const g = parse(GuardianSchema, req.body);
  const sid = me(req).schoolId;
  const s = await db.query.students.findFirst({ where: and(eq(schema.students.id, String(req.params.id)), eq(schema.students.schoolId, sid)) });
  if (!s) throw notFound('Student not found');
  const guardian = await db.transaction((tx) => linkGuardian(tx, sid, s.id, g, g.isPrimary));
  await audit(req, 'create', 'student_guardians', s.id, null, { guardianId: guardian.id });
  res.status(201).json(guardian);
});

students.delete('/:id/guardians/:guardianId', requirePerm('students:edit'), async (req, res) => {
  const s = await db.query.students.findFirst({ where: and(eq(schema.students.id, String(req.params.id)), eq(schema.students.schoolId, me(req).schoolId)) });
  if (!s) throw notFound('Student not found');
  await db
    .delete(schema.studentGuardians)
    .where(and(eq(schema.studentGuardians.studentId, s.id), eq(schema.studentGuardians.guardianId, String(req.params.guardianId))));
  await audit(req, 'delete', 'student_guardians', s.id, { guardianId: req.params.guardianId }, null);
  res.status(204).end();
});

/** Certificates from templates: bonafide, character, transfer, id_card */
students.get('/:id/certificate/:kind', requirePerm('students:view'), async (req, res) => {
  const kind = z.enum(['bonafide', 'character', 'transfer', 'id_card']).parse(req.params.kind);
  const sid = me(req).schoolId;
  const s = await db.query.students.findFirst({ where: and(eq(schema.students.id, String(req.params.id)), eq(schema.students.schoolId, sid)) });
  if (!s) throw notFound('Student not found');
  const school = (await db.query.schools.findFirst({ where: eq(schema.schools.id, sid) }))!;
  const [sec] = await db
    .select({ label: sql<string>`${schema.classes.name} || ' ' || ${schema.sections.name}` })
    .from(schema.sections)
    .innerJoin(schema.classes, eq(schema.classes.id, schema.sections.classId))
    .where(eq(schema.sections.id, s.sectionId));
  const [g] = await db
    .select({ name: schema.guardians.name, relation: schema.guardians.relation, phone: schema.guardians.phone })
    .from(schema.studentGuardians)
    .innerJoin(schema.guardians, eq(schema.guardians.id, schema.studentGuardians.guardianId))
    .where(eq(schema.studentGuardians.studentId, s.id))
    .orderBy(desc(schema.studentGuardians.isPrimary))
    .limit(1);
  const name = fullName(s);
  const titles = { bonafide: 'Bonafide Certificate', character: 'Character Certificate', transfer: 'Transfer Certificate', id_card: 'Student Identity Card' };
  const doc = startPdf(res, `${kind}-${s.admissionNo}.pdf`, school, titles[kind]);
  const today = formatDate(new Date());
  if (kind === 'id_card') {
    kv(doc, [
      ['Name', name],
      ['Class', sec?.label ?? ''],
      ['Admission no.', s.admissionNo],
      ['Date of birth', formatDate(s.dob)],
      ['Blood group', s.bloodGroup ?? '—'],
      ['Guardian', g ? `${g.name} (${g.phone})` : '—'],
      ['Address', s.address ?? '—'],
    ]);
  } else {
    const parent = g ? `ward of ${g.name}` : '';
    const body = {
      bonafide: `This is to certify that ${name}, ${parent}, admission no. ${s.admissionNo}, is a bonafide student of this school, studying in ${sec?.label ?? ''} during the current academic year. Date of birth as per school records: ${formatDate(s.dob)}.`,
      character: `This is to certify that ${name}, ${parent}, admission no. ${s.admissionNo}, has been a student of this school. To the best of our knowledge the student bears a good moral character.`,
      transfer: `This is to certify that ${name}, ${parent}, admission no. ${s.admissionNo}, was a student of this school in ${sec?.label ?? ''}. Date of admission: ${formatDate(s.admittedOn)}. Date of birth: ${formatDate(s.dob)}. All dues to the school have been cleared and the student is eligible for admission to the next class.`,
    }[kind];
    doc.fontSize(12).text(body, { align: 'justify', lineGap: 4 });
    doc.moveDown(1).text(`Date: ${today}`);
  }
  signature(doc, 'Principal');
  doc.end();
  await audit(req, 'issue_certificate', 'students', s.id, null, { kind });
});

/**
 * Bulk import from CSV/Excel export. Columns:
 * admission_no, first_name, last_name, dob, gender, class, section, roll_no,
 * guardian_name, guardian_relation, guardian_phone, guardian_email
 * Send { csv, dryRun: true } first to get a validation report.
 */
students.post('/import', requirePerm('students:create'), async (req, res) => {
  const { csv, dryRun } = parse(z.object({ csv: z.string().min(10), dryRun: z.boolean().default(true) }), req.body);
  const sid = me(req).schoolId;
  const rows = parseCsv(csv);
  if (!rows.length) throw badRequest('No rows found');
  if (rows.length > 5000) throw badRequest('Import at most 5,000 rows at a time');
  const secs = await db
    .select({ id: schema.sections.id, cls: schema.classes.name, sec: schema.sections.name })
    .from(schema.sections)
    .innerJoin(schema.classes, eq(schema.classes.id, schema.sections.classId))
    .where(eq(schema.sections.schoolId, sid));
  const secKey = (c: string, s: string) => `${c.trim().toLowerCase()}|${s.trim().toLowerCase()}`;
  const secMap = new Map(secs.map((s) => [secKey(s.cls, s.sec), s.id]));
  const existing = new Set(
    (
      await db
        .select({ a: schema.students.admissionNo })
        .from(schema.students)
        .where(and(eq(schema.students.schoolId, sid), inArray(schema.students.admissionNo, rows.map((r) => r.admission_no ?? ''))))
    ).map((r) => r.a),
  );
  const seen = new Set<string>();
  const errors: { row: number; errors: string[] }[] = [];
  const valid: { r: Record<string, string>; sectionId: string }[] = [];
  rows.forEach((r, i) => {
    const e: string[] = [];
    if (!r.admission_no) e.push('admission_no is required');
    else if (existing.has(r.admission_no) || seen.has(r.admission_no)) e.push(`admission_no ${r.admission_no} already exists`);
    if (!r.first_name) e.push('first_name is required');
    const sectionId = secMap.get(secKey(r.class ?? '', r.section ?? ''));
    if (!sectionId) e.push(`class/section "${r.class} ${r.section}" not found`);
    if (r.dob && !/^\d{4}-\d{2}-\d{2}$/.test(r.dob)) e.push('dob must be YYYY-MM-DD');
    if (r.gender && !['male', 'female', 'other'].includes(r.gender.toLowerCase())) e.push('gender must be male, female or other');
    if (r.guardian_phone && !/^\+?\d{10,13}$/.test(r.guardian_phone.replace(/[\s-]/g, ''))) e.push('guardian_phone is not a valid mobile');
    if (r.roll_no && !/^\d+$/.test(r.roll_no)) e.push('roll_no must be a number');
    if (r.admission_no) seen.add(r.admission_no);
    if (e.length) errors.push({ row: i + 2, errors: e });
    else valid.push({ r, sectionId: sectionId! });
  });
  if (dryRun || errors.length) {
    res.json({ dryRun: true, total: rows.length, valid: valid.length, errors });
    return;
  }
  await db.transaction(async (tx) => {
    for (const { r, sectionId } of valid) {
      const [s] = await tx
        .insert(schema.students)
        .values({
          schoolId: sid,
          admissionNo: r.admission_no!,
          firstName: r.first_name!,
          lastName: r.last_name || null,
          dob: r.dob || null,
          gender: r.gender?.toLowerCase() || null,
          sectionId,
          rollNo: r.roll_no ? Number(r.roll_no) : null,
          admittedOn: new Date().toISOString().slice(0, 10),
        })
        .returning({ id: schema.students.id });
      if (r.guardian_name && r.guardian_phone) {
        await linkGuardian(tx, sid, s!.id, {
          name: r.guardian_name,
          phone: r.guardian_phone.replace(/[\s-]/g, ''),
          email: r.guardian_email || null,
          relation: ['father', 'mother', 'guardian'].includes(r.guardian_relation?.toLowerCase() ?? '') ? r.guardian_relation!.toLowerCase() : 'guardian',
        });
      }
    }
    await audit(req, 'import', 'students', null, null, { count: valid.length }, tx);
  });
  res.json({ dryRun: false, imported: valid.length, errors: [] });
});
