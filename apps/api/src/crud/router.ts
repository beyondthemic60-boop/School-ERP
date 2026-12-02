/**
 * Generic CRUD for every resource in the shared registry:
 *   GET    /api/r/:resource            list (q, page, pageSize, sort, dir, f_<field>=value)
 *   GET    /api/r/:resource/options    [{ id, label }] for dropdowns
 *   GET    /api/r/:resource/:id
 *   POST   /api/r/:resource
 *   PATCH  /api/r/:resource/:id
 *   DELETE /api/r/:resource/:id
 * Every query is scoped to the caller's school, permission-checked and audited.
 */
import { getResource, type Permission, type ResourceDef } from '@erp/shared';
import { and, asc, count, desc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import { getTableColumns } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { Router, type Request } from 'express';
import { db, schema } from '../db';
import { audit } from '../lib/audit';
import { hasPerm, me } from '../lib/auth';
import { forbidden, notFound, parse } from '../lib/errors';
import { HOOKS } from './hooks';
import { TABLES } from './tables';
import { bodySchema } from './validate';

export const crud = Router();

type Row = Record<string, unknown>;

function resolve(req: Request): { def: ResourceDef; table: PgTable; cols: Record<string, PgColumn> } {
  const def = getResource(String(req.params.resource));
  const table = def && TABLES[def.key];
  if (!def || !table) throw notFound('Unknown resource');
  return { def, table, cols: getTableColumns(table) as Record<string, PgColumn> };
}

function check(req: Request, def: ResourceDef, action: 'view' | 'create' | 'edit' | 'delete') {
  // dropdown options are needed by many screens: viewing any module allows reading labels
  if (!hasPerm(req, `${def.module}:${action}` as Permission)) throw forbidden();
}

const scope = (cols: Record<string, PgColumn>, req: Request) => eq(cols.schoolId!, me(req).schoolId);

const hideSecrets = (key: string, r: Row) => {
  if (key === 'users') {
    const { passwordHash, expoPushToken, ...rest } = r;
    return rest;
  }
  return r;
};

crud.get('/:resource', async (req, res) => {
  const { def, table, cols } = resolve(req);
  check(req, def, 'view');
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize) || 25));
  const where: SQL[] = [scope(cols, req)];

  const q = String(req.query.q ?? '').trim();
  const searchCols = def.fields.filter((f) => f.search && cols[f.name]).map((f) => cols[f.name]!);
  if (q && searchCols.length) where.push(or(...searchCols.map((c) => ilike(c, `%${q}%`)))!);

  for (const [k, v] of Object.entries(req.query)) {
    if (!k.startsWith('f_')) continue;
    const name = k.slice(2);
    if (!def.fields.some((f) => f.name === name) || !cols[name]) continue;
    where.push(v === 'null' ? sql`${cols[name]} is null` : eq(cols[name]!, String(v)));
  }

  const sortField = String(req.query.sort ?? def.defaultSort?.field ?? 'createdAt');
  const sortCol = cols[sortField] ?? cols.createdAt ?? cols.id!;
  const dir = (req.query.dir ?? def.defaultSort?.dir ?? 'desc') === 'asc' ? asc : desc;

  const [items, [{ total }]] = await Promise.all([
    db
      .select()
      .from(table)
      .where(and(...where))
      .orderBy(dir(sortCol))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: count() }).from(table).where(and(...where)),
  ]);
  res.json({ items: (items as Row[]).map((r) => hideSecrets(def.key, r)), total, page, pageSize });
});

