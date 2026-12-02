import { LoginSchema, OtpRequestSchema, OtpVerifySchema, RefreshSchema } from '@erp/shared';
import bcrypt from 'bcryptjs';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { Router } from 'express';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { db, schema } from '../db';
import { issueTokens, loadAuthUser, me, requireAuth, rotateRefresh, sha256 } from '../lib/auth';
import { env } from '../lib/env';
import { badRequest, parse, unauthorized } from '../lib/errors';
import { sendSms } from '../lib/notify';

export const auth = Router();

import { normalizePhone } from '../lib/phone';

/** Staff sign in with email + password */
auth.post('/login', async (req, res) => {
  const { email, password } = parse(LoginSchema, req.body);
  const u = await db.query.users.findFirst({ where: eq(schema.users.email, email.toLowerCase()) });
  if (!u?.passwordHash || !u.isActive || !(await bcrypt.compare(password, u.passwordHash))) {
    throw unauthorized('Email or password is incorrect');
  }
  const user = await loadAuthUser(u.id);
  res.json(await issueTokens(user!));
});

/** Parents, students and staff can sign in with mobile + OTP */
auth.post('/otp/request', async (req, res) => {
  const phone = normalizePhone(parse(OtpRequestSchema, req.body).phone);
  const exists = await db.query.users.findFirst({ where: and(eq(schema.users.phone, phone), eq(schema.users.isActive, true)) });
  // Same response whether or not the number exists, so the endpoint can't be used to find users.
  const response: { sent: true; devCode?: string } = { sent: true };
  if (exists) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await db.insert(schema.otpCodes).values({ phone, codeHash: sha256(`${phone}:${code}`), expiresAt: new Date(Date.now() + 5 * 60_000) });
    await sendSms(phone, `${code} is your SchoolOS login code. It expires in 5 minutes.`);
    if (env.OTP_DEV_ECHO) response.devCode = code;
  }
  res.json(response);
});

auth.post('/otp/verify', async (req, res) => {
  const body = parse(OtpVerifySchema, req.body);
  const phone = normalizePhone(body.phone);
  const otp = await db.query.otpCodes.findFirst({
    where: and(eq(schema.otpCodes.phone, phone), isNull(schema.otpCodes.usedAt), gt(schema.otpCodes.expiresAt, new Date())),
    orderBy: desc(schema.otpCodes.createdAt),
  });
  if (!otp || otp.attempts >= 5) throw unauthorized('Code expired, request a new one');
  if (otp.codeHash !== sha256(`${phone}:${body.code}`)) {
    await db.update(schema.otpCodes).set({ attempts: otp.attempts + 1 }).where(eq(schema.otpCodes.id, otp.id));
    throw unauthorized('Incorrect code');
  }
  await db.update(schema.otpCodes).set({ usedAt: new Date() }).where(eq(schema.otpCodes.id, otp.id));
  const u = await db.query.users.findFirst({ where: and(eq(schema.users.phone, phone), eq(schema.users.isActive, true)) });
  if (!u) throw unauthorized();
  res.json(await issueTokens((await loadAuthUser(u.id))!));
});

auth.post('/refresh', async (req, res) => {
  res.json(await rotateRefresh(parse(RefreshSchema, req.body).refreshToken));
});

auth.post('/logout', requireAuth, async (req, res) => {
  await db.update(schema.refreshTokens).set({ revokedAt: new Date() }).where(eq(schema.refreshTokens.userId, me(req).id));
  res.status(204).end();
});

auth.get('/me', requireAuth, async (req, res) => {
  const { permSet, ...u } = me(req);
  const school = await db.query.schools.findFirst({ where: eq(schema.schools.id, u.schoolId) });
  res.json({ user: u, school });
});

auth.post('/push-token', requireAuth, async (req, res) => {
  const { token } = parse(z.object({ token: z.string().min(10).max(300) }), req.body);
  await db.update(schema.users).set({ expoPushToken: token }).where(eq(schema.users.id, me(req).id));
  res.status(204).end();
});

auth.post('/password', requireAuth, async (req, res) => {
  const { current, next } = parse(z.object({ current: z.string().optional(), next: z.string().min(8) }), req.body);
  const u = await db.query.users.findFirst({ where: eq(schema.users.id, me(req).id) });
  if (u?.passwordHash && !(current && (await bcrypt.compare(current, u.passwordHash)))) {
    throw badRequest('Current password is incorrect');
  }
  await db.update(schema.users).set({ passwordHash: await bcrypt.hash(next, 10) }).where(eq(schema.users.id, me(req).id));
  res.status(204).end();
});
