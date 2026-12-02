import { describe, expect, it } from 'vitest';
import { ACCOUNTS, ADMIN, PRIYA, PRINCIPAL, api, as, login, parentLogin } from './helpers';

describe('authentication', () => {
  it('signs staff in with email and password', async () => {
    const r = await api().post('/api/auth/login').send({ email: PRINCIPAL, password: 'Password@123' });
    expect(r.status).toBe(200);
    expect(r.body.user.roles).toContain('principal');
    expect(r.body.refreshToken).toBeTruthy();
  });

  it('rejects a wrong password', async () => {
    const r = await api().post('/api/auth/login').send({ email: PRINCIPAL, password: 'nope-nope' });
    expect(r.status).toBe(401);
  });

  it('signs parents in by OTP and rejects a wrong code', async () => {
    const r1 = await api().post('/api/auth/otp/request').send({ phone: '9876543210' });
    expect(r1.body.devCode).toMatch(/^\d{6}$/);
    const wrong = r1.body.devCode === '000000' ? '111111' : '000000';
    expect((await api().post('/api/auth/otp/verify').send({ phone: '9876543210', code: wrong })).status).toBe(401);
    const ok = await api().post('/api/auth/otp/verify').send({ phone: '9876543210', code: r1.body.devCode });
    expect(ok.status).toBe(200);
    expect(ok.body.user.roles).toEqual(['parent']);
    expect(ok.body.user.guardianId).toBeTruthy();
  });

  it('does not reveal whether a mobile number is registered', async () => {
    const r = await api().post('/api/auth/otp/request').send({ phone: '9000099999' });
    expect(r.status).toBe(200);
    expect(r.body.devCode).toBeUndefined();
  });

  it('rotates refresh tokens and refuses reuse', async () => {
    const r = await api().post('/api/auth/login').send({ email: ACCOUNTS, password: 'Password@123' });
    const r2 = await api().post('/api/auth/refresh').send({ refreshToken: r.body.refreshToken });
    expect(r2.status).toBe(200);
    const reuse = await api().post('/api/auth/refresh').send({ refreshToken: r.body.refreshToken });
    expect(reuse.status).toBe(401);
  });

  it('requires a token for the API', async () => {
    expect((await api().get('/api/dashboard')).status).toBe(401);
  });
});

describe('role-based access', () => {
  it('teachers cannot see fee totals or payroll', async () => {
    const t = as(await login(PRIYA));
    expect((await t.get('/api/fees/summary')).status).toBe(403);
    expect((await t.get('/api/hr/payroll')).status).toBe(403);
  });

  it('accountants cannot edit admissions', async () => {
    const a = as(await login(ACCOUNTS));
    expect((await a.post('/api/r/enquiries', { childName: 'X Y' })).status).toBe(403);
  });

  it('parents cannot use staff endpoints', async () => {
    const p = as(await parentLogin());
    expect((await p.get('/api/r/students')).status).toBe(403);
    expect((await p.get('/api/students')).status).toBe(403);
    expect((await p.get('/api/r/sections/options')).status).toBe(403);
  });

  it('only a Super Admin can grant Super Admin', async () => {
    const pr = as(await login(PRINCIPAL));
    expect((await pr.post('/api/r/users', { name: 'Evil', email: 'evil@x.com', roles: ['super_admin'] })).status).toBe(403);
    const ad = as(await login(ADMIN));
    const ok = await ad.post('/api/r/users', { name: 'Deputy', email: 'deputy@greenfield.school', roles: ['principal'] });
    expect(ok.status).toBe(201);
    expect(ok.body.passwordHash).toBeUndefined();
  });

  it('writes an audit trail', async () => {
    const ad = as(await login(ADMIN));
    const r = await ad.get('/api/setup/audit?limit=5');
    expect(r.status).toBe(200);
    expect(r.body.some((x: { entity: string }) => x.entity === 'users')).toBe(true);
  });
});

describe('generic records and multi-school isolation', () => {
  it('validates input with friendly errors', async () => {
    const ad = as(await login(ADMIN));
    const r = await ad.post('/api/r/periods', { number: 9, startTime: '15:00', endTime: '14:00' });
    expect(r.status).toBe(400);
    const bad = await ad.post('/api/r/subjects', {});
    expect(bad.status).toBe(400);
    expect(bad.body.details.fieldErrors.name).toBeTruthy();
  });

  it('creates, lists, updates and deletes a record', async () => {
    const ad = as(await login(ADMIN));
    const c = await ad.post('/api/r/subjects', { name: 'Sanskrit', code: 'SAN' });
    expect(c.status).toBe(201);
    const l = await ad.get('/api/r/subjects?q=sansk');
    expect(l.body.items.map((x: { name: string }) => x.name)).toContain('Sanskrit');
    expect((await ad.patch(`/api/r/subjects/${c.body.id}`, { code: 'SKT' })).body.code).toBe('SKT');
    expect((await ad.delete(`/api/r/subjects/${c.body.id}`)).status).toBe(204);
  });

  it("cannot read another school's records", async () => {
    const { db, schema } = await import('../src/db');
    const bcrypt = (await import('bcryptjs')).default;
    const [other] = await db.insert(schema.schools).values({ name: 'Other School', code: 'OTH' }).returning();
    const [subj] = await db.insert(schema.subjects).values({ schoolId: other!.id, name: 'Secret' }).returning();
    await db.insert(schema.users).values({ schoolId: other!.id, name: 'Other admin', email: 'admin@other.school', roles: ['super_admin'], passwordHash: await bcrypt.hash('Password@123', 4) });
    const ad = as(await login(ADMIN));
    expect((await ad.get(`/api/r/subjects/${subj!.id}`)).status).toBe(404);
    expect((await ad.patch(`/api/r/subjects/${subj!.id}`, { name: 'Hacked' })).status).toBe(404);
    const otherAdmin = as(await login('admin@other.school'));
    const list = await otherAdmin.get('/api/r/students');
    expect(list.body.total).toBe(0);
  });
});
