import bcrypt from 'bcryptjs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { db, pool } from '../src/db/client';
import { assignments } from '../src/db/schema';
import { assign, loginAs, makeEmployee, makeLocation, makeShift, resetDb } from './helpers';

const PASSWORD = 'Test123!';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

// A Wednesday: Monday 7.12 and Tuesday 8.12 have passed.
const app = createApp({ today: () => '2026-12-09' });
const WEEK = { from: '2026-12-07', to: '2026-12-13' };

let manager: Awaited<ReturnType<typeof loginAs>>;

beforeEach(async () => {
  await resetDb();
  await makeEmployee('Tiina Lehtonen', { email: 'manager@test.demo', role: 'manager', maxWeeklyHours: null, passwordHash });
  manager = await loginAs(app, 'manager@test.demo', PASSWORD);
});
afterAll(() => pool.end());

const remaining = async () => (await db.select().from(assignments)).map((a) => a.id).sort((a, b) => a - b);

describe('POST /api/assignments/clear', () => {
  it('takes everyone off the shifts from today on, leaving days that have passed', async () => {
    const hall = await makeLocation('City Hall');
    const ann = await makeEmployee('Ann');
    const ben = await makeEmployee('Ben');
    const past = await assign((await makeShift(hall.id, '2026-12-08', '06:00', '08:00')).id, ann.id);
    const both = await makeShift(hall.id, '2026-12-09', '06:00', '08:00', 2);
    await assign(both.id, ann.id);
    await assign(both.id, ben.id);
    await assign((await makeShift(hall.id, '2026-12-13', '06:00', '08:00')).id, ben.id);
    const nextWeek = await assign((await makeShift(hall.id, '2026-12-14', '06:00', '08:00')).id, ann.id);

    const res = await manager.post('/api/assignments/clear').send(WEEK);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ clearedShifts: 2 });
    expect(await remaining()).toEqual([past.id, nextWeek.id]);
  });

  it('keeps to one location and to the chosen people when asked', async () => {
    const hall = await makeLocation('City Hall');
    const mall = await makeLocation('Valkea');
    const ann = await makeEmployee('Ann');
    const ben = await makeEmployee('Ben');
    const shift = await makeShift(hall.id, '2026-12-10', '06:00', '08:00', 2);
    await assign(shift.id, ann.id);
    const bens = await assign(shift.id, ben.id);
    const elsewhere = await assign((await makeShift(mall.id, '2026-12-10', '09:00', '10:00')).id, ann.id);

    const res = await manager
      .post('/api/assignments/clear')
      .send({ ...WEEK, locationId: hall.id, employeeIds: [ann.id] });

    expect(res.body).toEqual({ clearedShifts: 1 });
    expect(await remaining()).toEqual([bens.id, elsewhere.id].sort((a, b) => a - b));
  });

  it('keeps to the chosen locations', async () => {
    const hall = await makeLocation('City Hall');
    const mall = await makeLocation('Valkea');
    const depot = await makeLocation('Depot');
    const ann = await makeEmployee('Ann');
    await assign((await makeShift(hall.id, '2026-12-10', '06:00', '07:00')).id, ann.id);
    await assign((await makeShift(mall.id, '2026-12-10', '08:00', '09:00')).id, ann.id);
    const kept = await assign((await makeShift(depot.id, '2026-12-10', '10:00', '11:00')).id, ann.id);

    const res = await manager.post('/api/assignments/clear').send({ ...WEEK, locationIds: [hall.id, mall.id] });

    expect(res.body).toEqual({ clearedShifts: 2 });
    expect(await remaining()).toEqual([kept.id]);
  });

  it('refuses a range longer than six weeks', async () => {
    const res = await manager.post('/api/assignments/clear').send({ from: '2026-12-01', to: '2027-02-01' });
    expect(res.status).toBe(400);
  });

  it('is for managers only', async () => {
    await makeEmployee('Ann', { email: 'ann@test.demo', passwordHash });
    const ann = await loginAs(app, 'ann@test.demo', PASSWORD);
    expect((await ann.post('/api/assignments/clear').send(WEEK)).status).toBe(403);
  });
});
