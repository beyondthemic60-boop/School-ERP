import { CBSE_BANDS, MarksEntrySchema, QuizAttemptSchema, fullName, gradeFor, todayISO, type GradeBand } from '@erp/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../lib/audit';
import { hasPerm, me, requirePerm } from '../lib/auth';
import { badRequest, conflict, forbidden, notFound, parse } from '../lib/errors';
import { guardianUserIds, notifyUsers } from '../lib/notify';
import { kv, signature, startPdf, table } from '../lib/pdf';
import { assertFamilyStudent, assertSectionAccess, familyStudentIds, sectionStudents } from '../lib/scope';
import { attendancePercent } from '../lib/stats';

export const exams = Router();

async function getExam(req: Request, id: string) {
  const e = await db.query.exams.findFirst({ where: and(eq(schema.exams.id, id), eq(schema.exams.schoolId, me(req).schoolId)) });
  if (!e) throw notFound('Exam not found');
  return e;
}

async function bandsFor(e: typeof schema.exams.$inferSelect): Promise<GradeBand[]> {
  if (!e.gradingScaleId) return CBSE_BANDS;
  const g = await db.query.gradingScales.findFirst({ where: eq(schema.gradingScales.id, e.gradingScaleId) });
  return g?.bands ?? CBSE_BANDS;
}

const TRANSITIONS: Record<string, { to: string; perm: 'exams:edit' | 'exams:approve' }[]> = {
  draft: [{ to: 'entry', perm: 'exams:edit' }],
  entry: [{ to: 'locked', perm: 'exams:approve' }, { to: 'draft', perm: 'exams:edit' }],
  locked: [{ to: 'published', perm: 'exams:approve' }, { to: 'entry', perm: 'exams:approve' }],
  published: [],
};

exams.post('/:id/status', requirePerm('exams:view'), async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['draft', 'entry', 'locked', 'published']) }), req.body);
  const e = await getExam(req, String(req.params.id));
  const t = TRANSITIONS[e.status]?.find((x) => x.to === status);
  if (!t) throw conflict(`An exam cannot go from ${e.status} to ${status}`);
  if (!hasPerm(req, t.perm)) throw forbidden();
  await db.update(schema.exams).set({ status, publishedAt: status === 'published' ? new Date() : e.publishedAt }).where(eq(schema.exams.id, e.id));
  await audit(req, status === 'published' ? 'publish' : status === 'locked' ? 'lock' : 'update', 'exams', e.id, { status: e.status }, { status });
  if (status === 'published') {
    const classIds = (await db.selectDistinct({ c: schema.examSubjects.classId }).from(schema.examSubjects).where(eq(schema.examSubjects.examId, e.id))).map((r) => r.c);
    const studs = classIds.length
      ? await db.select({ id: schema.students.id }).from(schema.students).innerJoin(schema.sections, eq(schema.sections.id, schema.students.sectionId)).where(and(inArray(schema.sections.classId, classIds), eq(schema.students.status, 'active')))
      : [];
    const parents = await guardianUserIds(studs.map((s) => s.id));
    await notifyUsers(e.schoolId, parents.map((p) => p.userId), { title: 'Results published', body: `${e.name} report cards are available in the app.`, data: { type: 'results', examId: e.id } });
  }
  res.json({ status });
});

exams.get('/:id/papers', requirePerm('exams:view'), async (req, res) => {
  const e = await getExam(req, String(req.params.id));
  const conds = [eq(schema.examSubjects.examId, e.id)];
  if (req.query.classId) conds.push(eq(schema.examSubjects.classId, String(req.query.classId)));
  const rows = await db
    .select({
      id: schema.examSubjects.id,
      classId: schema.examSubjects.classId,
      className: schema.classes.name,
      subject: schema.subjects.name,
      maxMarks: schema.examSubjects.maxMarks,
      passMarks: schema.examSubjects.passMarks,
      paperDate: schema.examSubjects.paperDate,
      entered: sql<number>`(select count(*) from marks m where m.exam_subject_id = ${schema.examSubjects.id})::int`,
    })
    .from(schema.examSubjects)
    .innerJoin(schema.classes, eq(schema.classes.id, schema.examSubjects.classId))
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.examSubjects.subjectId))
    .where(and(...conds))
    .orderBy(schema.classes.sortOrder, schema.subjects.name);
  res.json({ exam: e, papers: rows });
});

