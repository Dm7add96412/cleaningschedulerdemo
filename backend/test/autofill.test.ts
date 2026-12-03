import bcrypt from 'bcryptjs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { AutofillPreviewDto } from '@shared/dto';
import { createApp } from '../src/app';
import { db, pool } from '../src/db/client';
import { assignments } from '../src/db/schema';
import { assign, loginAs, makeEmployee, makeLocation, makeShift, resetDb } from './helpers';

const PASSWORD = 'Test123!';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

// A Wednesday: Monday 7.12 and Tuesday 8.12 have passed.
const app = createApp({ today: () => '2026-12-09' });
const WEEK = { from: '2026-12-07', to: '2026-12-13' };
// About 11 km apart: a 63-minute ride.
const NEAR = { latitude: 65, longitude: 25.5 };
const FAR = { latitude: 65.1, longitude: 25.5 };

let manager: Awaited<ReturnType<typeof loginAs>>;

beforeEach(async () => {
  await resetDb();
  await makeEmployee('Tiina Lehtonen', { email: 'manager@test.demo', role: 'manager', maxWeeklyHours: null, passwordHash });
  manager = await loginAs(app, 'manager@test.demo', PASSWORD);
});
afterAll(() => pool.end());

async function preview(body: object = WEEK): Promise<AutofillPreviewDto> {
  const res = await manager.post('/api/autofill/preview').send(body);
  expect(res.status).toBe(200);
  return res.body as AutofillPreviewDto;
}

const proposedNames = (p: AutofillPreviewDto) => p.places.map((place) => place.proposed?.name ?? null);
const assignmentCount = async () => (await db.select().from(assignments)).length;

describe('POST /api/autofill/preview', () => {
  it('proposes the person with the fewest hours, counting earlier proposals', async () => {
    const hall = await makeLocation('City Hall');
    const ann = await makeEmployee('Ann');
    const ben = await makeEmployee('Ben');
    await assign((await makeShift(hall.id, '2026-12-07', '06:00', '08:00')).id, ben.id); // Ben: 2 h
    const first = await makeShift(hall.id, '2026-12-09', '06:00', '09:00'); // 3 h
    const second = await makeShift(hall.id, '2026-12-10', '06:00', '07:00');

    const result = await preview();

    expect(result.places.map((p) => p.shiftId)).toEqual([first.id, second.id]);
    // Ann (0 h) takes the first; then she has 3 h and Ben's 2 h is fewer.
    expect(proposedNames(result)).toEqual(['Ann', 'Ben']);
    expect(result.places[0]!.proposed!.employeeId).toBe(ann.id);
    expect(result.places[0]!.alternatives.map((s) => s.name)).toEqual(['Ben']);
  });

  it('prefers someone without a tight trip', async () => {
    const near = await makeLocation('Near', NEAR);
    const far = await makeLocation('Far', FAR);
    const ann = await makeEmployee('Ann');
    const ben = await makeEmployee('Ben');
    await assign((await makeShift(far.id, '2026-12-09', '15:00', '17:00')).id, ann.id); // Ann: 2 h, ends far away
    await assign((await makeShift(far.id, '2026-12-10', '09:00', '14:00')).id, ben.id); // Ben: 5 h
    await makeShift(near.id, '2026-12-09', '17:00', '19:00');

    const result = await preview();

    expect(proposedNames(result)).toEqual(['Ben']);
    expect(result.places[0]!.alternatives[0]).toMatchObject({
      name: 'Ann',
      travelWarning: 'Tight trip: Far → Near, ~63 min by bike, 0 min between',
    });
  });

  it('fills every place of a shift with different people', async () => {
    const hall = await makeLocation('City Hall');
    await makeEmployee('Ann');
    await makeEmployee('Ben');
    const shift = await makeShift(hall.id, '2026-12-09', '06:00', '09:00', 2);

    const result = await preview();

    expect(result.places.map((p) => p.shiftId)).toEqual([shift.id, shift.id]);
    expect(new Set(proposedNames(result))).toEqual(new Set(['Ann', 'Ben']));
  });

  it('leaves out days before today', async () => {
    const hall = await makeLocation('City Hall');
    await makeEmployee('Ann');
    await makeShift(hall.id, '2026-12-08', '06:00', '09:00');
    const today = await makeShift(hall.id, '2026-12-09', '06:00', '09:00');

    expect((await preview()).places.map((p) => p.shiftId)).toEqual([today.id]);
  });

  it('limits to one location when asked', async () => {
    const hall = await makeLocation('City Hall');
    const library = await makeLocation('Library');
    await makeEmployee('Ann');
    await makeShift(hall.id, '2026-12-09', '06:00', '07:00');
    const wanted = await makeShift(library.id, '2026-12-09', '08:00', '09:00');

    const result = await preview({ ...WEEK, locationId: library.id });

    expect(result.places.map((p) => p.shiftId)).toEqual([wanted.id]);
  });

  it('limits to the chosen locations when asked', async () => {
    const hall = await makeLocation('City Hall');
    const library = await makeLocation('Library');
    const depot = await makeLocation('Depot');
    await makeEmployee('Ann');
    const first = await makeShift(hall.id, '2026-12-09', '06:00', '07:00');
    const second = await makeShift(library.id, '2026-12-09', '08:00', '09:00');
    await makeShift(depot.id, '2026-12-09', '10:00', '11:00');

    const result = await preview({ ...WEEK, locationIds: [hall.id, library.id] });

    expect(result.places.map((p) => p.shiftId)).toEqual([first.id, second.id]);
  });

  it('says when no one is available', async () => {
    const hall = await makeLocation('City Hall');
    const ann = await makeEmployee('Ann');
    await assign((await makeShift(hall.id, '2026-12-09', '05:00', '10:00')).id, ann.id);
    await makeShift(hall.id, '2026-12-09', '06:00', '09:00');

    const result = await preview();

    expect(result.places).toEqual([{ shiftId: expect.any(Number), proposed: null, alternatives: [] }]);
  });

  it('saves nothing', async () => {
    const hall = await makeLocation('City Hall');
    await makeEmployee('Ann');
    await makeShift(hall.id, '2026-12-09', '06:00', '09:00');

    await preview();

    expect(await assignmentCount()).toBe(0);
  });

  it('is for the manager only', async () => {
    await makeEmployee('Ann', { email: 'ann@test.demo', passwordHash });
    const ann = await loginAs(app, 'ann@test.demo', PASSWORD);
    expect((await ann.post('/api/autofill/preview').send(WEEK)).status).toBe(403);
  });
});

