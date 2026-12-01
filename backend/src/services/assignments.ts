import { and, count, eq } from 'drizzle-orm';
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