exams.get('/marks-sheet', requirePerm('exams:view'), async (req, res) => {
  const q = parse(z.object({ examSubjectId: z.string().uuid(), sectionId: z.string().uuid() }), req.query);
  const paper = await db.query.examSubjects.findFirst({ where: and(eq(schema.examSubjects.id, q.examSubjectId), eq(schema.examSubjects.schoolId, me(req).schoolId)) });
  if (!paper) throw notFound('Exam paper not found');
  const sec = await assertSectionAccess(req, q.sectionId);
  if (sec.classId !== paper.classId) throw badRequest('This section is not in the class of this paper');
  const exam = await getExam(req, paper.examId);
  const studs = await sectionStudents(sec.schoolId, [sec.id]);
  const m = await db.select().from(schema.marks).where(and(eq(schema.marks.examSubjectId, paper.id), inArray(schema.marks.studentId, studs.map((s) => s.id).concat(['00000000-0000-0000-0000-000000000000']))));
  const byStudent = new Map(m.map((x) => [x.studentId, x]));
  res.json({
    exam: { id: exam.id, name: exam.name, status: exam.status, marksDeadline: exam.marksDeadline },
    paper,
    editable: exam.status === 'entry' && (!exam.marksDeadline || exam.marksDeadline >= todayISO() || hasPerm(req, 'exams:approve')),
    students: studs.map((s) => {
      const r = byStudent.get(s.id);
      return { studentId: s.id, name: fullName(s), rollNo: s.rollNo, marks: r?.marks === null || r?.marks === undefined ? null : Number(r.marks), absent: r?.absent ?? false, remarks: r?.remarks ?? '' };
    }),
  });
});

exams.post('/marks', requirePerm('exams:create'), async (req, res) => {
  const b = parse(MarksEntrySchema, req.body);
  const u = me(req);
  const paper = await db.query.examSubjects.findFirst({ where: and(eq(schema.examSubjects.id, b.examSubjectId), eq(schema.examSubjects.schoolId, u.schoolId)) });
  if (!paper) throw notFound('Exam paper not found');
  const exam = await getExam(req, paper.examId);
  if (exam.status !== 'entry') throw conflict(exam.status === 'draft' ? 'Marks entry has not opened yet' : 'Marks are locked for this exam');
  if (exam.marksDeadline && exam.marksDeadline < todayISO() && !hasPerm(req, 'exams:approve')) throw conflict('The marks entry deadline has passed');
  const sec = await assertSectionAccess(req, b.sectionId);
  if (sec.classId !== paper.classId) throw badRequest('This section is not in the class of this paper');
  const ids = new Set((await sectionStudents(u.schoolId, [sec.id])).map((s) => s.id));
  for (const e of b.entries) {
    if (!ids.has(e.studentId)) throw badRequest('A student in the list is not in this section');
    if (!e.absent && e.marks !== null && e.marks > paper.maxMarks) throw badRequest(`Marks cannot exceed ${paper.maxMarks}`);
  }
  await db.transaction(async (tx) => {
    for (const e of b.entries) {
      const values = { marks: e.absent || e.marks === null ? null : e.marks.toFixed(2), absent: e.absent, remarks: e.remarks ?? null, enteredBy: u.id };
      await tx
        .insert(schema.marks)
        .values({ examSubjectId: paper.id, studentId: e.studentId, ...values })
        .onConflictDoUpdate({ target: [schema.marks.examSubjectId, schema.marks.studentId], set: values });
    }
    await audit(req, 'update', 'marks', paper.id, null, { sectionId: b.sectionId, count: b.entries.length }, tx);
  });
  res.json({ saved: b.entries.length });
});

