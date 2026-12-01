import { asc, eq } from 'drizzle-orm';
import { Router } from 'express';
import type { EmployeeDto, LocationDto } from '@shared/dto';
import { requireAuth } from '../auth/middleware';
import { db } from '../db/client';
import { locations, users } from '../db/schema';
import { asyncHandler } from '../lib/asyncHandler';

/** The lists the calendar needs: locations and employees. */
export const catalogRouter = Router();

catalogRouter.get(
  '/locations',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const rows: LocationDto[] = await db.select().from(locations).orderBy(asc(locations.id));
    res.json(rows);
  }),
);

catalogRouter.get(
  '/employees',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select({ id: users.id, name: users.name, color: users.color, maxWeeklyHours: users.maxWeeklyHours })
      .from(users)
      .where(eq(users.role, 'employee'));
    const employees: EmployeeDto[] = rows
      // Every employee has a limit; only the manager's is null.
      .map((row) => ({ ...row, maxWeeklyHours: row.maxWeeklyHours! }))
      // Sorted here, not in SQL, so the order matches the suggestions whatever the database collation.
      .sort((a, b) => a.name.localeCompare(b.name, 'fi'));
    res.json(employees);
  }),
);
