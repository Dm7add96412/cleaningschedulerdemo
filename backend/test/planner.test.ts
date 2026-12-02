import bcrypt from 'bcryptjs';
import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { PlannerPeriodsDto, PlannerPreviewDto } from '@shared/dto';
import { createApp } from '../src/app';
import { db, pool } from '../src/db/client';
import { assignments, shifts } from '../src/db/schema';
import { isoWeekBounds } from '../src/lib/dates';
import { ensureShifts } from '../src/services/shifts';
import { assign, loginAs, makeEmployee, makeLocation, makeShift, makeSlot, resetDb } from './helpers';

const PASSWORD = 'Test123!';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

// A Wednesday in week 50: the next week is week 51, 14–20 December.
const app = createApp({ today: () => '2026-12-09' });

let manager: Awaited<ReturnType<typeof loginAs>>;

beforeEach(async () => {
  await resetDb();
  await makeEmployee('Tiina Lehtonen', { email: 'manager@test.demo', role: 'manager', maxWeeklyHours: null, passwordHash });
  manager = await loginAs(app, 'manager@test.demo', PASSWORD);
});
afterAll(() => pool.end());

/** A location cleaned every morning, so that every day has one shift. */
async function everyMorning() {
  const hall = await makeLocation('Hall');
  for (let weekday = 1; weekday <= 7; weekday++) await makeSlot(hall.id, weekday, '06:00', '09:00', 1);
  return hall;
}

/** Puts someone on the shift of that date, so that its week and month are no longer empty. */
async function staff(date: string) {
  await ensureShifts(date, date);
  const [shift] = await db.select().from(shifts).where(and(eq(shifts.date, date)));
  const ann = await makeEmployee(`Ann ${date}`);
  await assign(shift!.id, ann.id);
}

async function periods(): Promise<PlannerPeriodsDto> {
  const res = await manager.get('/api/planner/periods');
  expect(res.status).toBe(200);
  return res.body as PlannerPeriodsDto;
}

describe('GET /api/planner/periods', () => {
  it('lists the empty weeks among the next 8 and the empty months among the next 3', async () => {
    await everyMorning();
    await staff('2026-12-15'); // week 51
    await staff('2027-02-10'); // February

    const result = await periods();

    expect(result.weeks.map((w) => w.from)).toEqual([
      '2026-12-21',
      '2026-12-28',
      '2027-01-04',
      '2027-01-11',
      '2027-01-18',
      '2027-01-25',
      // 1–7 February is empty; the week of 10 February is not, and is past the eighth anyway.
      '2027-02-01',
    ]);
    expect(result.weeks[0]).toEqual({ from: '2026-12-21', to: '2026-12-27' });
    // December has begun, so it is not offered; February has someone.
    expect(result.months).toEqual([
      { from: '2027-01-01', to: '2027-01-31' },
      { from: '2027-03-01', to: '2027-03-31' },
    ]);
  });

  it('warns while next week has nobody planned', async () => {
    await everyMorning();
    expect((await periods()).nextWeekEmpty).toEqual({ from: '2026-12-14', to: '2026-12-20' });

    await staff('2026-12-18');
    expect((await periods()).nextWeekEmpty).toBeNull();
  });

  it('does not warn about, or offer, weeks without any shifts', async () => {
    expect(await periods()).toEqual({ weeks: [], months: [], nextWeekEmpty: null });
  });
});

