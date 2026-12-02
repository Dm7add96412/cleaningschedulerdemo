import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../src/db/client';
import { absences, assignments, contractSlots, locations, shifts, users } from '../src/db/schema';
import { durationHours, eachDate, isoWeekBounds, timesOverlap, toMinutes } from '../src/lib/dates';
import { CONTRACTS, EMPLOYEES, LOCATIONS, MANAGER } from '../src/seed/data';
import { planAssignments, type PlanEmployee, type PlanShift } from '../src/seed/planAssignments';
import { runSeed } from '../src/seed/seed';
import { resetDb } from './helpers';

const TODAY = '2026-12-01';
// The Monday of each ISO week in the seeded window.
const WEEK = {
  48: '2026-11-23',
  49: '2026-11-30',
  50: '2026-12-07',
  51: '2026-12-14',
  52: '2026-12-21',
  53: '2026-12-28',
} as const;
type WeekNo = keyof typeof WEEK;

const load = async () => ({
  users: await db.select().from(users).orderBy(users.id),
  locations: await db.select().from(locations).orderBy(locations.id),
  slots: await db.select().from(contractSlots),
  shifts: await db.select().from(shifts).orderBy(shifts.id),
  assignments: await db.select().from(assignments).orderBy(assignments.id),
  absences: await db.select().from(absences),
});

let data: Awaited<ReturnType<typeof load>>;
let seededFirstTime: boolean;

beforeAll(async () => {
  await resetDb();
  seededFirstTime = await runSeed(TODAY);
  data = await load();
});
afterAll(() => pool.end());

const shiftsIn = (week: WeekNo) => {
  const { start, end } = isoWeekBounds(WEEK[week]);
  return data.shifts.filter((s) => s.date >= start && s.date <= end);
};
const assigneesOf = (shiftId: number) => data.assignments.filter((a) => a.shiftId === shiftId);
const places = (list: { requiredStaff: number }[]) => list.reduce((n, s) => n + s.requiredStaff, 0);
const filled = (list: { id: number }[]) => list.reduce((n, s) => n + assigneesOf(s.id).length, 0);
const employees = () => data.users.filter((u) => u.role === 'employee');

function hoursByEmployee(week: WeekNo) {
  const ids = new Map(shiftsIn(week).map((s) => [s.id, durationHours(s.startTime, s.endTime)]));
  return employees().map((e) => ({
    name: e.name,
    hours: data.assignments
      .filter((a) => a.employeeId === e.id)
      .reduce((sum, a) => sum + (ids.get(a.shiftId) ?? 0), 0),
  }));
}

describe('seed data', () => {
  it('matches the accounts in the spec', () => {
    expect(MANAGER).toMatchObject({ name: 'Tiina Lehtonen', email: 'manager@cleaning.demo' });
    // The manager's password is a secret from the settings, so it is not part of the demo data.
    expect(MANAGER).not.toHaveProperty('password');
    expect(EMPLOYEES.map((e) => [e.name, e.email])).toEqual([
      ['Anna Korhonen', 'anna@cleaning.demo'],
      ['Mikko Virtanen', 'mikko@cleaning.demo'],
      ['Laura Mäkinen', 'laura@cleaning.demo'],
      ['Juho Nieminen', 'juho@cleaning.demo'],
      ['Sanna Heikkinen', 'sanna@cleaning.demo'],
      ['Antti Koskinen', 'antti@cleaning.demo'],
      ['Elina Laine', 'elina@cleaning.demo'],
      ['Ville Järvinen', 'ville@cleaning.demo'],
    ]);
    expect(EMPLOYEES.every((e) => e.password === 'Employee123!' && e.maxWeeklyHours === 37.5)).toBe(true);
  });

  it('gives every employee a different colour that white text is readable on', () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    expect(new Set(EMPLOYEES.map((e) => e.color)).size).toBe(8);
    for (const { color } of EMPLOYEES) expect(1.05 / (luminance(color) + 0.05)).toBeGreaterThanOrEqual(4.5);
  });

  it('has the 8 Oulu locations, each with an address and a description', () => {
    expect(LOCATIONS).toHaveLength(8);
    expect(LOCATIONS.every((l) => l.address.includes('Oulu') && l.description.length > 0)).toBe(true);
    expect(CONTRACTS).toHaveLength(43);
  });
});

