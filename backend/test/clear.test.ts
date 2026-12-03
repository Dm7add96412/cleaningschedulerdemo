import bcrypt from 'bcryptjs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { db, pool } from '../src/db/client';
import { assignments } from '../src/db/schema';
import { timeInHelsinki } from '../src/lib/today';
import { assign, loginAs, makeEmployee, makeLocation, makeShift, resetDb } from './helpers';

const PASSWORD = 'Test123!';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

// Wednesday 9.12 at noon: Tuesday has passed, and today's morning shifts have started.
const app = createApp({ today: () => '2026-12-09', time: () => '12:00' });

let manager: Awaited<ReturnType<typeof loginAs>>;

beforeEach(async () => {
  await resetDb();
  await makeEmployee('Tiina Lehtonen', { email: 'manager@test.demo', role: 'manager', maxWeeklyHours: null, passwordHash });
  manager = await loginAs(app, 'manager@test.demo', PASSWORD);
});
afterAll(() => pool.end());

const remaining = async () => (await db.select().from(assignments)).map((a) => a.id).sort((a, b) => a - b);
const clear = (body: object) => manager.post('/api/assignments/clear').send(body);

describe('POST /api/assignments/clear', () => {
  it('takes everyone off the given shifts, keeping those that have started', async () => {
    const hall = await makeLocation('City Hall');
    const ann = await makeEmployee('Ann');
    const ben = await makeEmployee('Ben');
    const yesterday = await makeShift(hall.id, '2026-12-08', '18:00', '20:00');
    const thisMorning = await makeShift(hall.id, '2026-12-09', '06:00', '08:00');
    const tonight = await makeShift(hall.id, '2026-12-09', '18:00', '20:00', 2);
    const later = await makeShift(hall.id, '2026-12-13', '06:00', '08:00');
    const notAsked = await makeShift(hall.id, '2026-12-14', '06:00', '08:00');
    const kept = [await assign(yesterday.id, ann.id), await assign(thisMorning.id, ann.id), await assign(notAsked.id, ann.id)];
    await assign(tonight.id, ann.id);
    await assign(tonight.id, ben.id);
    await assign(later.id, ben.id);

    const res = await clear({ shiftIds: [yesterday.id, thisMorning.id, tonight.id, later.id] });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ clearedShifts: 2 });
    expect(await remaining()).toEqual(kept.map((a) => a.id));
  });

  it('takes only the chosen people off when asked', async () => {
    const hall = await makeLocation('City Hall');
    const ann = await makeEmployee('Ann');
    const ben = await makeEmployee('Ben');
    const shift = await makeShift(hall.id, '2026-12-10', '06:00', '08:00', 2);
    await assign(shift.id, ann.id);
    const bens = await assign(shift.id, ben.id);

    const res = await clear({ shiftIds: [shift.id], employeeIds: [ann.id] });

    expect(res.body).toEqual({ clearedShifts: 1 });
    expect(await remaining()).toEqual([bens.id]);
  });

  it('refuses a request without shifts', async () => {
    expect((await clear({ shiftIds: [] })).status).toBe(400);
    expect((await clear({ from: '2026-12-07', to: '2026-12-13' })).status).toBe(400);
  });

  it('is for managers only', async () => {
    await makeEmployee('Ann', { email: 'ann@test.demo', passwordHash });
    const ann = await loginAs(app, 'ann@test.demo', PASSWORD);
    expect((await ann.post('/api/assignments/clear').send({ shiftIds: [1] })).status).toBe(403);
  });
});

describe('timeInHelsinki', () => {
  it('gives the Finnish wall-clock time', () => {
    // 10:30 UTC in December is 12:30 in Finland.
    expect(timeInHelsinki(new Date('2026-12-09T10:30:00Z'))).toBe('12:30');
  });
});
