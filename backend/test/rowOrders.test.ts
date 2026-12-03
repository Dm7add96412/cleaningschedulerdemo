import bcrypt from 'bcryptjs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool } from '../src/db/client';
import { loginAs, makeEmployee, resetDb } from './helpers';

const PASSWORD = 'Test123!';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);
const app = createApp();

let manager: Awaited<ReturnType<typeof loginAs>>;

beforeEach(async () => {
  await resetDb();
  await makeEmployee('Tiina Lehtonen', { email: 'manager@test.demo', role: 'manager', maxWeeklyHours: null, passwordHash });
  manager = await loginAs(app, 'manager@test.demo', PASSWORD);
});
afterAll(() => pool.end());

describe('/api/row-orders', () => {
  it('has no order until one is saved, then keeps each view’s order, replacing it when saved again', async () => {
    expect((await manager.get('/api/row-orders')).body).toEqual({ location: null, employee: null });

    expect((await manager.put('/api/row-orders/location').send({ ids: [3, 1, 2] })).status).toBe(204);
    await manager.put('/api/row-orders/employee').send({ ids: [5, 4] });
    await manager.put('/api/row-orders/location').send({ ids: [2, 3, 1] });

    expect((await manager.get('/api/row-orders')).body).toEqual({ location: [2, 3, 1], employee: [5, 4] });
  });

  it('forgets a view’s order on reset', async () => {
    await manager.put('/api/row-orders/location').send({ ids: [2, 1] });
    expect((await manager.delete('/api/row-orders/location')).status).toBe(204);
    expect((await manager.get('/api/row-orders')).body.location).toBeNull();
  });

  it('keeps each user’s order apart', async () => {
    await makeEmployee('Ann', { email: 'ann@test.demo', passwordHash });
    const ann = await loginAs(app, 'ann@test.demo', PASSWORD);
    await manager.put('/api/row-orders/employee').send({ ids: [2, 1] });

    expect((await ann.get('/api/row-orders')).body.employee).toBeNull();
  });

  it('refuses an unknown view and an order that is not ids', async () => {
    expect((await manager.put('/api/row-orders/month').send({ ids: [1] })).status).toBe(400);
    expect((await manager.put('/api/row-orders/location').send({ ids: ['a'] })).status).toBe(400);
  });

  it('needs a login', async () => {
    const { default: request } = await import('supertest');
    expect((await request(app).get('/api/row-orders')).status).toBe(401);
  });
});
