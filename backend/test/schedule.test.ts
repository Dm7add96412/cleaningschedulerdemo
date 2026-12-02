import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { ScheduleDto } from '@shared/dto';
import { createApp } from '../src/app';
import { db, pool } from '../src/db/client';
import { absences, assignments, shifts } from '../src/db/schema';
import { ensureShifts } from '../src/services/shifts';
import { assign, loginAs, makeEmployee, makeLocation, makeShift, makeSlot, resetDb } from './helpers';

const PASSWORD = 'Test123!';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

const app = createApp();

const makeManager = () =>
  makeEmployee('Tiina Lehtonen', {
    email: 'manager@test.demo',
    role: 'manager',
    maxWeeklyHours: null,
    passwordHash,
  });

async function asManager() {
  await makeManager();
  return loginAs(app, 'manager@test.demo', PASSWORD);
}

beforeEach(resetDb);
afterAll(() => pool.end());

describe('ensureShifts', () => {
  it('creates one shift per matching weekday, copying the slot details', async () => {
    const location = await makeLocation('City Hall');
    const slot = await makeSlot(location.id, 7, '08:00', '11:00', 2);

    await ensureShifts('2026-12-01', '2026-12-13');

    const rows = await db.select().from(shifts).orderBy(shifts.date);
    expect(rows.map((s) => s.date)).toEqual(['2026-12-06', '2026-12-13']);
    expect(rows[0]).toMatchObject({
      locationId: location.id,
      contractSlotId: slot.id,
      startTime: '08:00',
      endTime: '11:00',
      requiredStaff: 2,
    });
  });

  it('does nothing when no contract slot falls in the range', async () => {
    const location = await makeLocation('City Hall');
    await makeSlot(location.id, 7, '08:00', '11:00', 1);

    await ensureShifts('2026-11-30', '2026-12-05');

    expect(await db.select().from(shifts)).toEqual([]);
  });

  it('can run concurrently without creating duplicates', async () => {
    const location = await makeLocation('City Hall');
    await makeSlot(location.id, 1, '06:00', '08:30', 1);

    await Promise.all(Array.from({ length: 5 }, () => ensureShifts('2026-11-30', '2026-12-13')));

    expect(await db.select().from(shifts)).toHaveLength(2);
  });
});

