import { getTableName, sql } from 'drizzle-orm';
import type { Express } from 'express';
import request from 'supertest';
import { db } from '../src/db/client';
import { absences, assignments, contractSlots, locations, shifts, users } from '../src/db/schema';

const allTables = [users, locations, contractSlots, shifts, assignments, absences].map(getTableName);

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

export async function makeLocation(name: string) {
  const [row] = await db
    .insert(locations)
    .values({ name, address: `${name} street 1`, description: '' })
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

/** Returns a client that keeps the session cookie, like a browser. */
export async function loginAs(app: Express, email: string, password: string) {
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email, password }).expect(200);
  return agent;
}