describe('runSeed', () => {
  it('creates the accounts with working passwords', async () => {
    expect(seededFirstTime).toBe(true);
    expect(data.users).toHaveLength(9);
    expect(data.users.filter((u) => u.role === 'manager')).toHaveLength(1);
    const anna = data.users.find((u) => u.email === 'anna@cleaning.demo')!;
    expect(await bcrypt.compare('Employee123!', anna.passwordHash)).toBe(true);
    expect(anna.maxWeeklyHours).toBe(37.5);
  });

  it("gives the manager the password from the MANAGER_PASSWORD setting, not the employees' one", async () => {
    const manager = data.users.find((u) => u.email === 'manager@cleaning.demo')!;
    // Set for tests in vitest.config.ts.
    expect(await bcrypt.compare('test-only-manager-password', manager.passwordHash)).toBe(true);
    expect(await bcrypt.compare('Employee123!', manager.passwordHash)).toBe(false);
  });

  it('creates contracts of 43 shifts, 59 person-shifts and 172.5 staff-hours a week', () => {
    expect(data.locations).toHaveLength(8);
    const week = shiftsIn(49);
    expect(week).toHaveLength(43);
    expect(places(week)).toBe(59);
    expect(week.reduce((h, s) => h + durationHours(s.startTime, s.endTime) * s.requiredStaff, 0)).toBe(172.5);
  });

  it('creates shifts from last week to 4 weeks ahead', () => {
    const dates = data.shifts.map((s) => s.date).sort();
    expect([dates[0], dates.at(-1)]).toEqual(['2026-11-23', '2027-01-03']);
    expect(data.shifts).toHaveLength(43 * 6);
  });

  it('never needs more than 5 people at once', () => {
    const week = shiftsIn(49);
    for (const shift of week) {
      const minute = toMinutes(shift.startTime);
      const busy = week.filter(
        (s) => s.date === shift.date && toMinutes(s.startTime) <= minute && minute < toMinutes(s.endTime),
      );
      expect(places(busy)).toBeLessThanOrEqual(5);
    }
  });

  it('breaks none of the scheduling rules', () => {
    for (const shift of data.shifts) {
      const ids = assigneesOf(shift.id).map((a) => a.employeeId);
      expect(ids.length).toBeLessThanOrEqual(shift.requiredStaff);
      expect(new Set(ids).size).toBe(ids.length);
    }
    for (const employee of employees()) {
      const worked = data.assignments
        .filter((a) => a.employeeId === employee.id)
        .map((a) => data.shifts.find((s) => s.id === a.shiftId)!);
      for (const [i, a] of worked.entries()) {
        for (const b of worked.slice(i + 1)) {
          const clash = a.date === b.date && timesOverlap(a.startTime, a.endTime, b.startTime, b.endTime);
          expect(clash, `${employee.name} is double booked on ${a.date}`).toBe(false);
        }
        const away = data.absences.some(
          (x) => x.employeeId === employee.id && x.startDate <= a.date && a.date <= x.endDate,
        );
        expect(away, `${employee.name} works while absent on ${a.date}`).toBe(false);
      }
    }
    for (const week of Object.keys(WEEK).map(Number) as WeekNo[]) {
      for (const { name, hours } of hoursByEmployee(week)) {
        expect(hours, `${name} in week ${week}`).toBeLessThanOrEqual(37.5);
      }
    }
  });

  // The spec's target range; the plan allows the looser 15 to 28.
  it.each([48, 52] as const)('gives everyone a realistic 18 to 26 hours in week %i', (week) => {
    for (const { name, hours } of hoursByEmployee(week)) {
      expect(hours, name).toBeGreaterThanOrEqual(18);
      expect(hours, name).toBeLessThanOrEqual(26);
    }
  });

  it('leaves about a tenth of this week and next week unfilled', () => {
    const open = [...shiftsIn(49), ...shiftsIn(50)];
    const emptyShare = 1 - filled(open) / places(open);
    expect(emptyShare).toBeGreaterThanOrEqual(0.05);
    expect(emptyShare).toBeLessThanOrEqual(0.15);
  });

  it.each([48, 51, 52, 53] as const)('fills every place in week %i, even with someone on holiday', (week) => {
    expect(filled(shiftsIn(week))).toBe(places(shiftsIn(week)));
  });

  it("books Elina's holiday for the week two weeks ahead and keeps Elina off its shifts", () => {
    const elina = data.users.find((u) => u.name === 'Elina Laine')!;
    expect(data.absences).toEqual([
      expect.objectContaining({
        employeeId: elina.id,
        type: 'holiday',
        startDate: '2026-12-14',
        endDate: '2026-12-20',
      }),
    ]);
    const week = eachDate('2026-12-14', '2026-12-20');
    const hers = data.assignments.filter((a) => a.employeeId === elina.id).map((a) => a.shiftId);
    expect(data.shifts.filter((s) => hers.includes(s.id) && week.includes(s.date))).toEqual([]);
  });

  it('gives each employee a couple of places they work at most', () => {
    for (const employee of EMPLOYEES) {
      const id = data.users.find((u) => u.email === employee.email)!.id;
      const homeIds = data.locations.filter((l) => employee.homes.includes(l.name)).map((l) => l.id);
      expect(homeIds.length).toBeGreaterThanOrEqual(1);
      expect(homeIds.length).toBeLessThanOrEqual(2);
      const worked = data.assignments
        .filter((a) => a.employeeId === id)
        .map((a) => data.shifts.find((s) => s.id === a.shiftId)!.locationId);
      const atHome = worked.filter((l) => homeIds.includes(l)).length / worked.length;
      // Two of eight locations would be 25% by chance.
      expect(atHome, employee.name).toBeGreaterThanOrEqual(0.3);
    }
  });

  it('does nothing when the database already has users', async () => {
    expect(await runSeed(TODAY)).toBe(false);
    expect(await load()).toEqual(data);
  });

  it('gives every location real coordinates in Oulu', () => {
    for (const l of data.locations) {
      expect(l.latitude, l.name).toBeGreaterThan(64.9);
      expect(l.latitude, l.name).toBeLessThan(65.1);
      expect(l.longitude, l.name).toBeGreaterThan(25.3);
      expect(l.longitude, l.name).toBeLessThan(25.6);
    }
  });

  it('fills in missing coordinates of seeded locations, and nothing else', async () => {
    await db.update(locations).set({ latitude: null, longitude: null });
    expect(await runSeed(TODAY)).toBe(false);
    expect(await load()).toEqual(data);
  });

  it('renames locations still carrying an old seed name, and nothing else', async () => {
    const [valkea, hospital] = ['Valkea Shopping Centre', 'Oulu University Hospital, outpatient wing'];
    await db.update(locations).set({ name: 'Kauppakeskus Valkea' }).where(eq(locations.name, valkea));
    await db
      .update(locations)
      .set({ name: 'Oulu University Hospital (OYS), outpatient wing' })
      .where(eq(locations.name, hospital));
    expect(await runSeed(TODAY)).toBe(false);
    expect(await load()).toEqual(data);
  });
});