describe('POST /api/planner/preview', () => {
  const WEEK_51 = { from: '2026-12-14', to: '2026-12-20' };
  const JANUARY = { from: '2027-01-01', to: '2027-01-31' };
  // About 11 km apart: a 63-minute ride.
  const NEAR = { latitude: 65, longitude: 25.5 };
  const FAR = { latitude: 65.1, longitude: 25.5 };

  async function preview(body: object): Promise<PlannerPreviewDto> {
    const res = await manager.post('/api/planner/preview').send(body);
    expect(res.status).toBe(200);
    return res.body as PlannerPreviewDto;
  }
  const names = (p: PlannerPreviewDto) => p.places.map((place) => place.proposed?.name ?? null);
  const dateOf = async (shiftId: number) => (await db.select().from(shifts).where(eq(shifts.id, shiftId)))[0]!.date;

  it('gives more to whoever worked less in the previous week', async () => {
    const hall = await makeLocation('Hall');
    const ann = await makeEmployee('Ann');
    const ben = await makeEmployee('Ben');
    // Ann's 6 h last Monday. Its contract also makes a 6 h shift on Monday 14.12.
    await assign((await makeShift(hall.id, '2026-12-07', '06:00', '12:00')).id, ann.id);
    await makeShift(hall.id, '2026-12-15', '06:00', '09:00');
    await makeShift(hall.id, '2026-12-16', '06:00', '09:00');

    const result = await preview(WEEK_51);

    expect(result.previousHours).toEqual(
      expect.arrayContaining([
        { employeeId: ann.id, hours: 6 },
        { employeeId: ben.id, hours: 0 },
      ]),
    );
    // Monday: Ben 0 h < Ann 6 h. Tuesday: 6 h each, Ann has worked there. Wednesday: Ben 6 h < Ann 9 h.
    expect(names(result)).toEqual(['Ben', 'Ann', 'Ben']);
    // The running totals the planner ranked by.
    expect(result.places[1]!.proposed!.weekHours).toBe(6);
    expect(result.places[1]!.alternatives.map((a) => [a.name, a.weekHours])).toEqual([['Ben', 6]]);
  });

  it('prefers someone without a tight trip over fewer hours', async () => {
    const near = await makeLocation('Near', NEAR);
    const far = await makeLocation('Far', FAR);
    await makeEmployee('Ann');
    const ben = await makeEmployee('Ben');
    // Ben's 10 h last Thursday; its contract also makes a shift on Thursday 17.12.
    await assign((await makeShift(far.id, '2026-12-10', '08:00', '18:00')).id, ben.id);
    await makeShift(far.id, '2026-12-14', '15:00', '17:00');
    await makeShift(near.id, '2026-12-14', '17:00', '19:00');

    const result = await preview(WEEK_51);

    // Ann takes Far 15–17 on fewer hours; for Near 17–19 straight after, she would have a tight trip.
    expect(names(result).slice(0, 2)).toEqual(['Ann', 'Ben']);
  });

  it("never goes over anyone's weekly limit in a month", async () => {
    const hall = await makeLocation('Hall');
    const ann = await makeEmployee('Ann', { maxWeeklyHours: 3 });
    await makeEmployee('Ben');
    for (const date of ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07']) {
      await makeShift(hall.id, date, '06:00', '09:00');
    }

    const result = await preview(JANUARY);

    const annDates = await Promise.all(
      result.places.filter((p) => p.proposed?.employeeId === ann.id).map((p) => dateOf(p.shiftId)),
    );
    const perWeek = new Map<string, number>();
    for (const date of annDates) {
      const monday = isoWeekBounds(date).start;
      perWeek.set(monday, (perWeek.get(monday) ?? 0) + 1);
    }
    expect([...perWeek.values()].every((n) => n === 1)).toBe(true);
    expect(perWeek.size).toBeGreaterThan(1);
  });

  it("plans only the month's own days", async () => {
    const hall = await makeLocation('Hall');
    await makeEmployee('Ann');
    for (let weekday = 1; weekday <= 7; weekday++) await makeSlot(hall.id, weekday, '06:00', '07:00', 1);

    const result = await preview(JANUARY);

    const dates = await Promise.all(result.places.map((p) => dateOf(p.shiftId)));
    expect(dates).toHaveLength(31);
    expect(dates.every((d) => d >= '2027-01-01' && d <= '2027-01-31')).toBe(true);
  });

  it('saves nothing', async () => {
    const hall = await makeLocation('Hall');
    await makeEmployee('Ann');
    await makeShift(hall.id, '2026-12-14', '06:00', '09:00');
    await preview(WEEK_51);
    expect(await db.select().from(assignments)).toEqual([]);
  });

  it('refuses a period that already has someone, or has begun', async () => {
    const hall = await makeLocation('Hall');
    const ann = await makeEmployee('Ann');
    await assign((await makeShift(hall.id, '2026-12-15', '06:00', '09:00')).id, ann.id);

    const taken = await manager.post('/api/planner/preview').send(WEEK_51);
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('PERIOD_NOT_EMPTY');

    const begun = await manager.post('/api/planner/preview').send({ from: '2026-12-07', to: '2026-12-13' });
    expect(begun.status).toBe(409);
    expect(begun.body.error.code).toBe('PERIOD_STARTED');
  });

  it('accepts only a whole week or a whole month', async () => {
    for (const body of [
      { from: '2026-12-15', to: '2026-12-21' },
      { from: '2027-01-01', to: '2027-01-30' },
      { from: '2027-01-04' },
    ]) {
      expect((await manager.post('/api/planner/preview').send(body)).status).toBe(400);
    }
  });
});

describe('access', () => {
  const endpoints = [
    ['get', '/api/planner/periods'],
    ['post', '/api/planner/preview'],
  ] as const;

  it.each(endpoints)('forbids an employee to %s %s', async (method, url) => {
    await makeEmployee('Ann', { email: 'ann@test.demo', passwordHash });
    const ann = await loginAs(app, 'ann@test.demo', PASSWORD);
    expect((await ann[method](url)).status).toBe(403);
  });

  it.each(endpoints)('requires a login to %s %s', async (method, url) => {
    expect((await request(app)[method](url)).status).toBe(401);
  });
});
