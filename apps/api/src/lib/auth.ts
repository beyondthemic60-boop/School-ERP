import { can, permissionsFor, type AuthUser, type Permission, type Role } from '@erp/shared';
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { db, schema } from '../db';
import { env } from './env';
import { forbidden, unauthorized } from './errors';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser & { permSet: Set<Permission> };
    }
  }
}

const ACCESS_TTL = '30m';
const REFRESH_TTL_DAYS = 30;

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export async function loadAuthUser(userId: string): Promise<AuthUser | null> {
  const u = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
  if (!u || !u.isActive) return null;
  const [st, gd, stu] = await Promise.all([
    db.query.staff.findFirst({ where: eq(schema.staff.userId, u.id), columns: { id: true } }),
    db.query.guardians.findFirst({ where: eq(schema.guardians.userId, u.id), columns: { id: true } }),
    db.query.students.findFirst({ where: eq(schema.students.userId, u.id), columns: { id: true } }),
  ]);
  const roles = u.roles as Role[];
  return {
    id: u.id,
    schoolId: u.schoolId,
    name: u.name,
    email: u.email,
    phone: u.phone,
    roles,
    permissions: [...permissionsFor(roles)],
    staffId: st?.id ?? null,
    guardianId: gd?.id ?? null,
    studentId: stu?.id ?? null,
  };
}

export async function issueTokens(user: AuthUser) {
  const accessToken = jwt.sign({ sub: user.id, sid: user.schoolId }, env.JWT_SECRET, { expiresIn: ACCESS_TTL });
  const raw = randomBytes(32).toString('hex');
  await db.insert(schema.refreshTokens).values({
    userId: user.id,
    tokenHash: sha256(raw),
    expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 86400_000),
  });
  await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, user.id));
  return { accessToken, refreshToken: `${user.id}.${raw}`, user };
}

/** Rotate a refresh token: the old one is revoked, a new pair is issued. */
export async function rotateRefresh(token: string) {
  const [userId, raw] = token.split('.');
  if (!userId || !raw) throw unauthorized();
  const row = await db.query.refreshTokens.findFirst({
    where: and(
      eq(schema.refreshTokens.userId, userId),
      eq(schema.refreshTokens.tokenHash, sha256(raw)),
      isNull(schema.refreshTokens.revokedAt),
      gt(schema.refreshTokens.expiresAt, new Date()),
    ),
  });
  if (!row) throw unauthorized('Session expired, please sign in again');
  await db.update(schema.refreshTokens).set({ revokedAt: new Date() }).where(eq(schema.refreshTokens.id, row.id));
  const user = await loadAuthUser(userId);
  if (!user) throw unauthorized();
  return issueTokens(user);
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const h = req.headers.authorization;
  // GET downloads (PDF receipts, report cards) opened in the phone's browser pass the short-lived
  // access token as ?access_token= because a browser tab cannot send an Authorization header.
  const queryToken = req.method === 'GET' && typeof req.query.access_token === 'string' ? req.query.access_token : null;
  const token = h?.startsWith('Bearer ') ? h.slice(7) : queryToken;
  if (!token) throw unauthorized();
  let payload: { sub: string };
  try {
    payload = jwt.verify(token, env.JWT_SECRET) as { sub: string };
  } catch {
    throw unauthorized('Session expired, please sign in again');
  }
  const user = await loadAuthUser(payload.sub);
  if (!user) throw unauthorized();
  req.user = { ...user, permSet: new Set(user.permissions) };
  next();
}

export function requirePerm(...perms: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const u = req.user;
    if (!u) throw unauthorized();
    if (!perms.some((p) => can(u.permSet, p))) throw forbidden();
    next();
  };
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const u = req.user;
    if (!u) throw unauthorized();
    if (!u.roles.some((r) => roles.includes(r)) && !u.roles.includes('super_admin')) throw forbidden();
    next();
  };
}

export const hasPerm = (req: Request, p: Permission) => !!req.user && can(req.user.permSet, p);

/** Current user, asserting authentication (use after requireAuth). */
export function me(req: Request) {
  if (!req.user) throw unauthorized();
  return req.user;
}
