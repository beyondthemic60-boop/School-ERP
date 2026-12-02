import { MessageSchema, NoticeSchema, isFamilyRole, type NoticeInput, type Role } from '@erp/shared';
import { and, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { Router, type Request } from 'express';
import { db, schema } from '../db';
import { audit } from '../lib/audit';
import { hasPerm, me, requirePerm } from '../lib/auth';
import { badRequest, forbidden, notFound, parse } from '../lib/errors';
import { guardianUserIds, notifyUsers } from '../lib/notify';
import { familyStudentIds, teacherSectionIds } from '../lib/scope';

export const communication = Router();

type Audience = NoticeInput['audience'];

/** Resolve a notice audience to user ids */
async function audienceUserIds(schoolId: string, a: Audience): Promise<string[]> {
  const users = await db
    .select({ id: schema.users.id, roles: schema.users.roles })
    .from(schema.users)
    .where(and(eq(schema.users.schoolId, schoolId), eq(schema.users.isActive, true)));
  if (a.type === 'all') return users.map((u) => u.id);
  if (a.type === 'staff') return users.filter((u) => !(u.roles as Role[]).every(isFamilyRole)).map((u) => u.id);
  if (a.type === 'parents') return users.filter((u) => (u.roles as Role[]).includes('parent')).map((u) => u.id);
  const sectionIds =
    a.type === 'sections'
      ? a.ids
      : (await db.select({ id: schema.sections.id }).from(schema.sections).where(and(eq(schema.sections.schoolId, schoolId), inArray(schema.sections.classId, a.ids)))).map((s) => s.id);
  if (!sectionIds.length) return [];
  const studs = await db
    .select({ id: schema.students.id, userId: schema.students.userId })
    .from(schema.students)
    .where(and(inArray(schema.students.sectionId, sectionIds), eq(schema.students.status, 'active')));
  const parents = await guardianUserIds(studs.map((s) => s.id));
  return [...parents.map((p) => p.userId), ...studs.map((s) => s.userId).filter((x): x is string => !!x)];
}

/** Which notices can this user see? */
async function visibleNoticeFilter(req: Request) {
  const u = me(req);
  const staff = !u.roles.every(isFamilyRole);
  if (staff) return sql`(${schema.notices.audience}->>'type') in ('all','staff') or ${hasPerm(req, 'communication:create')}`;
  const kids = await familyStudentIds(req);
  const secs = kids.length
    ? (await db.select({ s: schema.students.sectionId, c: schema.sections.classId }).from(schema.students).innerJoin(schema.sections, eq(schema.sections.id, schema.students.sectionId)).where(inArray(schema.students.id, kids)))
    : [];
  const ids = [...new Set(secs.flatMap((x) => [x.s, x.c]))];
  const idList = ids.length ? sql.join(ids.map((i) => sql`${i}`), sql`, `) : sql`''`;
  return sql`(${schema.notices.audience}->>'type') in ('all','parents') or exists (select 1 from jsonb_array_elements_text(coalesce(${schema.notices.audience}->'ids','[]'::jsonb)) x where x in (${idList}))`;
}

communication.post('/notices', requirePerm('communication:create'), async (req, res) => {
  const b = parse(NoticeSchema, req.body);
  const u = me(req);
  // teachers may only message their own sections
  if (!hasPerm(req, 'communication:approve') && !u.roles.includes('office_admin') && !u.roles.includes('super_admin')) {
    if (b.audience.type !== 'sections') throw forbidden('Teachers can send notices to their own sections only');
    const mine = await teacherSectionIds(req);
    if (mine && b.audience.ids.some((id) => !mine.includes(id))) throw forbidden('You are not assigned to one of these sections');
  }
  const [notice] = await db
    .insert(schema.notices)
    .values({ schoolId: u.schoolId, title: b.title, body: b.body, audience: b.audience, attachmentUrl: b.attachmentUrl ?? null, publishedBy: u.id })
    .returning();
  const recipients = await audienceUserIds(u.schoolId, b.audience);
  await notifyUsers(u.schoolId, recipients.filter((id) => id !== u.id), {
    title: b.title,
    body: b.body.slice(0, 160),
    data: { type: 'notice', id: notice!.id },
    sms: b.sms,
  });
  await audit(req, 'publish', 'notices', notice!.id, null, { title: b.title, audience: b.audience, recipients: recipients.length });
  res.status(201).json({ ...notice, recipients: recipients.length });
});

communication.get('/notices', async (req, res) => {
  const u = me(req);
  const filter = await visibleNoticeFilter(req);
  const rows = await db
    .select({
      id: schema.notices.id,
      title: schema.notices.title,
      body: schema.notices.body,
      audience: schema.notices.audience,
      attachmentUrl: schema.notices.attachmentUrl,
      publishedAt: schema.notices.publishedAt,
      publishedBy: sql<string | null>`(select name from users where id = ${schema.notices.publishedBy})`,
      read: sql<boolean>`exists(select 1 from notice_reads r where r.notice_id = ${schema.notices.id} and r.user_id = ${u.id})`,
      readCount: sql<number>`(select count(*) from notice_reads r where r.notice_id = ${schema.notices.id})::int`,
    })
    .from(schema.notices)
    .where(and(eq(schema.notices.schoolId, u.schoolId), filter))
    .orderBy(desc(schema.notices.publishedAt))
    .limit(Math.min(200, Number(req.query.limit) || 50));
  res.json(rows);
});

communication.post('/notices/:id/read', async (req, res) => {
  const u = me(req);
  const n = await db.query.notices.findFirst({ where: and(eq(schema.notices.id, String(req.params.id)), eq(schema.notices.schoolId, u.schoolId)) });
  if (!n) throw notFound();
  await db.insert(schema.noticeReads).values({ noticeId: n.id, userId: u.id }).onConflictDoNothing();
  res.status(204).end();
});

/** Read receipts: who has and hasn't read a notice */
communication.get('/notices/:id/reads', requirePerm('communication:view'), async (req, res) => {
  const u = me(req);
  const n = await db.query.notices.findFirst({ where: and(eq(schema.notices.id, String(req.params.id)), eq(schema.notices.schoolId, u.schoolId)) });
  if (!n) throw notFound();
  const recipients = await audienceUserIds(u.schoolId, n.audience as Audience);
  const reads = await db.select({ userId: schema.noticeReads.userId, readAt: schema.noticeReads.readAt }).from(schema.noticeReads).where(eq(schema.noticeReads.noticeId, n.id));
  const readSet = new Map(reads.map((r) => [r.userId, r.readAt]));
  const people = recipients.length
    ? await db.select({ id: schema.users.id, name: schema.users.name, phone: schema.users.phone }).from(schema.users).where(inArray(schema.users.id, recipients))
    : [];
  res.json({
    total: people.length,
    read: people.filter((p) => readSet.has(p.id)).map((p) => ({ ...p, readAt: readSet.get(p.id) })),
    unread: people.filter((p) => !readSet.has(p.id)),
  });
});

// ── Inbox (all notifications for the signed-in user) ───────
communication.get('/inbox', async (req, res) => {
  const rows = await db
    .select()
    .from(schema.notifications)
    .where(eq(schema.notifications.userId, me(req).id))
    .orderBy(desc(schema.notifications.sentAt))
    .limit(100);
  res.json({ items: rows, unread: rows.filter((r) => !r.readAt).length });
});

communication.post('/inbox/read-all', async (req, res) => {
  await db
    .update(schema.notifications)
    .set({ readAt: new Date() })
    .where(and(eq(schema.notifications.userId, me(req).id), isNull(schema.notifications.readAt)));
  res.status(204).end();
});

// ── Teacher–parent chat (numbers are never exposed) ────────
async function threadParticipants(req: Request, studentId: string) {
  const u = me(req);
  const s = await db.query.students.findFirst({ where: and(eq(schema.students.id, studentId), eq(schema.students.schoolId, u.schoolId)) });
  if (!s) throw notFound('Student not found');
  const isFamily = (await familyStudentIds(req)).includes(studentId);
  const sections = isFamily ? null : await teacherSectionIds(req);
  if (!isFamily && sections && !sections.includes(s.sectionId)) throw forbidden('Not your student');
  const sec = await db.query.sections.findFirst({ where: eq(schema.sections.id, s.sectionId) });
  const ct = sec?.classTeacherId ? await db.query.staff.findFirst({ where: eq(schema.staff.id, sec.classTeacherId) }) : null;
  return { student: s, isFamily, classTeacherUserId: ct?.userId ?? null, classTeacherName: ct?.name ?? null };
}

communication.get('/threads', async (req, res) => {
  const u = me(req);
  const rows = await db
    .select({
      studentId: schema.messages.studentId,
      studentName: sql<string>`(select first_name || coalesce(' ' || last_name, '') from students where id = ${schema.messages.studentId})`,
      lastAt: sql<string>`max(${schema.messages.sentAt})`,
      lastBody: sql<string>`(array_agg(${schema.messages.body} order by ${schema.messages.sentAt} desc))[1]`,
      unread: sql<number>`sum(case when ${schema.messages.toUserId} = ${u.id} and ${schema.messages.readAt} is null then 1 else 0 end)::int`,
    })
    .from(schema.messages)
    .where(and(eq(schema.messages.schoolId, u.schoolId), or(eq(schema.messages.fromUserId, u.id), eq(schema.messages.toUserId, u.id))))
    .groupBy(schema.messages.studentId)
    .orderBy(sql`max(${schema.messages.sentAt}) desc`);
  res.json(rows);
});

communication.get('/threads/:studentId', async (req, res) => {
  const u = me(req);
  const p = await threadParticipants(req, String(req.params.studentId));
  const rows = await db
    .select({
      id: schema.messages.id,
      body: schema.messages.body,
      sentAt: schema.messages.sentAt,
      readAt: schema.messages.readAt,
      fromUserId: schema.messages.fromUserId,
      fromName: sql<string>`(select name from users where id = ${schema.messages.fromUserId})`,
      mine: sql<boolean>`${schema.messages.fromUserId} = ${u.id}`,
    })
    .from(schema.messages)
    .where(and(eq(schema.messages.studentId, p.student.id), or(eq(schema.messages.fromUserId, u.id), eq(schema.messages.toUserId, u.id))))
    .orderBy(schema.messages.sentAt);
  await db
    .update(schema.messages)
    .set({ readAt: new Date() })
    .where(and(eq(schema.messages.studentId, p.student.id), eq(schema.messages.toUserId, u.id), isNull(schema.messages.readAt)));
  res.json({ studentId: p.student.id, with: p.isFamily ? p.classTeacherName : null, messages: rows });
});

communication.post('/messages', async (req, res) => {
  const b = parse(MessageSchema, req.body);
  const u = me(req);
  const p = await threadParticipants(req, b.studentId);
  let to: string[];
  if (p.isFamily) {
    if (!p.classTeacherUserId) throw badRequest('This class has no class teacher with an app account yet');
    to = [b.toUserId ?? p.classTeacherUserId];
  } else {
    to = b.toUserId ? [b.toUserId] : (await guardianUserIds([p.student.id])).map((g) => g.userId);
    if (!to.length) throw badRequest('No parent of this student has the app yet');
  }
  const rows = await db
    .insert(schema.messages)
    .values(to.map((toUserId) => ({ schoolId: u.schoolId, studentId: p.student.id, fromUserId: u.id, toUserId, body: b.body })))
    .returning();
  await notifyUsers(u.schoolId, to, { title: `Message from ${u.name}`, body: b.body.slice(0, 140), data: { type: 'message', studentId: p.student.id } });
  res.status(201).json(rows[0]);
});

// ── Calendar ───────────────────────────────────────────────
communication.get('/calendar', async (req, res) => {
  const from = String(req.query.from ?? new Date().toISOString().slice(0, 10));
  const to = String(req.query.to ?? new Date(Date.now() + 60 * 86400_000).toISOString().slice(0, 10));
  const rows = await db
    .select()
    .from(schema.events)
    .where(and(eq(schema.events.schoolId, me(req).schoolId), gte(schema.events.startDate, from), lte(schema.events.startDate, to)))
    .orderBy(schema.events.startDate);
  res.json(rows);
});
