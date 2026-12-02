/**
 * File uploads (documents, homework photos, attachments). Stored on local disk under UPLOAD_DIR
 * with random names; swap `storage` for S3 (ap-south-1) in production.
 */
import { and, eq } from 'drizzle-orm';
import express, { Router } from 'express';
import multer from 'multer';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../lib/audit';
import { hasPerm, me } from '../lib/auth';
import { env } from '../lib/env';
import { badRequest, forbidden, notFound, parse } from '../lib/errors';
import { familyStudentIds } from '../lib/scope';

export const uploads = Router();

const dir = path.resolve(env.UPLOAD_DIR);
mkdirSync(dir, { recursive: true });

const ALLOWED = new Map([
  ['application/pdf', '.pdf'],
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/heic', '.heic'],
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: dir,
    filename: (_req, file, cb) => cb(null, `${randomBytes(16).toString('hex')}${ALLOWED.get(file.mimetype) ?? ''}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, ALLOWED.has(file.mimetype)),
});

uploads.post('/', upload.single('file'), (req, res) => {
  if (!req.file) throw badRequest('Upload a PDF or image up to 10 MB');
  res.status(201).json({ url: `/files/${req.file.filename}`, name: req.file.originalname, size: req.file.size });
});

/** Attach an uploaded file to a student, enquiry or staff record */
uploads.post('/documents', async (req, res) => {
  const b = parse(
    z.object({ ownerType: z.enum(['student', 'enquiry', 'staff']), ownerId: z.string().uuid(), name: z.string().min(1).max(120), url: z.string().startsWith('/files/') }),
    req.body,
  );
  const u = me(req);
  const editable =
    (b.ownerType === 'student' && (hasPerm(req, 'students:edit') || (await familyStudentIds(req)).includes(b.ownerId))) ||
    (b.ownerType === 'enquiry' && hasPerm(req, 'admissions:edit')) ||
    (b.ownerType === 'staff' && hasPerm(req, 'hr:edit'));
  if (!editable) throw forbidden();
  const [row] = await db.insert(schema.documents).values({ ...b, schoolId: u.schoolId, uploadedBy: u.id }).returning();
  await audit(req, 'create', 'documents', row!.id, null, b);
  res.status(201).json(row);
});

uploads.get('/documents', async (req, res) => {
  const q = parse(z.object({ ownerType: z.enum(['student', 'enquiry', 'staff']), ownerId: z.string().uuid() }), req.query);
  const u = me(req);
  const readable =
    hasPerm(req, `${q.ownerType === 'student' ? 'students' : q.ownerType === 'enquiry' ? 'admissions' : 'hr'}:view`) ||
    (q.ownerType === 'student' && (await familyStudentIds(req)).includes(q.ownerId));
  if (!readable) throw forbidden();
  res.json(await db.select().from(schema.documents).where(and(eq(schema.documents.schoolId, u.schoolId), eq(schema.documents.ownerType, q.ownerType), eq(schema.documents.ownerId, q.ownerId))));
});

uploads.delete('/documents/:id', async (req, res) => {
  const d = await db.query.documents.findFirst({ where: and(eq(schema.documents.id, String(req.params.id)), eq(schema.documents.schoolId, me(req).schoolId)) });
  if (!d) throw notFound();
  if (d.uploadedBy !== me(req).id && !hasPerm(req, 'students:edit')) throw forbidden();
  await db.delete(schema.documents).where(eq(schema.documents.id, d.id));
  res.status(204).end();
});

/** Static serving of uploaded files (unguessable names). Mounted outside /api in app.ts. */
export const filesStatic = express.static(dir, { maxAge: '7d', index: false });
