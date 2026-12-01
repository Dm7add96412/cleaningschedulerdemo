import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { signToken, verifyToken } from '../src/auth/jwt';
import { requireAuth, requireRole } from '../src/auth/middleware';
import { config } from '../src/config';
import { db, pool } from '../src/db/client';
import { users } from '../src/db/schema';
import { errorHandler } from '../src/lib/errors';
import { loginAs, makeEmployee, resetDb } from './helpers';

const PASSWORD = 'Employee123!';
// A low cost keeps the tests fast; the cost is stored in the hash, so login works the same.
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

const makeAnna = () => makeEmployee('Anna Korhonen', { email: 'anna@cleaning.demo', passwordHash });

const login = (email: string, password: string) =>
  request(createApp()).post('/api/auth/login').send({ email, password });

const sessionCookie = (res: request.Response): string =>
  ([res.headers['set-cookie'] ?? []].flat() as string[]).find((c) => c.startsWith('session=')) ?? '';

beforeEach(resetDb);
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
afterAll(() => pool.end());

describe('POST /api/auth/login', () => {
  it('returns the user and sets a session cookie', async () => {
    const anna = await makeAnna();
    const res = await login('anna@cleaning.demo', PASSWORD);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: anna.id,
      name: 'Anna Korhonen',
      email: 'anna@cleaning.demo',
      role: 'employee',
      color: anna.color,
      maxWeeklyHours: 37.5,
    });
    expect(sessionCookie(res)).toMatch(/HttpOnly/);
    expect(sessionCookie(res)).toMatch(/SameSite=Lax/);
    expect(sessionCookie(res)).toMatch(/Path=\//);
  });

  it('only marks the cookie Secure in production', async () => {
    await makeAnna();
    vi.stubEnv('NODE_ENV', 'demo');
    expect(sessionCookie(await login('anna@cleaning.demo', PASSWORD))).not.toMatch(/Secure/);
    vi.stubEnv('NODE_ENV', 'production');
    expect(sessionCookie(await login('anna@cleaning.demo', PASSWORD))).toMatch(/Secure/);
  });

  it('accepts the email in any letter case, with surrounding spaces', async () => {
    await makeAnna();
    const res = await login('  Anna@Cleaning.Demo ', PASSWORD);
    expect(res.status).toBe(200);
  });

  it.each([
    ['a wrong password', 'anna@cleaning.demo', 'wrong-password'],
    ['an unknown email', 'nobody@cleaning.demo', PASSWORD],
  ])('rejects %s without saying which part was wrong', async (_label, email, password) => {
    await makeAnna();
    const res = await login(email, password);

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: { code: 'INVALID_CREDENTIALS', message: 'Wrong email or password' } });
    expect(sessionCookie(res)).toBe('');
  });

  it('rejects a request without a password', async () => {
    const res = await request(createApp()).post('/api/auth/login').send({ email: 'anna@cleaning.demo' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('session', () => {
  it('rejects /me without a cookie', async () => {
    const res = await request(createApp()).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects a forged cookie', async () => {
    const anna = await makeAnna();
    const forged = jwt.sign({ sub: String(anna.id) }, 'not-the-secret');
    const res = await request(createApp()).get('/api/auth/me').set('Cookie', `session=${forged}`);
    expect(res.status).toBe(401);
  });

  it('returns the logged-in user from /me, never the password hash', async () => {
    await makeAnna();
    const app = createApp();
    const agent = await loginAs(app, 'anna@cleaning.demo', PASSWORD);
    const res = await agent.get('/api/auth/me');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Anna Korhonen', role: 'employee' });
    expect(res.body).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(res.body)).not.toContain(passwordHash);
  });

  it('ends the session on logout', async () => {
    await makeAnna();
    const agent = await loginAs(createApp(), 'anna@cleaning.demo', PASSWORD);

    expect((await agent.post('/api/auth/logout')).status).toBe(204);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('rejects the session of a user who no longer exists', async () => {
    await makeAnna();
    const agent = await loginAs(createApp(), 'anna@cleaning.demo', PASSWORD);
    await db.delete(users);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('fails loudly when loginAs gets bad credentials', async () => {
    await expect(loginAs(createApp(), 'nobody@cleaning.demo', PASSWORD)).rejects.toThrow(/401/);
  });
});

describe('tokens', () => {
  it('round-trips a user id', () => {
    expect(verifyToken(signToken(42))).toEqual({ userId: 42 });
  });

  it('rejects garbage and unsigned tokens', () => {
    expect(verifyToken('garbage')).toBeNull();
    expect(verifyToken(jwt.sign({ sub: '42' }, '', { algorithm: 'none' }))).toBeNull();
  });

  it('rejects a correctly signed token without a numeric user id', () => {
    expect(verifyToken(jwt.sign({ sub: 'anna' }, config.jwtSecret))).toBeNull();
  });

  it('expires tokens after 7 days', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-01T12:00:00Z');
    const token = signToken(42);

    vi.setSystemTime('2026-12-08T11:59:00Z');
    expect(verifyToken(token)).toEqual({ userId: 42 });
    vi.setSystemTime('2026-12-08T12:01:00Z');
    expect(verifyToken(token)).toBeNull();
  });
});

describe('requireRole', () => {
  const managerOnlyApp = () => {
    const app = express();
    app.use(cookieParser());
    app.get('/manager-only', requireAuth, requireRole('manager'), (_req, res) => {
      res.sendStatus(204);
    });
    app.use(errorHandler);
    return app;
  };
  const getAs = (userId: number) =>
    request(managerOnlyApp()).get('/manager-only').set('Cookie', `session=${signToken(userId)}`);

  it('lets a manager through', async () => {
    const manager = await makeEmployee('Tiina Lehtonen', { role: 'manager', maxWeeklyHours: null });
    expect((await getAs(manager.id)).status).toBe(204);
  });

  it('forbids an employee', async () => {
    const anna = await makeAnna();
    const res = await getAs(anna.id);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});
