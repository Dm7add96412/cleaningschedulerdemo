import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { pool } from '../src/db/client';
import { makeEmployee, resetDb } from './helpers';

const PASSWORD = 'Employee123!';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);
const ANNA = 'anna@cleaning.demo';
const MIKKO = 'mikko@cleaning.demo';

beforeEach(async () => {
  await resetDb();
  await makeEmployee('Anna Korhonen', { email: ANNA, passwordHash });
  await makeEmployee('Mikko Virtanen', { email: MIKKO, passwordHash });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
afterAll(() => pool.end());

const attempt = (app: Express, email: string, password = 'wrong-password', from?: string) => {
  const req = request(app).post('/api/auth/login');
  if (from) req.set('X-Forwarded-For', from);
  return req.send({ email, password });
};

/** Makes failed attempts one after another and returns their statuses. */
async function fail(app: Express, times: number, email: string | ((i: number) => string), from?: string) {
  const statuses: number[] = [];
  for (let i = 0; i < times; i++) {
    statuses.push((await attempt(app, typeof email === 'string' ? email : email(i), 'wrong', from)).status);
  }
  return statuses;
}

describe('login limit per account', () => {
  it('blocks the sixth attempt after five failures, even with the right password', async () => {
    const app = createApp();
    expect(await fail(app, 5, ANNA)).toEqual([401, 401, 401, 401, 401]);

    const res = await attempt(app, ANNA, PASSWORD);

    expect(res.status).toBe(429);
    expect(res.body).toEqual({
      error: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many failed login attempts. Try again in 15 minutes.' },
    });
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('cannot be avoided by changing the letter case or adding spaces', async () => {
    const app = createApp();
    await fail(app, 5, (i) => (i % 2 ? ' ANNA@Cleaning.Demo ' : ANNA));
    expect((await attempt(app, 'Anna@cleaning.demo', PASSWORD)).status).toBe(429);
  });

  it('does not block other accounts', async () => {
    const app = createApp();
    await fail(app, 6, ANNA);
    expect((await attempt(app, MIKKO, PASSWORD)).status).toBe(200);
  });

  it('limits an email that has no account in the same way, so it reveals nothing', async () => {
    const app = createApp();
    expect(await fail(app, 6, 'nobody@cleaning.demo')).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it('does not count successful logins', async () => {
    const app = createApp();
    for (let i = 0; i < 8; i++) expect((await attempt(app, ANNA, PASSWORD)).status).toBe(200);
    expect(await fail(app, 5, ANNA)).toEqual([401, 401, 401, 401, 401]);
  });

  it('lets no more than five guesses through when they arrive at the same moment', async () => {
    const app = createApp();
    const results = await Promise.all(Array.from({ length: 12 }, () => attempt(app, ANNA)));
    expect(results.filter((r) => r.status === 401)).toHaveLength(5);
    expect(results.filter((r) => r.status === 429)).toHaveLength(7);
  });

  it('allows attempts again after 15 minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-01T12:00:00Z');
    const app = createApp();
    await fail(app, 5, ANNA);

    vi.setSystemTime('2026-12-01T12:14:00Z');
    const early = await attempt(app, ANNA, PASSWORD);
    expect(early.status).toBe(429);
    expect(early.body.error.message).toBe('Too many failed login attempts. Try again in 1 minute.');

    vi.setSystemTime('2026-12-01T12:15:01Z');
    expect((await attempt(app, ANNA, PASSWORD)).status).toBe(200);
  });

  it('leaves the rest of the API usable', async () => {
    const app = createApp();
    await fail(app, 6, ANNA);
    expect((await request(app).get('/api/health')).status).toBe(200);
  });
});

describe('login limit per address', () => {
  it('stops guessing spread over many accounts after 20 failures', async () => {
    const app = createApp();
    const statuses = await fail(app, 20, (i) => `person${i}@cleaning.demo`);
    expect(statuses.every((s) => s === 401)).toBe(true);

    expect((await attempt(app, ANNA, PASSWORD)).status).toBe(429);
  });

  it('does not use up the address limit with attempts that were already blocked', async () => {
    const app = createApp();
    await fail(app, 30, ANNA);
    expect((await attempt(app, MIKKO, PASSWORD)).status).toBe(200);
  });
});

describe('behind the web proxy', () => {
  it("counts each visitor's address separately when the proxy is trusted", async () => {
    vi.stubEnv('TRUST_PROXY', '1');
    const app = createApp();
    await fail(app, 5, ANNA, '203.0.113.1');

    expect((await attempt(app, ANNA, PASSWORD, '203.0.113.1')).status).toBe(429);
    expect((await attempt(app, ANNA, PASSWORD, '203.0.113.2')).status).toBe(200);
  });

  it('ignores a forged address when there is no trusted proxy', async () => {
    vi.stubEnv('TRUST_PROXY', '');
    const app = createApp();
    for (let i = 0; i < 5; i++) await attempt(app, ANNA, 'wrong', `203.0.113.${i}`);
    expect((await attempt(app, ANNA, PASSWORD, '203.0.113.99')).status).toBe(429);
  });
});