describe('POST /api/autofill/apply', () => {
  const apply = (rows: { shiftId: number; employeeId: number }[]) =>
    manager.post('/api/autofill/apply').send({ assignments: rows });

  it('applies all rows in one go', async () => {
    const hall = await makeLocation('City Hall');
    const ann = await makeEmployee('Ann');
    const ben = await makeEmployee('Ben');
    const shift = await makeShift(hall.id, '2026-12-09', '06:00', '09:00', 2);

    const res = await apply([
      { shiftId: shift.id, employeeId: ann.id },
      { shiftId: shift.id, employeeId: ben.id },
    ]);

    expect(res.status).toBe(201);
    expect(res.body).toHaveLength(2);
    expect(await assignmentCount()).toBe(2);
  });

  it('refuses the whole set when the rows break a rule together', async () => {
    const hall = await makeLocation('City Hall');
    const library = await makeLocation('Library');
    const ann = await makeEmployee('Ann');
    const first = await makeShift(hall.id, '2026-12-09', '06:00', '09:00');
    const second = await makeShift(library.id, '2026-12-09', '08:00', '10:00');

    const res = await apply([
      { shiftId: first.id, employeeId: ann.id },
      { shiftId: second.id, employeeId: ann.id },
    ]);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('AUTOFILL_CONFLICT');
    expect(res.body.error.details).toEqual([
      { shiftId: second.id, employeeId: ann.id, reasons: ['Busy: City Hall 06:00–09:00'] },
    ]);
    expect(await assignmentCount()).toBe(0);
  });

  it('refuses a row whose shift has filled up since the preview', async () => {
    const hall = await makeLocation('City Hall');
    const ann = await makeEmployee('Ann');
    const ben = await makeEmployee('Ben');
    const shift = await makeShift(hall.id, '2026-12-09', '06:00', '09:00');
    await assign(shift.id, ben.id);

    const res = await apply([{ shiftId: shift.id, employeeId: ann.id }]);

    expect(res.status).toBe(409);
    expect(res.body.error.details).toEqual([
      { shiftId: shift.id, employeeId: ann.id, reasons: ['This shift is already fully staffed'] },
    ]);
    expect(await assignmentCount()).toBe(1);
  });

  it('refuses a row dated before today', async () => {
    const hall = await makeLocation('City Hall');
    const ann = await makeEmployee('Ann');
    const shift = await makeShift(hall.id, '2026-12-08', '06:00', '09:00');

    const res = await apply([{ shiftId: shift.id, employeeId: ann.id }]);

    expect(res.status).toBe(409);
    expect(res.body.error.details[0].reasons).toEqual(['This day has already passed']);
  });

  it('takes a whole month of rows', async () => {
    // A month of contracts is about 260 places; these rows only need to get past validation.
    const rows = Array.from({ length: 300 }, (_, i) => ({ shiftId: 100_000 + i, employeeId: 1 }));
    const res = await apply(rows);
    expect(res.status).toBe(409);
    expect(res.body.error.details).toHaveLength(300);
  });

  it('allows a tight trip', async () => {
    const near = await makeLocation('Near', NEAR);
    const far = await makeLocation('Far', FAR);
    const ann = await makeEmployee('Ann');
    await assign((await makeShift(far.id, '2026-12-09', '15:00', '17:00')).id, ann.id);
    const shift = await makeShift(near.id, '2026-12-09', '17:00', '19:00');

    expect((await apply([{ shiftId: shift.id, employeeId: ann.id }])).status).toBe(201);
  });

  it('is for the manager only', async () => {
    await makeEmployee('Ann', { email: 'ann@test.demo', passwordHash });
    const ann = await loginAs(app, 'ann@test.demo', PASSWORD);
    expect((await ann.post('/api/autofill/apply').send({ assignments: [] })).status).toBe(403);
  });
});