describe('planAssignments', () => {
  const shift = (id: number, date: string, startTime: string, endTime: string, requiredStaff = 1): PlanShift => ({
    id,
    locationId: 1,
    date,
    startTime,
    endTime,
    requiredStaff,
  });
  const person = (id: number, name: string, maxWeeklyHours = 37.5): PlanEmployee => ({
    id,
    name,
    maxWeeklyHours,
    homeLocationIds: [],
  });
  const noGaps = { seed: 1, unfilledRatio: 0, unfilledFrom: '2026-01-01', unfilledTo: '2026-01-01', absences: [] };

  it('leaves a place empty rather than break a rule', () => {
    const planned = planAssignments(
      [
        shift(1, '2026-12-01', '06:00', '09:00', 2), // only one person exists
        shift(2, '2026-12-01', '08:00', '10:00'), // overlaps shift 1
        shift(3, '2026-12-02', '06:00', '09:00'), // over the 4 h limit
        shift(4, '2026-12-08', '06:00', '09:00'), // absent
      ],
      [person(1, 'Anna', 4)],
      { ...noGaps, absences: [{ employeeId: 1, startDate: '2026-12-07', endDate: '2026-12-13' }] },
    );
    expect(planned).toEqual([{ shiftId: 1, employeeId: 1 }]);
  });

  it('fills in date and time order, whatever order the shifts arrive in', () => {
    const planned = planAssignments(
      [shift(2, '2026-12-01', '08:00', '10:00'), shift(1, '2026-12-01', '06:00', '09:00')],
      [person(1, 'Anna')],
      noGaps,
    );
    expect(planned).toEqual([{ shiftId: 1, employeeId: 1 }]);
  });

  it('skips places only inside the unfilled window, the same way every time', () => {
    const list = eachDate('2026-12-01', '2026-12-20').map((date, i) => shift(i + 1, date, '06:00', '07:00'));
    const opts = { ...noGaps, unfilledRatio: 1, unfilledFrom: '2026-12-05', unfilledTo: '2026-12-10' };
    const planned = planAssignments(list, [person(1, 'Anna'), person(2, 'Mikko')], opts);
    expect(planned.map((p) => p.shiftId)).toEqual([1, 2, 3, 4, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    const half = { ...opts, unfilledRatio: 0.5 };
    expect(planAssignments(list, [person(1, 'Anna')], half)).toEqual(
      planAssignments(list, [person(1, 'Anna')], half),
    );
  });
});
