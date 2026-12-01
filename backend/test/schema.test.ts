import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db, pool } from '../src/db/client';
import { absences, assignments, contractSlots, locations, shifts, users } from '../src/db/schema';
import { makeEmployee, makeLocation, makeSlot, resetDb } from './helpers';

// Postgres error codes: which rule rejected the row.
const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';

const violation = (code: string) => ({ cause: { code } });

async function makeShift(date = '2026-12-01') {
  const location = await makeLocation('City Hall');
  const slot = await makeSlot(location.id, 2, '06:00', '08:30', 1);
  const values = {
    locationId: location.id,
    contractSlotId: slot.id,
    date,
    startTime: slot.startTime,
    endTime: slot.endTime,
    requiredStaff: slot.requiredStaff,
  };
  const [shift] = await db.insert(shifts).values(values).returning();
  return { location, slot, values, shift: shift! };
}

beforeEach(resetDb);
afterAll(() => pool.end());

describe('database schema', () => {
  it('rejects two shifts for the same contract slot and date', async () => {
    const { values } = await makeShift();
    await expect(db.insert(shifts).values(values)).rejects.toMatchObject(violation(UNIQUE_VIOLATION));
  });

  it('rejects assigning the same employee to a shift twice', async () => {
    const { shift } = await makeShift();
    const employee = await makeEmployee('Anna Korhonen');
    const values = { shiftId: shift.id, employeeId: employee.id };
    await db.insert(assignments).values(values);
    await expect(db.insert(assignments).values(values)).rejects.toMatchObject(violation(UNIQUE_VIOLATION));
  });

  it('rejects an absence that ends before it starts', async () => {
    const employee = await makeEmployee('Anna Korhonen');
    const insert = db
      .insert(absences)
      .values({ employeeId: employee.id, type: 'sick', startDate: '2026-12-03', endDate: '2026-12-02' });
    await expect(insert).rejects.toMatchObject(violation(CHECK_VIOLATION));
  });

  it('accepts a one-day absence', async () => {
    const employee = await makeEmployee('Anna Korhonen');
    const [absence] = await db
      .insert(absences)
      .values({ employeeId: employee.id, type: 'holiday', startDate: '2026-12-03', endDate: '2026-12-03' })
      .returning();
    expect(absence).toMatchObject({ startDate: '2026-12-03', endDate: '2026-12-03', note: null });
  });

  it('rejects a contract slot that does not end after it starts', async () => {
    const location = await makeLocation('City Hall');
    await expect(makeSlot(location.id, 1, '08:00', '08:00', 1)).rejects.toMatchObject(violation(CHECK_VIOLATION));
  });

  it('reads dates back as YYYY-MM-DD and times as HH:MM', async () => {
    await makeShift('2026-12-31');
    const [shift] = await db.select().from(shifts);
    expect(shift).toMatchObject({ date: '2026-12-31', startTime: '06:00', endTime: '08:30' });
    const [slot] = await db.select().from(contractSlots);
    expect(slot).toMatchObject({ startTime: '06:00', endTime: '08:30' });
  });

  it('reads weekly hours back as a number, or null for a manager', async () => {
    await makeEmployee('Anna Korhonen');
    await makeEmployee('Tiina Lehtonen', { role: 'manager', maxWeeklyHours: null });
    const rows = await db.select().from(users).orderBy(users.id);
    expect(rows.map((u) => u.maxWeeklyHours)).toEqual([37.5, null]);
  });

  it('removes dependent rows when a location is deleted', async () => {
    const { location, shift } = await makeShift();
    const employee = await makeEmployee('Anna Korhonen');
    await db.insert(assignments).values({ shiftId: shift.id, employeeId: employee.id });

    await db.delete(locations).where(eq(locations.id, location.id));

    expect(await db.select().from(contractSlots)).toEqual([]);
    expect(await db.select().from(shifts)).toEqual([]);
    expect(await db.select().from(assignments)).toEqual([]);
  });

  it('removes assignments and absences when an employee is deleted', async () => {
    const { shift } = await makeShift();
    const employee = await makeEmployee('Anna Korhonen');
    await db.insert(assignments).values({ shiftId: shift.id, employeeId: employee.id });
    await db
      .insert(absences)
      .values({ employeeId: employee.id, type: 'sick', startDate: '2026-12-01', endDate: '2026-12-02' });

    await db.delete(users).where(eq(users.id, employee.id));

    expect(await db.select().from(assignments)).toEqual([]);
    expect(await db.select().from(absences)).toEqual([]);
  });
});