/** Totals, percentage, grade and rank per student for the exam (optionally one section) */
async function computeResults(exam: typeof schema.exams.$inferSelect, filter: { sectionId?: string; studentIds?: string[] }) {
  const bands = await bandsFor(exam);
  const conds = [eq(schema.examSubjects.examId, exam.id), eq(schema.students.status, 'active')];
  if (filter.sectionId) conds.push(eq(schema.students.sectionId, filter.sectionId));
  const rows = await db
    .select({
      studentId: schema.students.id,
      firstName: schema.students.firstName,
      lastName: schema.students.lastName,
      rollNo: schema.students.rollNo,
      sectionId: schema.students.sectionId,
      subject: schema.subjects.name,
      maxMarks: schema.examSubjects.maxMarks,
      passMarks: schema.examSubjects.passMarks,
      marks: schema.marks.marks,
      absent: schema.marks.absent,
    })
    .from(schema.examSubjects)
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.examSubjects.subjectId))
    .innerJoin(schema.sections, eq(schema.sections.classId, schema.examSubjects.classId))
    .innerJoin(schema.students, eq(schema.students.sectionId, schema.sections.id))
    .leftJoin(schema.marks, and(eq(schema.marks.examSubjectId, schema.examSubjects.id), eq(schema.marks.studentId, schema.students.id)))
    .where(and(...conds))
    .orderBy(schema.subjects.name);
  const byStudent = new Map<string, { studentId: string; name: string; rollNo: number | null; sectionId: string; subjects: { subject: string; max: number; marks: number | null; absent: boolean; grade: string | null; passed: boolean }[] }>();
  for (const r of rows) {
    const s = byStudent.get(r.studentId) ?? { studentId: r.studentId, name: fullName(r), rollNo: r.rollNo, sectionId: r.sectionId, subjects: [] };
    const m = r.marks === null ? null : Number(r.marks);
    s.subjects.push({
      subject: r.subject,
      max: r.maxMarks,
      marks: m,
      absent: !!r.absent,
      grade: m === null ? null : gradeFor((m / r.maxMarks) * 100, bands)?.grade ?? null,
      passed: m !== null && m >= (r.passMarks ?? Math.ceil(r.maxMarks * 0.33)),
    });
    byStudent.set(r.studentId, s);
  }
  const results = [...byStudent.values()].map((s) => {
    const total = s.subjects.reduce((a, x) => a + (x.marks ?? 0), 0);
    const max = s.subjects.reduce((a, x) => a + x.max, 0);
    const percent = max ? Math.round((total / max) * 1000) / 10 : 0;
    return { ...s, total, max, percent, grade: gradeFor(percent, bands)?.grade ?? '', passed: s.subjects.every((x) => x.passed), rank: 0 };
  });
  results.sort((a, b) => b.percent - a.percent);
  results.forEach((r, i) => (r.rank = i > 0 && results[i - 1]!.percent === r.percent ? results[i - 1]!.rank : i + 1));
  return filter.studentIds ? results.filter((r) => filter.studentIds!.includes(r.studentId)) : results;
}

exams.get('/:id/results', requirePerm('exams:view'), async (req, res) => {
  const e = await getExam(req, String(req.params.id));
  const sectionId = req.query.sectionId ? String(req.query.sectionId) : undefined;
  if (sectionId) await assertSectionAccess(req, sectionId);
  res.json({ exam: e, results: await computeResults(e, { sectionId }) });
});

