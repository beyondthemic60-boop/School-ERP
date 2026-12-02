import { ReviewHomeworkSchema, SubmitHomeworkSchema, fullName } from '@erp/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../lib/audit';
import { me, requirePerm } from '../lib/auth';
import { forbidden, notFound, parse } from '../lib/errors';
import { guardianUserIds, notifyUsers } from '../lib/notify';
import { assertFamilyStudent, assertSectionAccess, sectionStudents, teacherSectionIds } from '../lib/scope';

export const academics = Router();

const HomeworkInput = z.object({
  sectionId: z.string().uuid(),
  subjectId: z.string().uuid(),
  title: z.string().min(2).max(200),
  description: z.string().max(5000).optional().nullable(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  attachmentUrl: z.string().url().optional().nullable(),
  notify: z.boolean().default(true),
});

academics.post('/homework', requirePerm('academics:create'), async (req, res) => {
  const b = parse(HomeworkInput, req.body);
  const u = me(req);
  await assertSectionAccess(req, b.sectionId);
  const { notify, ...values } = b;
  const [hw] = await db.insert(schema.homework).values({ ...values, schoolId: u.schoolId, teacherId: u.staffId }).returning();
  await audit(req, 'create', 'homework', hw!.id, null, values);
  if (notify) {
    const studs = await sectionStudents(u.schoolId, [b.sectionId]);
    const parents = await guardianUserIds(studs.map((s) => s.id));
    const subject = await db.query.subjects.findFirst({ where: eq(schema.subjects.id, b.subjectId) });
    await notifyUsers(u.schoolId, [...parents.map((p) => p.userId), ...studs.map((s) => s.userId).filter((x): x is string => !!x)], {
      title: `New homework · ${subject?.name ?? ''}`,
      body: `${b.title} — due ${b.dueDate}`,
      data: { type: 'homework', id: hw!.id },
    });
  }
  res.status(201).json(hw);
});

academics.get('/homework', requirePerm('academics:view'), async (req, res) => {
  const u = me(req);
  const allowed = await teacherSectionIds(req);
  const conds = [eq(schema.homework.schoolId, u.schoolId)];
  if (req.query.sectionId) conds.push(eq(schema.homework.sectionId, String(req.query.sectionId)));
  if (allowed) conds.push(inArray(schema.homework.sectionId, allowed.length ? allowed : ['00000000-0000-0000-0000-000000000000']));
  const rows = await db
    .select({
      id: schema.homework.id,
      title: schema.homework.title,
      description: schema.homework.description,
      dueDate: schema.homework.dueDate,
      sectionId: schema.homework.sectionId,
      section: sql<string>`(select c.name || ' ' || s.name from sections s join classes c on c.id = s.class_id where s.id = ${schema.homework.sectionId})`,
      subject: schema.subjects.name,
      students: sql<number>`(select count(*) from students st where st.section_id = ${schema.homework.sectionId} and st.status = 'active')::int`,
      submitted: sql<number>`(select count(*) from homework_submissions hs where hs.homework_id = ${schema.homework.id})::int`,
      toReview: sql<number>`(select count(*) from homework_submissions hs where hs.homework_id = ${schema.homework.id} and hs.status = 'submitted')::int`,
    })
    .from(schema.homework)
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.homework.subjectId))
    .where(and(...conds))
    .orderBy(desc(schema.homework.dueDate))
    .limit(100);
  res.json(rows);
});

academics.get('/homework/:id/submissions', requirePerm('academics:view'), async (req, res) => {
  const hw = await db.query.homework.findFirst({ where: and(eq(schema.homework.id, String(req.params.id)), eq(schema.homework.schoolId, me(req).schoolId)) });
  if (!hw) throw notFound();
  await assertSectionAccess(req, hw.sectionId);
  const studs = await sectionStudents(hw.schoolId, [hw.sectionId]);
  const subs = await db.select().from(schema.homeworkSubmissions).where(eq(schema.homeworkSubmissions.homeworkId, hw.id));
  const byStudent = new Map(subs.map((s) => [s.studentId, s]));
  res.json({
    homework: hw,
    students: studs.map((s) => ({ studentId: s.id, name: fullName(s), rollNo: s.rollNo, submission: byStudent.get(s.id) ?? null })),
  });
});

