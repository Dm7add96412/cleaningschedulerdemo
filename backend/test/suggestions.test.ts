import bcrypt from 'bcryptjs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { SuggestionDto } from '@shared/dto';
import { createApp } from '../src/app';
import { db, pool } from '../src/db/client';
import { absences } from '../src/db/schema';
import { assign, loginAs, makeEmployee, makeLocation, makeShift, resetDb } from './helpers';

const PASSWORD = 'Test123!';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

const app = createApp();
let manager: Awaited<ReturnType<typeof loginAs>>;

beforeEach(async () => {
  await resetDb();
  await makeEmployee('Tiina Lehtonen', {
    email: 'manager@test.demo',
    role: 'manager',
    maxWeeklyHours: null,
    passwordHash,
  });
  manager = await loginAs(app, 'manager@test.demo', PASSWORD);
});
afterAll(() => pool.end());

async function suggestionsFor(shiftId: number): Promise<SuggestionDto[]> {
  const res = await manager.get(`/api/shifts/${shiftId}/suggestions`);
  expect(res.status).toBe(200);
  return res.body as SuggestionDto[];
}

/**
 * The shift to fill is Wednesday 9.12 06:00–08:30 at City Hall, in the week of 7.12–13.12.
 */
async function seedWeek() {
  const hall = await makeLocation('City Hall');
  const valkea = await makeLocation('Valkea Shopping Centre');
  const target = await makeShift(hall.id, '2026-12-09', '06:00', '08:30');

  // Created out of order on purpose.
  const names = ['Ville', 'Sanna', 'Mikko', 'Laura', 'Juho', 'Elina', 'Antti', 'Anna'];
  const people: Record<string, number> = {};
  for (const name of names) people[name] = (await makeEmployee(name)).id;

  // Elina and Juho: 3 h this week elsewhere. Juho has also worked at City Hall before.
  const valkeaMonday = await makeShift(valkea.id, '2026-12-07', '06:00', '09:00', 2);
  await assign(valkeaMonday.id, people.Elina!);
  await assign(valkeaMonday.id, people.Juho!);
  const lastWeekAtHall = await makeShift(hall.id, '2026-12-02', '06:00', '08:30');
  await assign(lastWeekAtHall.id, people.Juho!);

  // Mikko: no hours this week, but a long shift next week that must not count.
  await assign((await makeShift(valkea.id, '2026-12-14', '06:00', '16:00')).id, people.Mikko!);

  // Laura: busy at the same time. Anna: on holiday all week.
  await assign((await makeShift(valkea.id, '2026-12-09', '06:00', '09:00')).id, people.Laura!);
  await db
    .insert(absences)
    .values({ employeeId: people.Anna!, type: 'holiday', startDate: '2026-12-07', endDate: '2026-12-13' });

  return { target, people };
}

describe('GET /api/shifts/:id/suggestions', () => {
  it('lists every employee: available ones ranked first, then unavailable ones by name', async () => {
    const { target } = await seedWeek();

    const list = await suggestionsFor(target.id);

    expect(list.map((s) => [s.name, s.available])).toEqual([
      // 0 h this week, by name.
      ['Antti', true],
      ['Mikko', true],
      ['Sanna', true],
      ['Ville', true],
      // 3 h: Juho knows the location, so comes before Elina despite the name order.
      ['Juho', true],
      ['Elina', true],
      ['Anna', false],
      ['Laura', false],
    ]);
  });

  it('explains why someone is unavailable', async () => {
    const { target } = await seedWeek();

    const list = await suggestionsFor(target.id);

    const byName = Object.fromEntries(list.map((s) => [s.name, s]));
    expect(byName.Anna!.reasons).toEqual(['Holiday 7.12–13.12']);
    expect(byName.Laura!.reasons).toEqual(['Busy: Valkea Shopping Centre 06:00–09:00']);
    expect(byName.Antti!.reasons).toEqual([]);
  });

  it("reports this ISO week's hours and earlier work at the location", async () => {
    const { target, people } = await seedWeek();

    const list = await suggestionsFor(target.id);

    const byName = Object.fromEntries(list.map((s) => [s.name, s]));
    expect(byName.Juho).toEqual({
      employeeId: people.Juho,
      name: 'Juho',
      color: '#336699',
      available: true,
      weekHours: 3,
      workedHereBefore: true,
      travelWarning: null,
      reasons: [],
    });
    expect(byName.Elina).toMatchObject({ weekHours: 3, workedHereBefore: false });
    expect(byName.Mikko).toMatchObject({ weekHours: 0, workedHereBefore: false });
  });

  it('does not count later work at the location as familiarity', async () => {
    const { target, people } = await seedWeek();
    const later = await makeShift(target.locationId, '2026-12-16', '06:00', '08:30');
    await assign(later.id, people.Elina!);

    const list = await suggestionsFor(target.id);

    expect(list.find((s) => s.name === 'Elina')!.workedHereBefore).toBe(false);
  });

  it('shows someone already on the shift as unavailable, without double counting hours', async () => {
    const hall = await makeLocation('City Hall');
    const anna = await makeEmployee('Anna');
    // 35 h plus the 2.5 h target is exactly the limit.
    for (const date of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']) {
      await assign((await makeShift(hall.id, date, '09:00', '16:00')).id, anna.id);
    }
    const target = await makeShift(hall.id, '2026-12-12', '06:00', '08:30', 2);
    await assign(target.id, anna.id);

    const [suggestion] = await suggestionsFor(target.id);

    expect(suggestion).toMatchObject({
      available: false,
      weekHours: 37.5,
      reasons: ['Already on this shift'],
    });
  });

  it('notes a tight bike trip, and lists that person after people without one', async () => {
    // B is about 11 km north of A: a 63-minute ride.
    const a = await makeLocation('A', { latitude: 65, longitude: 25.5 });
    const b = await makeLocation('B', { latitude: 65.1, longitude: 25.5 });
    const target = await makeShift(a.id, '2026-12-09', '17:00', '19:00');
    const ann = await makeEmployee('Ann');
    const ben = await makeEmployee('Ben');
    const cid = await makeEmployee('Cid');
    // Ann: 2 h, ending at B just as the target starts. Ben: 3 h, on another day.
    await assign((await makeShift(b.id, '2026-12-09', '15:00', '17:00')).id, ann.id);
    await assign((await makeShift(b.id, '2026-12-08', '09:00', '12:00')).id, ben.id);
    // Cid: busy at the same time, so unavailable.
    await assign((await makeShift(b.id, '2026-12-09', '17:00', '18:00')).id, cid.id);

    const list = await suggestionsFor(target.id);

    expect(list.map((s) => [s.name, s.travelWarning])).toEqual([
      ['Ben', null],
      ['Ann', 'Tight trip: B → A, ~63 min by bike, 0 min between'],
      ['Cid', null],
    ]);
  });

  it('returns 404 for an unknown shift', async () => {
    const res = await manager.get('/api/shifts/9999/suggestions');
    expect(res.status).toBe(404);
  });
});
