import { and, count, eq, gt, inArray, or } from 'drizzle-orm';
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

/** What Clear shifts takes people off: the shifts on the manager's screen, and maybe only some people. */
export interface ClearRequest {
  shiftIds: number[];
  /** Only these people's assignments; everyone's when left out. */
  employeeIds?: number[];
}

/**
 * Takes people off the given shifts, except those that have started: a shift being worked, or
 * worked already, is a record of that work. Returns how many shifts lost someone.
 */
export async function clearAssignments(request: ClearRequest, today: string, time: string): Promise<number> {
  const notStarted = db
    .select({ id: shifts.id })
    .from(shifts)
    .where(
      and(
        inArray(shifts.id, request.shiftIds),
        or(gt(shifts.date, today), and(eq(shifts.date, today), gt(shifts.startTime, time))),
      ),
    );
  const removed = await db
    .delete(assignments)
    .where(
      and(
        inArray(assignments.shiftId, notStarted),
        request.employeeIds === undefined ? undefined : inArray(assignments.employeeId, request.employeeIds),
      ),
    )
    .returning({ shiftId: assignments.shiftId });
  return new Set(removed.map((r) => r.shiftId)).size;
}