exams.get('/:id/analytics', requirePerm('exams:view'), async (req, res) => {
  const e = await getExam(req, String(req.params.id));
  const results = await computeResults(e, { sectionId: req.query.sectionId ? String(req.query.sectionId) : undefined });
  const subjects = new Map<string, { sum: number; n: number; top: { name: string; marks: number } | null; max: number }>();
  for (const r of results)
    for (const s of r.subjects) {
      if (s.marks === null) continue;
      const a = subjects.get(s.subject) ?? { sum: 0, n: 0, top: null, max: s.max };
      a.sum += s.marks;
      a.n++;
      if (!a.top || s.marks > a.top.marks) a.top = { name: r.name, marks: s.marks };
      subjects.set(s.subject, a);
    }
  res.json({
    students: results.length,
    classAverage: results.length ? Math.round((results.reduce((a, r) => a + r.percent, 0) / results.length) * 10) / 10 : null,
    passRate: results.length ? Math.round((results.filter((r) => r.passed).length / results.length) * 100) : null,
    toppers: results.slice(0, 5).map((r) => ({ name: r.name, percent: r.percent, rank: r.rank })),
    needSupport: results.filter((r) => r.percent < 40 || !r.passed).map((r) => ({ studentId: r.studentId, name: r.name, percent: r.percent })),
    subjects: [...subjects.entries()].map(([subject, a]) => ({ subject, average: Math.round((a.sum / a.n) * 10) / 10, max: a.max, topper: a.top })),
  });
});

exams.get('/:id/report-card/:studentId', async (req, res) => {
  const e = await getExam(req, String(req.params.id));
  const studentId = String(req.params.studentId);
  const staffView = hasPerm(req, 'exams:view');
  if (!staffView) {
    await assertFamilyStudent(req, studentId);
    if (e.status !== 'published') throw forbidden('Results are not published yet');
  }
  const s = await db.query.students.findFirst({ where: and(eq(schema.students.id, studentId), eq(schema.students.schoolId, e.schoolId)) });
  if (!s) throw notFound('Student not found');
  const [mine] = (await computeResults(e, { sectionId: s.sectionId })).filter((r) => r.studentId === s.id);
  if (!mine) throw notFound('No results for this student');
  const [school, att, sec] = await Promise.all([
    db.query.schools.findFirst({ where: eq(schema.schools.id, e.schoolId) }),
    attendancePercent([s.id]),
    db
      .select({ label: sql<string>`${schema.classes.name} || ' ' || ${schema.sections.name}` })
      .from(schema.sections)
      .innerJoin(schema.classes, eq(schema.classes.id, schema.sections.classId))
      .where(eq(schema.sections.id, s.sectionId)),
  ]);
  const doc = startPdf(res, `report-card-${s.admissionNo}.pdf`, school!, `Report Card · ${e.name}`);
  kv(doc, [
    ['Student', fullName(s)],
    ['Class', sec[0]?.label ?? ''],
    ['Roll no. / Admission no.', `${s.rollNo ?? '—'} / ${s.admissionNo}`],
    ['Attendance', att.get(s.id) === null ? '—' : `${att.get(s.id)}%`],
  ]);
  table(
    doc,
    ['Subject', 'Max', 'Marks', 'Grade'],
    mine.subjects.map((x) => [x.subject, String(x.max), x.absent ? 'AB' : x.marks === null ? '—' : String(x.marks), x.grade ?? '—']),
    [215, 80, 100, 100],
    ['left', 'right', 'right', 'right'],
  );
  kv(doc, [
    ['Total', `${mine.total} / ${mine.max}`],
    ['Percentage', `${mine.percent}%`],
    ['Overall grade', mine.grade],
    ['Rank in section', String(mine.rank)],
    ['Result', mine.passed ? 'Passed' : 'Needs improvement'],
  ]);
  signature(doc, 'Class teacher');
  doc.end();
});