/** Parent or student submits (photo/file link and/or text) */
academics.post('/homework/:id/submit', async (req, res) => {
  const b = parse(SubmitHomeworkSchema, req.body);
  await assertFamilyStudent(req, b.studentId);
  const hw = await db.query.homework.findFirst({ where: and(eq(schema.homework.id, String(req.params.id)), eq(schema.homework.schoolId, me(req).schoolId)) });
  if (!hw) throw notFound();
  const st = await db.query.students.findFirst({ where: eq(schema.students.id, b.studentId) });
  if (st?.sectionId !== hw.sectionId) throw forbidden('This homework is for another class');
  const [row] = await db
    .insert(schema.homeworkSubmissions)
    .values({ homeworkId: hw.id, studentId: b.studentId, text: b.text ?? null, fileUrl: b.fileUrl ?? null })
    .onConflictDoUpdate({
      target: [schema.homeworkSubmissions.homeworkId, schema.homeworkSubmissions.studentId],
      set: { text: b.text ?? null, fileUrl: b.fileUrl ?? null, status: 'submitted', submittedAt: new Date() },
    })
    .returning();
  res.status(201).json(row);
});

academics.patch('/submissions/:id', requirePerm('academics:edit'), async (req, res) => {
  const b = parse(ReviewHomeworkSchema, req.body);
  const sub = await db.query.homeworkSubmissions.findFirst({ where: eq(schema.homeworkSubmissions.id, String(req.params.id)) });
  if (!sub) throw notFound();
  const hw = await db.query.homework.findFirst({ where: and(eq(schema.homework.id, sub.homeworkId), eq(schema.homework.schoolId, me(req).schoolId)) });
  if (!hw) throw notFound();
  await assertSectionAccess(req, hw.sectionId);
  const [row] = await db.update(schema.homeworkSubmissions).set({ status: b.status, remarks: b.remarks ?? null }).where(eq(schema.homeworkSubmissions.id, sub.id)).returning();
  if (b.status === 'redo') {
    const parents = await guardianUserIds([sub.studentId]);
    await notifyUsers(hw.schoolId, parents.map((p) => p.userId), { title: 'Homework needs redoing', body: `${hw.title}${b.remarks ? ` — ${b.remarks}` : ''}`, data: { type: 'homework', id: hw.id } });
  }
  res.json(row);
});

/** Syllabus progress: lesson plans done / total per section + subject */
academics.get('/syllabus', requirePerm('academics:view'), async (req, res) => {
  const u = me(req);
  const allowed = await teacherSectionIds(req);
  const conds = [eq(schema.lessonPlans.schoolId, u.schoolId)];
  if (allowed) conds.push(inArray(schema.lessonPlans.sectionId, allowed.length ? allowed : ['00000000-0000-0000-0000-000000000000']));
  const rows = await db
    .select({
      sectionId: schema.lessonPlans.sectionId,
      section: sql<string>`(select c.name || ' ' || s.name from sections s join classes c on c.id = s.class_id where s.id = ${schema.lessonPlans.sectionId})`,
      subject: schema.subjects.name,
      total: sql<number>`count(*)::int`,
      done: sql<number>`sum(case when ${schema.lessonPlans.status} = 'done' then 1 else 0 end)::int`,
    })
    .from(schema.lessonPlans)
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.lessonPlans.subjectId))
    .where(and(...conds))
    .groupBy(schema.lessonPlans.sectionId, schema.subjects.name);
  res.json(rows.map((r) => ({ ...r, percent: r.total ? Math.round((r.done / r.total) * 100) : 0 })));
});
