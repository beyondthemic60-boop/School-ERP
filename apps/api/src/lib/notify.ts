/**
 * Notifications: every message is stored in the `notifications` table (the in-app inbox) and
 * delivered by push (Expo) and optionally SMS. Providers are swappable via env; in development
 * they log to the console so the whole system works without external accounts.
 */
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { db, schema } from '../db';
import { env } from './env';

export interface Outgoing {
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sms?: boolean;
}

export const sentLog: { channel: string; to: string; text: string }[] = []; // inspected by tests

async function sendSms(phone: string, text: string) {
  sentLog.push({ channel: 'sms', to: phone, text });
  if (env.SMS_PROVIDER === 'msg91' && env.MSG91_AUTH_KEY) {
    // MSG91 flow API. DLT-registered template ids are required in India for production SMS.
    await fetch('https://control.msg91.com/api/v5/flow/', {
      method: 'POST',
      headers: { authkey: env.MSG91_AUTH_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ sender: env.MSG91_SENDER_ID, mobiles: phone.replace(/^\+/, ''), message: text }),
    }).catch((e) => console.error('SMS failed', e));
  } else if (env.NODE_ENV !== 'test') {
    console.log(`[sms → ${phone}] ${text}`);
  }
}

async function sendPush(tokens: string[], msg: Outgoing) {
  if (!tokens.length) return;
  for (const t of tokens) sentLog.push({ channel: 'push', to: t, text: msg.title });
  if (!env.EXPO_PUSH_ENABLED) return;
  const chunks: string[][] = [];
  for (let i = 0; i < tokens.length; i += 100) chunks.push(tokens.slice(i, i + 100));
  for (const c of chunks) {
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(c.map((to) => ({ to, title: msg.title, body: msg.body, data: msg.data ?? {} }))),
    }).catch((e) => console.error('Push failed', e));
  }
}

export async function notifyUsers(schoolId: string, userIds: string[], msg: Outgoing) {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return 0;
  const channels = msg.sms ? ['push', 'sms'] : ['push'];
  await db.insert(schema.notifications).values(
    ids.map((userId) => ({ schoolId, userId, title: msg.title, body: msg.body, data: msg.data ?? {}, channels })),
  );
  const us = await db
    .select({ id: schema.users.id, phone: schema.users.phone, token: schema.users.expoPushToken })
    .from(schema.users)
    .where(and(eq(schema.users.schoolId, schoolId), inArray(schema.users.id, ids)));
  await sendPush(
    us.map((u) => u.token).filter((t): t is string => !!t),
    msg,
  );
  if (msg.sms) for (const u of us) if (u.phone) await sendSms(u.phone, `${msg.title}: ${msg.body}`);
  return ids.length;
}

/** User ids of the guardians (parents) of the given students, who have app accounts. */
export async function guardianUserIds(studentIds: string[]) {
  if (!studentIds.length) return [] as { studentId: string; userId: string }[];
  const rows = await db
    .select({ studentId: schema.studentGuardians.studentId, userId: schema.guardians.userId })
    .from(schema.studentGuardians)
    .innerJoin(schema.guardians, eq(schema.guardians.id, schema.studentGuardians.guardianId))
    .where(and(inArray(schema.studentGuardians.studentId, studentIds), isNotNull(schema.guardians.userId)));
  return rows as { studentId: string; userId: string }[];
}

export { sendSms };
