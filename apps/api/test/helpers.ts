import request from 'supertest';
import { createApp } from '../src/app';

export const app = createApp();
export const api = () => request(app);

const cache = new Map<string, string>();

export async function login(email: string, password = 'Password@123') {
  if (cache.has(email)) return cache.get(email)!;
  const r = await api().post('/api/auth/login').send({ email, password });
  if (r.status !== 200) throw new Error(`login ${email} failed: ${r.status} ${JSON.stringify(r.body)}`);
  cache.set(email, r.body.accessToken);
  return r.body.accessToken as string;
}

export async function parentLogin(phone = '9876543210') {
  const key = `otp:${phone}`;
  if (cache.has(key)) return cache.get(key)!;
  const r1 = await api().post('/api/auth/otp/request').send({ phone });
  const r2 = await api().post('/api/auth/otp/verify').send({ phone, code: r1.body.devCode });
  if (r2.status !== 200) throw new Error(`otp failed ${JSON.stringify(r2.body)}`);
  cache.set(key, r2.body.accessToken);
  return r2.body.accessToken as string;
}

export const as = (token: string) => ({
  get: (url: string) => api().get(url).set('authorization', `Bearer ${token}`),
  post: (url: string, body?: object) => api().post(url).set('authorization', `Bearer ${token}`).send(body ?? {}),
  patch: (url: string, body?: object) => api().patch(url).set('authorization', `Bearer ${token}`).send(body ?? {}),
  put: (url: string, body?: object) => api().put(url).set('authorization', `Bearer ${token}`).send(body ?? {}),
  delete: (url: string) => api().delete(url).set('authorization', `Bearer ${token}`),
});

export const PRINCIPAL = 'principal@greenfield.school';
export const ADMIN = 'admin@greenfield.school';
export const OFFICE = 'office@greenfield.school';
export const ACCOUNTS = 'accounts@greenfield.school';
export const PRIYA = 'priya.nair@greenfield.school';
export const LIBRARIAN = 'library@greenfield.school';
