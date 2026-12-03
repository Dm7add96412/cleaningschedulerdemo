import { and, between, count, eq, inArray } from 'drizzle-orm';
import type { AssignmentDto } from '@shared/dto';
import { db } from '../db/client';
import { assignments, shifts, users } from '../db/schema';
import { AppError } from '../lib/errors';
import { unavailabilityReasons } from './availability';

/** Assigns an employee to a shift, enforcing scheduling rules 1 to 4. */
export function assignEmployee(shiftId: number, employeeId: number): Promise<AssignmentDto> {
  return db.transaction(async (tx) => {
    // The lock makes simultaneous requests for this shift take turns, so it cannot be overfilled.
    const [shift] = await tx.select().from(shifts).where(eq(shifts.id, shiftId)).for('update');
    if (!shift) throw new AppError(404, 'NOT_FOUND', 'Shift not found');

    // This lock does the same per employee: without it, two overlapping shifts requested at once
    // would both pass the rule checks. Always locked after the shift, so requests cannot deadlock.
    const [employee] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, employeeId), eq(users.role, 'employee')))
      .for('update');
    if (!employee) throw new AppError(404, 'NOT_FOUND', 'Employee not found');

    const [taken] = await tx.select({ n: count() }).from(assignments).where(eq(assignments.shiftId, shiftId));
    if (taken!.n >= shift.requiredStaff) {
      throw new AppError(409, 'SHIFT_FULL', 'This shift is already fully staffed');
    }

    const reasons = await unavailabilityReasons(tx, shiftId, employeeId);
    if (reasons.length > 0) throw new AppError(409, 'RULE_VIOLATION', reasons.join('; '));

    const [created] = await tx
      .insert(assignments)
      .values({ shiftId, employeeId })
      .returning({ id: assignments.id, shiftId: assignments.shiftId, employeeId: assignments.employeeId });
    return created!;
  });
}

export async function removeAssignment(id: number): Promise<void> {
  const removed = await db.delete(assignments).where(eq(assignments.id, id)).returning({ id: assignments.id });
  if (removed.length === 0) throw new AppError(404, 'NOT_FOUND', 'Assignment not found');
}

/** What Clear shifts takes everyone off: the shifts between two dates, optionally at one place or of some people. */
export interface ClearScope {
  from: string;
  to: string;
  locationId?: number;
  /** Only these locations, as the calendar's location filter chooses; all of them when left out. */
  locationIds?: number[];
  /** Only these people's assignments; all of them when left out. */
  employeeIds?: number[];
}

/**
 * Takes people off the shifts in the scope, from today on: days that have passed are a record of
 * work done. Returns how many shifts lost someone.
 */
export async function clearAssignments(scope: ClearScope, today: string): Promise<number> {
  const from = scope.from > today ? scope.from : today;
  if (from > scope.to) return 0;
  const inScope = db
    .select({ id: shifts.id })
    .from(shifts)
    .where(
      and(
        between(shifts.date, from, scope.to),
        scope.locationId === undefined ? undefined : eq(shifts.locationId, scope.locationId),
        scope.locationIds === undefined ? undefined : inArray(shifts.locationId, scope.locationIds),
      ),
    );
  const removed = await db
    .delete(assignments)
    .where(
      and(
        inArray(assignments.shiftId, inScope),
        scope.employeeIds === undefined ? undefined : inArray(assignments.employeeId, scope.employeeIds),
      ),
    )
    .returning({ shiftId: assignments.shiftId });
  return new Set(removed.map((r) => r.shiftId)).size;
}