/** Family view: published results for a child */
exams.get('/family/:studentId', async (req, res) => {
  const studentId = String(req.params.studentId);
  if (!(await familyStudentIds(req)).includes(studentId) && !hasPerm(req, 'exams:view')) throw forbidden();
  const s = await db.query.students.findFirst({ where: and(eq(schema.students.id, studentId), eq(schema.students.schoolId, me(req).schoolId)) });
  if (!s) throw notFound();
  const published = await db.select().from(schema.exams).where(and(eq(schema.exams.schoolId, s.schoolId), eq(schema.exams.status, 'published'))).orderBy(schema.exams.startDate);
  const out = [];
  for (const e of published) {
    const [r] = (await computeResults(e, { sectionId: s.sectionId })).filter((x) => x.studentId === s.id);
    if (r) out.push({ examId: e.id, exam: e.name, percent: r.percent, grade: r.grade, rank: r.rank, subjects: r.subjects });
  }
  res.json(out);
});

// ── Online tests ───────────────────────────────────────────
exams.get('/quizzes/for/:studentId', async (req, res) => {
  const studentId = String(req.params.studentId);
  await assertFamilyStudent(req, studentId);
  const s = await db.query.students.findFirst({ where: eq(schema.students.id, studentId) });
  const rows = await db
    .select({
      id: schema.quizzes.id,
      title: schema.quizzes.title,
      subject: schema.subjects.name,
      dueDate: schema.quizzes.dueDate,
      questions: schema.quizzes.questions,
      score: sql<number | null>`(select score from quiz_attempts a where a.quiz_id = ${schema.quizzes.id} and a.student_id = ${studentId})`,
      total: sql<number | null>`(select total from quiz_attempts a where a.quiz_id = ${schema.quizzes.id} and a.student_id = ${studentId})`,
    })
    .from(schema.quizzes)
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.quizzes.subjectId))
    .where(eq(schema.quizzes.sectionId, s!.sectionId));
  // never send answers to the client
  res.json(rows.map((q) => ({ ...q, questions: q.questions.map(({ q: text, options }) => ({ q: text, options })) })));
});

exams.post('/quizzes/:id/attempt', async (req, res) => {
  const b = parse(QuizAttemptSchema, req.body);
  await assertFamilyStudent(req, b.studentId);
  const quiz = await db.query.quizzes.findFirst({ where: and(eq(schema.quizzes.id, String(req.params.id)), eq(schema.quizzes.schoolId, me(req).schoolId)) });
  if (!quiz) throw notFound();
  const s = await db.query.students.findFirst({ where: eq(schema.students.id, b.studentId) });
  if (s?.sectionId !== quiz.sectionId) throw forbidden('This test is for another class');
  if (quiz.dueDate && quiz.dueDate < todayISO()) throw conflict('This test has closed');
  if (b.answers.length !== quiz.questions.length) throw badRequest('Answer every question');
  const score = quiz.questions.reduce((a, q, i) => a + (q.answer === b.answers[i] ? 1 : 0), 0);
  const [row] = await db
    .insert(schema.quizAttempts)
    .values({ quizId: quiz.id, studentId: b.studentId, answers: b.answers, score, total: quiz.questions.length })
    .onConflictDoNothing()
    .returning();
  if (!row) throw conflict('This test has already been attempted');
  res.status(201).json({ score, total: quiz.questions.length });
});

exams.get('/quizzes/:id/results', requirePerm('exams:view'), async (req, res) => {
  const quiz = await db.query.quizzes.findFirst({ where: and(eq(schema.quizzes.id, String(req.params.id)), eq(schema.quizzes.schoolId, me(req).schoolId)) });
  if (!quiz) throw notFound();
  await assertSectionAccess(req, quiz.sectionId);
  const studs = await sectionStudents(quiz.schoolId, [quiz.sectionId]);
  const attempts = await db.select().from(schema.quizAttempts).where(eq(schema.quizAttempts.quizId, quiz.id));
  const by = new Map(attempts.map((a) => [a.studentId, a]));
  res.json(studs.map((s) => ({ studentId: s.id, name: fullName(s), score: by.get(s.id)?.score ?? null, total: quiz.questions.length })));
});
