import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { crud } from './crud/router';
import { requireAuth } from './lib/auth';
import { env } from './lib/env';
import { errorHandler, notFound } from './lib/errors';
import { academics } from './modules/academics';
import { admissions, publicAdmissions } from './modules/admissions';
import { attendance } from './modules/attendance';
import { auth } from './modules/auth';
import { communication } from './modules/communication';
import { dashboard } from './modules/dashboard';
import { exams } from './modules/exams';
import { family } from './modules/family';
import { checkoutPage, fees, gatewayWebhook } from './modules/fees';
import { hr } from './modules/hr';
import { operations } from './modules/operations';
import { reports } from './modules/reports';
import { setup } from './modules/setup';
import { students } from './modules/students';
import { timetable } from './modules/timetable';
import { transport } from './modules/transport';
import { filesStatic, uploads } from './modules/uploads';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: env.CORS_ORIGINS.split(',').map((s) => s.trim()), credentials: true }));
  // the gateway webhook verifies a signature over the raw body, so it is mounted before the JSON parser
  app.use('/api/payments/webhook', gatewayWebhook);
  app.use(express.json({ limit: '2mb' }));

  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use('/files', filesStatic);

  // brute-force protection on sign-in and OTP only (not on /me or token refresh)
  const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: env.NODE_ENV === 'test' ? 10_000 : 30, standardHeaders: 'draft-7', legacyHeaders: false });
  app.use(['/api/auth/login', '/api/auth/otp'], authLimiter);
  app.use('/api/auth', auth);
  app.use('/api/public/admissions', authLimiter, publicAdmissions);
  app.use('/api/payments/checkout', checkoutPage);

  const api = express.Router();
  api.use(requireAuth);
  api.use('/r', crud);
  api.use('/setup', setup);
  api.use('/dashboard', dashboard);
  api.use('/students', students);
  api.use('/admissions', admissions);
  api.use('/attendance', attendance);
  api.use('/fees', fees);
  api.use('/communication', communication);
  api.use('/timetable', timetable);
  api.use('/academics', academics);
  api.use('/exams', exams);
  api.use('/hr', hr);
  api.use('/transport', transport);
  api.use('/ops', operations);
  api.use('/reports', reports);
  api.use('/family', family);
  api.use('/uploads', uploads);
  app.use('/api', api);

  app.use((_req, _res) => {
    throw notFound();
  });
  app.use(errorHandler);
  return app;
}