describe('GET /api/schedule', () => {
  it('generates the shifts in the range, once', async () => {
    const location = await makeLocation('City Hall');
    await makeSlot(location.id, 1, '06:00', '08:30', 1);
    const manager = await asManager();
    const url = '/api/schedule?from=2026-11-30&to=2026-12-13';

    const first = await manager.get(url);
    const second = await manager.get(url);

    expect(first.status).toBe(200);
    expect(first.body).toEqual({
      from: '2026-11-30',
      to: '2026-12-13',
      shifts: ['2026-11-30', '2026-12-07'].map((date) => ({
        id: expect.any(Number),
        locationId: location.id,
        date,
        startTime: '06:00',
        endTime: '08:30',
        requiredStaff: 1,
        assignments: [],
      })),
      absences: [],
      travelWarnings: [],
    });
    expect(second.body).toEqual(first.body);
  });

  it('orders shifts by date, start time and location, with their assignments', async () => {
    const hall = await makeLocation('City Hall');
    const valkea = await makeLocation('Valkea');
    await makeSlot(valkea.id, 2, '06:00', '09:00', 2);
    await makeSlot(hall.id, 2, '07:00', '08:00', 1);
    await makeSlot(hall.id, 2, '06:00', '07:00', 1);
    await makeSlot(hall.id, 1, '17:00', '18:00', 1);
    const anna = await makeEmployee('Anna Korhonen');
    await ensureShifts('2026-11-30', '2026-12-01');
    const [valkeaShift] = (await db.select().from(shifts).orderBy(shifts.id)).filter(
      (s) => s.locationId === valkea.id,
    );
    const [assignment] = await db
      .insert(assignments)
      .values({ shiftId: valkeaShift!.id, employeeId: anna.id })
      .returning();
    const manager = await asManager();

    const res = await manager.get('/api/schedule?from=2026-11-30&to=2026-12-01');

    const body = res.body as ScheduleDto;
    expect(body.shifts.map((s) => [s.date, s.startTime, s.locationId])).toEqual([
      ['2026-11-30', '17:00', hall.id],
      ['2026-12-01', '06:00', hall.id],
      ['2026-12-01', '06:00', valkea.id],
      ['2026-12-01', '07:00', hall.id],
    ]);
    expect(body.shifts[2]!.assignments).toEqual([
      { id: assignment!.id, shiftId: valkeaShift!.id, employeeId: anna.id },
    ]);
    expect(body.shifts[0]!.assignments).toEqual([]);
  });

  // Review Focus 4.
  it('includes absences that only partly overlap the range, and excludes those outside it', async () => {
    const anna = await makeEmployee('Anna Korhonen');
    const absence = (startDate: string, endDate: string) => ({
      employeeId: anna.id,
      type: 'holiday' as const,
      startDate,
      endDate,
    });
    await db.insert(absences).values([
      absence('2026-12-06', '2026-12-09'), // starts on the last day
      absence('2026-11-25', '2026-11-30'), // ends on the first day
      absence('2026-11-01', '2026-12-31'), // surrounds the whole range
      absence('2026-12-07', '2026-12-08'), // just after
      absence('2026-11-28', '2026-11-29'), // just before
    ]);
    const manager = await asManager();

    const res = await manager.get('/api/schedule?from=2026-11-30&to=2026-12-06');

    expect((res.body as ScheduleDto).absences.map((a) => a.startDate)).toEqual([
      '2026-11-01',
      '2026-11-25',
      '2026-12-06',
    ]);
  });

  describe('absence privacy', () => {
    async function seedTwoAbsences() {
      const anna = await makeEmployee('Anna Korhonen', { email: 'anna@test.demo', passwordHash });
      const mikko = await makeEmployee('Mikko Virtanen');
      await db.insert(absences).values([
        { employeeId: anna.id, type: 'sick', startDate: '2026-12-01', endDate: '2026-12-02', note: 'Flu' },
        { employeeId: mikko.id, type: 'holiday', startDate: '2026-12-02', endDate: '2026-12-03', note: 'Lapland' },
      ]);
      return { anna, mikko };
    }
    const url = '/api/schedule?from=2026-11-30&to=2026-12-06';

    it('shows employees their own absence, but hides the type and note of colleagues', async () => {
      const { anna, mikko } = await seedTwoAbsences();
      const agent = await loginAs(app, 'anna@test.demo', PASSWORD);

      const res = await agent.get(url);

      expect((res.body as ScheduleDto).absences).toMatchObject([
        { employeeId: anna.id, type: 'sick', note: 'Flu' },
        { employeeId: mikko.id, type: 'absent', note: null },
      ]);
      expect(res.text).not.toContain('Lapland');
      expect(res.text).not.toContain('holiday');
    });

    it('shows the manager every type and note', async () => {
      const { anna, mikko } = await seedTwoAbsences();
      const manager = await asManager();

      const res = await manager.get(url);

      expect((res.body as ScheduleDto).absences).toEqual([
        {
          id: expect.any(Number),
          employeeId: anna.id,
          type: 'sick',
          startDate: '2026-12-01',
          endDate: '2026-12-02',
          note: 'Flu',
        },
        {
          id: expect.any(Number),
          employeeId: mikko.id,
          type: 'holiday',
          startDate: '2026-12-02',
          endDate: '2026-12-03',
          note: 'Lapland',
        },
      ]);
    });
  });

  describe('travel warnings', () => {
    /** Anna works 15–17 at A and 17–19 at B, about 11 km north: a 63-minute ride with no gap. */
    async function seedTightTrip() {
      const a = await makeLocation('A', { latitude: 65, longitude: 25.5 });
      const b = await makeLocation('B', { latitude: 65.1, longitude: 25.5 });
      const anna = await makeEmployee('Anna', { email: 'anna@test.demo', passwordHash });
      const first = await makeShift(a.id, '2026-12-09', '15:00', '17:00');
      const second = await makeShift(b.id, '2026-12-09', '17:00', '19:00');
      await assign(first.id, anna.id);
      await assign(second.id, anna.id);
      return { anna, first, second };
    }

    it("tells the manager about tight bike trips between someone's shifts", async () => {
      const manager = await asManager();
      const { anna, first, second } = await seedTightTrip();

      const res = await manager.get('/api/schedule?from=2026-12-07&to=2026-12-13');

      expect((res.body as ScheduleDto).travelWarnings).toEqual([
        {
          employeeId: anna.id,
          fromShiftId: first.id,
          toShiftId: second.id,
          neededMinutes: 63,
          gapMinutes: 0,
          message: 'Tight trip: A → B, ~63 min by bike, 0 min between',
        },
      ]);
    });

    it('tells employees nothing about travel', async () => {
      await seedTightTrip();
      const agent = await loginAs(app, 'anna@test.demo', PASSWORD);

      const res = await agent.get('/api/schedule?from=2026-12-07&to=2026-12-13');

      expect((res.body as ScheduleDto).travelWarnings).toEqual([]);
    });
  });

  it('accepts a range of exactly 6 weeks', async () => {
    const manager = await asManager();
    const res = await manager.get('/api/schedule?from=2026-11-30&to=2027-01-10');
    expect(res.status).toBe(200);
  });

  it.each([
    ['a 43-day range', 'from=2026-11-30&to=2027-01-11'],
    ['an end before the start', 'from=2026-12-02&to=2026-12-01'],
    ['a missing end date', 'from=2026-12-01'],
    ['a date that does not exist', 'from=2026-02-30&to=2026-03-01'],
    ['a badly formatted date', 'from=1.12.2026&to=2026-12-02'],
  ])('rejects %s', async (_label, query) => {
    const manager = await asManager();
    const res = await manager.get(`/api/schedule?${query}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('catalog', () => {
  it('lists locations in the order they were created', async () => {
    const valkea = await makeLocation('Valkea');
    const hall = await makeLocation('City Hall');
    const manager = await asManager();

    const res = await manager.get('/api/locations');

    expect(res.body).toEqual([valkea, hall]);
  });

  it('lists only employees, sorted the Finnish way, without emails or password hashes', async () => {
    const aija = await makeEmployee('Äijä Laine');
    const ville = await makeEmployee('Ville Järvinen');
    await makeEmployee('Anna Korhonen', { email: 'anna@test.demo', passwordHash });
    await makeManager();
    const agent = await loginAs(app, 'anna@test.demo', PASSWORD);

    const res = await agent.get('/api/employees');

    expect(res.body.map((e: { name: string }) => e.name)).toEqual(['Anna Korhonen', ville.name, aija.name]);
    expect(res.body[1]).toEqual({ id: ville.id, name: ville.name, color: ville.color, maxWeeklyHours: 37.5 });
  });
});

describe('authentication', () => {
  it.each(['/api/schedule?from=2026-11-30&to=2026-12-06', '/api/locations', '/api/employees'])(
    'requires a login for %s',
    async (url) => {
      const res = await request(app).get(url);
      expect(res.status).toBe(401);
    },
  );
});

describe('GET /api/schedule/open-days', () => {
  it('lists the dates with a shift that still needs people, partly staffed ones included', async () => {
    const dated = createApp({ today: () => '2026-11-01' });
    await makeManager();
    const agent = await loginAs(dated, 'manager@test.demo', PASSWORD);
    const hall = await makeLocation('Hall');
    const ann = await makeEmployee('Ann');
    const ben = await makeEmployee('Ben');
    await makeShift(hall.id, '2026-12-01', '06:00', '09:00'); // nobody
    await assign((await makeShift(hall.id, '2026-12-02', '06:00', '09:00')).id, ann.id); // full
    await assign((await makeShift(hall.id, '2026-12-03', '06:00', '09:00', 2)).id, ann.id); // half
    const full = await makeShift(hall.id, '2026-12-04', '06:00', '09:00', 2);
    await assign(full.id, ann.id);
    await assign(full.id, ben.id);

    const res = await agent.get('/api/schedule/open-days?from=2026-12-01&to=2026-12-31');

    expect(res.status).toBe(200);
    // The contract slots behind those shifts also make them every week of the month.
    expect(res.body.dates.slice(0, 2)).toEqual(['2026-12-01', '2026-12-03']);
    expect(res.body.dates).not.toContain('2026-12-02');
    expect(res.body.dates).not.toContain('2026-12-04');
    expect(res.body.dates).toContain('2026-12-08');
  });

  it('leaves out days before today, and makes no shifts for them', async () => {
    const dated = createApp({ today: () => '2026-12-10' });
    await makeManager();
    const agent = await loginAs(dated, 'manager@test.demo', PASSWORD);
    const hall = await makeLocation('Hall');
    await makeShift(hall.id, '2026-12-03', '06:00', '09:00'); // a Thursday, nobody on it

    const res = await agent.get('/api/schedule/open-days?from=2026-11-01&to=2026-12-31');

    expect(res.body.dates[0]).toBe('2026-12-10');
    // Only the shift made above is in the past; the contract made none of its own there.
    const past = (await db.select().from(shifts)).filter((s) => s.date < '2026-12-10');
    expect(past.map((s) => s.date)).toEqual(['2026-12-03']);
  });

  it('accepts a whole year, and no more', async () => {
    const agent = await asManager();
    expect((await agent.get('/api/schedule/open-days?from=2027-01-01&to=2027-12-31')).status).toBe(200);
    expect((await agent.get('/api/schedule/open-days?from=2027-01-01&to=2028-01-02')).status).toBe(400);
  });

  it('requires a login', async () => {
    expect((await request(app).get('/api/schedule/open-days?from=2027-01-01&to=2027-01-31')).status).toBe(401);
  });
});
