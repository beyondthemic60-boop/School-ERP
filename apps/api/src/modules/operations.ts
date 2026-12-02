/** Library, inventory and hostel workflows (their master records use the generic CRUD). */
import { AllocateRoomSchema, HostelMovementSchema, IssueBookSchema, StockMoveSchema, todayISO } from '@erp/shared';
import { and, desc, eq, isNull, lt, lte, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../lib/audit';
import { me, requirePerm } from '../lib/auth';
import { badRequest, conflict, notFound, parse } from '../lib/errors';
import { guardianUserIds, notifyUsers } from '../lib/notify';

export const operations = Router();

export const LIBRARY_FINE_PER_DAY = 2; // ₹ per day late

// ── Library ────────────────────────────────────────────────
operations.post('/library/issue', requirePerm('library:create'), async (req, res) => {
  const b = parse(IssueBookSchema, req.body);
  if (!b.studentId === !b.staffId) throw badRequest('Issue to either a student or a staff member');
  const sid = me(req).schoolId;
  const issue = await db.transaction(async (tx) => {
    const [book] = await tx
      .update(schema.books)
      .set({ available: sql`${schema.books.available} - 1` })
      .where(and(eq(schema.books.id, b.bookId), eq(schema.books.schoolId, sid), sql`${schema.books.available} > 0`))
      .returning();
    if (!book) throw conflict('No copies of this book are available');
    const [row] = await tx
      .insert(schema.bookIssues)
      .values({ schoolId: sid, bookId: b.bookId, studentId: b.studentId ?? null, staffId: b.staffId ?? null, issuedOn: todayISO(), dueOn: b.dueOn })
      .returning();
    await audit(req, 'create', 'book_issues', row!.id, null, b, tx);
    return row!;
  });
  res.status(201).json(issue);
});

operations.post('/library/return/:issueId', requirePerm('library:edit'), async (req, res) => {
  const sid = me(req).schoolId;
  const result = await db.transaction(async (tx) => {
    const issue = await tx.query.bookIssues.findFirst({ where: and(eq(schema.bookIssues.id, String(req.params.issueId)), eq(schema.bookIssues.schoolId, sid)) });
    if (!issue) throw notFound('Issue not found');
    if (issue.returnedOn) throw conflict('Already returned');
    const today = todayISO();
    const lateDays = Math.max(0, Math.round((Date.parse(today) - Date.parse(issue.dueOn)) / 86400_000));
    const fine = lateDays * LIBRARY_FINE_PER_DAY;
    await tx.update(schema.bookIssues).set({ returnedOn: today, fine: fine.toFixed(2) }).where(eq(schema.bookIssues.id, issue.id));
    await tx.update(schema.books).set({ available: sql`${schema.books.available} + 1` }).where(eq(schema.books.id, issue.bookId));
    if (fine > 0 && issue.studentId) {
      await tx.insert(schema.studentFees).values({ schoolId: sid, studentId: issue.studentId, title: `Library fine (${lateDays} days late)`, amount: fine.toFixed(2), dueDate: today });
    }
    await audit(req, 'update', 'book_issues', issue.id, null, { returnedOn: today, fine }, tx);
    return { lateDays, fine };
  });
  res.json(result);
});

operations.get('/library/issues', requirePerm('library:view'), async (req, res) => {
  const open = req.query.open !== 'false';
  const rows = await db
    .select({
      id: schema.bookIssues.id,
      title: schema.books.title,
      accessionNo: schema.books.accessionNo,
      issuedOn: schema.bookIssues.issuedOn,
      dueOn: schema.bookIssues.dueOn,
      returnedOn: schema.bookIssues.returnedOn,
      fine: schema.bookIssues.fine,
      member: sql<string>`coalesce((select first_name || coalesce(' ' || last_name, '') from students where id = ${schema.bookIssues.studentId}), (select name from staff where id = ${schema.bookIssues.staffId}))`,
      overdue: sql<boolean>`${schema.bookIssues.returnedOn} is null and ${schema.bookIssues.dueOn} < current_date`,
    })
    .from(schema.bookIssues)
    .innerJoin(schema.books, eq(schema.books.id, schema.bookIssues.bookId))
    .where(and(eq(schema.bookIssues.schoolId, me(req).schoolId), open ? isNull(schema.bookIssues.returnedOn) : undefined))
    .orderBy(schema.bookIssues.dueOn)
    .limit(500);
  res.json(rows);
});

operations.post('/library/overdue-reminders', requirePerm('library:edit'), async (req, res) => {
  const sid = me(req).schoolId;
  const rows = await db
    .select({ studentId: schema.bookIssues.studentId, title: schema.books.title, dueOn: schema.bookIssues.dueOn })
    .from(schema.bookIssues)
    .innerJoin(schema.books, eq(schema.books.id, schema.bookIssues.bookId))
    .where(and(eq(schema.bookIssues.schoolId, sid), isNull(schema.bookIssues.returnedOn), lt(schema.bookIssues.dueOn, todayISO())));
  const parents = await guardianUserIds(rows.map((r) => r.studentId).filter((x): x is string => !!x));
  let sent = 0;
  for (const r of rows) {
    if (!r.studentId) continue;
    sent += await notifyUsers(sid, parents.filter((p) => p.studentId === r.studentId).map((p) => p.userId), {
      title: 'Library book overdue',
      body: `"${r.title}" was due on ${r.dueOn}. A fine of ₹${LIBRARY_FINE_PER_DAY}/day applies.`,
      data: { type: 'library' },
    });
  }
  res.json({ overdue: rows.length, notified: sent });
});

// ── Inventory ──────────────────────────────────────────────
operations.post('/inventory/move', requirePerm('inventory:create'), async (req, res) => {
  const b = parse(StockMoveSchema, req.body);
  const u = me(req);
  const result = await db.transaction(async (tx) => {
    const delta = b.kind === 'in' ? b.qty : -b.qty;
    const [item] = await tx
      .update(schema.items)
      .set({ stock: sql`${schema.items.stock} + ${delta}` })
      .where(and(eq(schema.items.id, b.itemId), eq(schema.items.schoolId, u.schoolId), b.kind === 'out' ? sql`${schema.items.stock} >= ${b.qty}` : undefined))
      .returning();
    if (!item) throw conflict(b.kind === 'out' ? 'Not enough stock' : 'Item not found');
    await tx.insert(schema.stockMoves).values({ schoolId: u.schoolId, itemId: b.itemId, kind: b.kind, qty: b.qty, note: b.note ?? null, studentId: b.studentId ?? null, by: u.id });
    // issuing a priced item (uniform, books) to a student adds a fee line
    if (b.kind === 'out' && b.studentId && item.price && Number(item.price) > 0) {
      await tx.insert(schema.studentFees).values({ schoolId: u.schoolId, studentId: b.studentId, title: `${item.name} × ${b.qty}`, amount: (Number(item.price) * b.qty).toFixed(2), dueDate: todayISO() });
    }
    await audit(req, 'stock_' + b.kind, 'items', item.id, null, b, tx);
    return item;
  });
  res.status(201).json(result);
});

operations.get('/inventory/moves', requirePerm('inventory:view'), async (req, res) => {
  const conds = [eq(schema.stockMoves.schoolId, me(req).schoolId)];
  if (req.query.itemId) conds.push(eq(schema.stockMoves.itemId, String(req.query.itemId)));
  const rows = await db
    .select({ id: schema.stockMoves.id, item: schema.items.name, kind: schema.stockMoves.kind, qty: schema.stockMoves.qty, note: schema.stockMoves.note, at: schema.stockMoves.at })
    .from(schema.stockMoves)
    .innerJoin(schema.items, eq(schema.items.id, schema.stockMoves.itemId))
    .where(and(...conds))
    .orderBy(desc(schema.stockMoves.at))
    .limit(200);
  res.json(rows);
});

operations.get('/inventory/low-stock', requirePerm('inventory:view'), async (req, res) => {
  res.json(
    await db
      .select()
      .from(schema.items)
      .where(and(eq(schema.items.schoolId, me(req).schoolId), lte(schema.items.stock, sql`coalesce(${schema.items.reorderLevel}, 0)`)))
      .orderBy(schema.items.name),
  );
});

// ── Hostel ─────────────────────────────────────────────────
operations.post('/hostel/allocate', requirePerm('hostel:create'), async (req, res) => {
  const b = parse(AllocateRoomSchema, req.body);
  const sid = me(req).schoolId;
  const row = await db.transaction(async (tx) => {
    const current = await tx.query.hostelAllocations.findFirst({ where: and(eq(schema.hostelAllocations.studentId, b.studentId), isNull(schema.hostelAllocations.toDate)) });
    if (current) throw conflict('This student already has a room; vacate it first');
    const [room] = await tx
      .update(schema.hostelRooms)
      .set({ occupied: sql`${schema.hostelRooms.occupied} + 1` })
      .where(and(eq(schema.hostelRooms.id, b.roomId), eq(schema.hostelRooms.schoolId, sid), sql`${schema.hostelRooms.occupied} < ${schema.hostelRooms.capacity}`))
      .returning();
    if (!room) throw conflict('This room is full');
    const [a] = await tx.insert(schema.hostelAllocations).values({ schoolId: sid, roomId: b.roomId, studentId: b.studentId, fromDate: b.fromDate }).returning();
    await audit(req, 'create', 'hostel_allocations', a!.id, null, b, tx);
    return a!;
  });
  res.status(201).json(row);
});

operations.post('/hostel/vacate/:allocationId', requirePerm('hostel:edit'), async (req, res) => {
  const sid = me(req).schoolId;
  await db.transaction(async (tx) => {
    const a = await tx.query.hostelAllocations.findFirst({ where: and(eq(schema.hostelAllocations.id, String(req.params.allocationId)), eq(schema.hostelAllocations.schoolId, sid)) });
    if (!a || a.toDate) throw notFound('Active allocation not found');
    await tx.update(schema.hostelAllocations).set({ toDate: todayISO() }).where(eq(schema.hostelAllocations.id, a.id));
    await tx.update(schema.hostelRooms).set({ occupied: sql`greatest(${schema.hostelRooms.occupied} - 1, 0)` }).where(eq(schema.hostelRooms.id, a.roomId));
    await audit(req, 'update', 'hostel_allocations', a.id, null, { vacated: true }, tx);
  });
  res.status(204).end();
});

operations.get('/hostel/occupancy', requirePerm('hostel:view'), async (req, res) => {
  const sid = me(req).schoolId;
  const rooms = await db.select().from(schema.hostelRooms).where(eq(schema.hostelRooms.schoolId, sid)).orderBy(schema.hostelRooms.block, schema.hostelRooms.roomNo);
  const residents = await db
    .select({ allocationId: schema.hostelAllocations.id, roomId: schema.hostelAllocations.roomId, studentId: schema.students.id, name: sql<string>`${schema.students.firstName} || coalesce(' ' || ${schema.students.lastName}, '')`, fromDate: schema.hostelAllocations.fromDate })
    .from(schema.hostelAllocations)
    .innerJoin(schema.students, eq(schema.students.id, schema.hostelAllocations.studentId))
    .where(and(eq(schema.hostelAllocations.schoolId, sid), isNull(schema.hostelAllocations.toDate)));
  res.json(rooms.map((r) => ({ ...r, residents: residents.filter((x) => x.roomId === r.id) })));
});

/** In/out register; parents are told when their child leaves or returns */
operations.post('/hostel/movement', requirePerm('hostel:create'), async (req, res) => {
  const b = parse(HostelMovementSchema, req.body);
  const u = me(req);
  const s = await db.query.students.findFirst({ where: and(eq(schema.students.id, b.studentId), eq(schema.students.schoolId, u.schoolId)) });
  if (!s) throw notFound('Student not found');
  const [row] = await db.insert(schema.hostelMovements).values({ schoolId: u.schoolId, studentId: s.id, kind: b.kind, note: b.note ?? null, by: u.id }).returning();
  const parents = await guardianUserIds([s.id]);
  await notifyUsers(u.schoolId, parents.map((p) => p.userId), {
    title: b.kind === 'out' ? 'Left the hostel' : 'Returned to the hostel',
    body: `${s.firstName} ${b.kind === 'out' ? 'checked out' : 'checked in'} at ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}${b.note ? ` — ${b.note}` : ''}.`,
    data: { type: 'hostel', studentId: s.id },
  });
  res.status(201).json(row);
});

operations.get('/hostel/out-now', requirePerm('hostel:view'), async (req, res) => {
  const rows = await db.execute(sql`
    select distinct on (m.student_id) m.student_id as "studentId", s.first_name || coalesce(' ' || s.last_name, '') as name, m.kind, m.at, m.note
    from hostel_movements m join students s on s.id = m.student_id
    where m.school_id = ${me(req).schoolId}
    order by m.student_id, m.at desc`);
  res.json((rows.rows as { kind: string }[]).filter((r) => r.kind === 'out'));
});


