import bcrypt from 'bcryptjs';
import { and, asc, between, eq, isNull } from 'drizzle-orm';
import { config } from '../config';
import { db } from '../db/client';
import { absences, assignments, contractSlots, locations, shifts, users } from '../db/schema';
import { addDays, isoWeekBounds } from '../lib/dates';
import { ensureShifts } from '../services/shifts';
import { CONTRACTS, EMPLOYEES, LOCATIONS, MANAGER, OLD_LOCATION_NAMES } from './data';
import { planAssignments } from './planAssignments';

/**
 * Fills an empty database with the demo data, dated around `today`. False if there are users;
 * then it only renames locations that still have a name an earlier seed gave them, and fills in
 * missing coordinates of the seeded locations.
 */
export async function runSeed(today: string): Promise<boolean> {
  if ((await db.select({ id: users.id }).from(users).limit(1)).length > 0) {
    for (const [old, current] of OLD_LOCATION_NAMES) {
      await db.update(locations).set({ name: current }).where(eq(locations.name, old));
    }
    // Databases seeded before locations had coordinates.
    for (const { name, latitude, longitude } of LOCATIONS) {
      await db
        .update(locations)
        .set({ latitude, longitude })
        .where(and(eq(locations.name, name), isNull(locations.latitude)));
    }
    return false;
  }

  // Hashed before the transaction, because hashing is deliberately slow.
  const accounts = await Promise.all(
    [
      { ...MANAGER, password: config.managerPassword, role: 'manager' as const, maxWeeklyHours: null },
      ...EMPLOYEES.map((e) => ({ ...e, role: 'employee' as const })),
    ].map(async ({ name, email, password, role, color, maxWeeklyHours }) => ({
      name,
      email,
      passwordHash: await bcrypt.hash(password, 10),
      role,
      color,
      maxWeeklyHours,
    })),
  );

  const monday = isoWeekBounds(today).start;
  const from = addDays(monday, -7);
  const to = addDays(monday, 4 * 7 + 6);
  const holiday = { startDate: addDays(monday, 14), endDate: addDays(monday, 20) };

  // All or nothing, so that a failed start never leaves a half-seeded database behind.
  await db.transaction(async (tx) => {
    const userRows = await tx.insert(users).values(accounts).returning();
    const locationRows = await tx.insert(locations).values(LOCATIONS).returning();
    const locationId = (name: string) => locationRows.find((l) => l.name === name)!.id;
    await tx
      .insert(contractSlots)
      .values(CONTRACTS.map(({ location, ...slot }) => ({ ...slot, locationId: locationId(location) })));
    await ensureShifts(from, to, tx);

    const planEmployees = EMPLOYEES.map((e) => ({
      id: userRows.find((u) => u.email === e.email)!.id,
      name: e.name,
      maxWeeklyHours: e.maxWeeklyHours,
      homeLocationIds: e.homes.map(locationId),
    }));
    const onHoliday = planEmployees.find((e) => e.name === 'Elina Laine')!;
    const [absence] = await tx
      .insert(absences)
      .values({ employeeId: onHoliday.id, type: 'holiday', ...holiday })
      .returning();

    const shiftRows = await tx
      .select()
      .from(shifts)
      .where(between(shifts.date, from, to))
      .orderBy(asc(shifts.id));
    const planned = planAssignments(shiftRows, planEmployees, {
      seed: 49,
      unfilledRatio: 0.1,
      // This week and the next, so that gaps are visible straight away.
      unfilledFrom: monday,
      unfilledTo: addDays(monday, 13),
      absences: [absence!],
    });
    await tx.insert(assignments).values(planned);
  });
  return true;
}
