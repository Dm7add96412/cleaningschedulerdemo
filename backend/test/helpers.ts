import { getTableName, sql } from 'drizzle-orm';
import type { Express } from 'express';
import request from 'supertest';
import { db, pool } from '../src/db/client';
import { isoWeekday } from '../src/lib/dates';
import { absences, assignments, contractSlots, locations, rowOrders, shifts, users } from '../src/db/schema';

const allTables = [users, locations, contractSlots, shifts, assignments, absences, rowOrders].map(getTableName);

/** Empties every table. Refuses to touch anything but a test database. */
export async function resetDb(): Promise<void> {
  const { rows } = await db.execute<{ name: string }>(sql`select current_database() as name`);
  const name = rows[0]?.name;
  if (!name?.endsWith('_test')) {
    throw new Error(`resetDb would erase "${name}", which is not a test database`);
  }
  await db.execute(sql.raw(`truncate table ${allTables.join(', ')} restart identity cascade`));
}

export async function makeEmployee(name: string, opts: Partial<typeof users.$inferInsert> = {}) {
  const [row] = await db
    .insert(users)
    .values({
      name,
      email: `${name.toLowerCase().replace(/\s+/g, '.')}@test.demo`,
      // Not a real hash: a user made this way cannot log in unless a test sets one.
      passwordHash: 'unusable',
      role: 'employee',
      color: '#336699',
      maxWeeklyHours: 37.5,
      ...opts,
    })
    .returning();
  return row!;
}

export async function makeLocation(name: string, coords?: { latitude: number; longitude: number }) {
  const [row] = await db
    .insert(locations)
    .values({ name, address: `${name} street 1`, description: '', ...coords })
    .returning();
  return row!;
}

export async function makeSlot(locationId: number, weekday: number, start: string, end: string, staff: number) {
  const [row] = await db
    .insert(contractSlots)
    .values({ locationId, weekday, startTime: start, endTime: end, requiredStaff: staff })
    .returning();
  return row!;
}

/** A shift on one date, together with the contract slot it comes from. */
export async function makeShift(locationId: number, date: string, start: string, end: string, staff = 1) {
  const slot = await makeSlot(locationId, isoWeekday(date), start, end, staff);
  const [row] = await db
    .insert(shifts)
    .values({ locationId, contractSlotId: slot.id, date, startTime: start, endTime: end, requiredStaff: staff })
    .returning();
  return row!;
}

/** Inserts an assignment directly, skipping the business rules, to set up a test. */
export async function assign(shiftId: number, employeeId: number) {
  const [row] = await db.insert(assignments).values({ shiftId, employeeId }).returning();
  return row!;
}

/** Returns a client that keeps the session cookie, like a browser. */
export async function loginAs(app: Express, email: string, password: string) {
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email, password }).expect(200);
  return agent;
}

/**
 * Opens database connections ahead of a race test. Opening one takes longer than a whole
 * assignment, so without this the "simultaneous" requests would run one after another.
 */
export const warmPool = () => Promise.all(Array.from({ length: 5 }, () => pool.query('select pg_sleep(0.02)')));