crud.get('/:resource/options', async (req, res) => {
  const { def, table, cols } = resolve(req);
  const u = me(req);
  if (!u.permissions.length) throw forbidden(); // family accounts use /api/family
  const sid = u.schoolId;
  let rows: { id: string; label: string }[];
  switch (def.key) {
    case 'sections':
      rows = await db
        .select({ id: schema.sections.id, label: sql<string>`${schema.classes.name} || ' ' || ${schema.sections.name}` })
        .from(schema.sections)
        .innerJoin(schema.classes, eq(schema.classes.id, schema.sections.classId))
        .where(eq(schema.sections.schoolId, sid))
        .orderBy(asc(schema.classes.sortOrder), asc(schema.sections.name));
      break;
    case 'students':
      rows = await db
        .select({
          id: schema.students.id,
          label: sql<string>`${schema.students.firstName} || coalesce(' ' || ${schema.students.lastName}, '') || ' · ' || ${schema.students.admissionNo}`,
        })
        .from(schema.students)
        .where(and(eq(schema.students.schoolId, sid), eq(schema.students.status, 'active')))
        .orderBy(asc(schema.students.firstName))
        .limit(5000);
      break;
    case 'examSubjects':
      rows = await db
        .select({
          id: schema.examSubjects.id,
          label: sql<string>`${schema.exams.name} · ${schema.classes.name} · ${schema.subjects.name}`,
        })
        .from(schema.examSubjects)
        .innerJoin(schema.exams, eq(schema.exams.id, schema.examSubjects.examId))
        .innerJoin(schema.classes, eq(schema.classes.id, schema.examSubjects.classId))
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.examSubjects.subjectId))
        .where(eq(schema.examSubjects.schoolId, sid));
      break;
    default: {
      const titleCol = cols[def.titleField] ?? cols.id!;
      const sortCol = cols[def.defaultSort?.field ?? def.titleField] ?? titleCol;
      rows = await db
        .select({ id: cols.id!, label: sql<string>`${titleCol}::text` })
        .from(table)
        .where(eq(cols.schoolId!, sid))
        .orderBy(asc(sortCol))
        .limit(2000) as { id: string; label: string }[];
    }
  }
  res.json(rows);
});

async function findOne(req: Request) {
  const { def, table, cols } = resolve(req);
  const [row] = await db
    .select()
    .from(table)
    .where(and(scope(cols, req), eq(cols.id!, String(req.params.id))))
    .limit(1);
  if (!row) throw notFound(`${def.singular} not found`);
  return { def, table, cols, row: row as Row };
}

crud.get('/:resource/:id', async (req, res) => {
  const { def, row } = await findOne(req);
  check(req, def, 'view');
  res.json(hideSecrets(def.key, row));
});

crud.post('/:resource', async (req, res) => {
  const { def, table } = resolve(req);
  check(req, def, 'create');
  let values = parse(bodySchema(def, 'create'), req.body) as Row;
  values = (await HOOKS[def.key]?.beforeCreate?.(values, req)) ?? values;
  const [row] = await db
    .insert(table)
    .values({ ...values, schoolId: me(req).schoolId } as never)
    .returning();
  await audit(req, 'create', def.key, String((row as Row).id), null, values);
  res.status(201).json(hideSecrets(def.key, row as Row));
});

crud.patch('/:resource/:id', async (req, res) => {
  const { def, table, cols, row: existing } = await findOne(req);
  check(req, def, 'edit');
  let values = parse(bodySchema(def, 'update'), req.body) as Row;
  values = (await HOOKS[def.key]?.beforeUpdate?.(values, existing, req)) ?? values;
  if (!Object.keys(values).length) {
    res.json(hideSecrets(def.key, existing));
    return;
  }
  const [row] = await db
    .update(table)
    .set(values as never)
    .where(and(scope(cols, req), eq(cols.id!, String(req.params.id))))
    .returning();
  await audit(req, 'update', def.key, String(req.params.id), pick(existing, Object.keys(values)), values);
  res.json(hideSecrets(def.key, row as Row));
});

crud.delete('/:resource/:id', async (req, res) => {
  const { def, table, cols, row: existing } = await findOne(req);
  check(req, def, 'delete');
  await HOOKS[def.key]?.beforeDelete?.(existing, req);
  await db.delete(table).where(and(scope(cols, req), eq(cols.id!, String(req.params.id))));
  await audit(req, 'delete', def.key, String(req.params.id), hideSecrets(def.key, existing), null);
  res.status(204).end();
});

function pick(o: Row, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, o[k]]));
}
