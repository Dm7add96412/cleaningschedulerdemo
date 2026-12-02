import { and, asc, between, eq, inArray } from 'drizzle-orm';
import type { CreateAbsenceResult, ShiftDto } from '@shared/dto';
import { db, type Executor } from '../db/client';
import { absences, assignments, shifts, users } from '../db/schema';
import { AppError } from '../lib/errors';
import { toShiftDtos } from './shifts';

export interface AbsenceInput {
  employeeId: number;
  type: 'sick' | 'holiday';
  startDate: string;
  endDate: string;
  note?: string;
}

/** A query for an employee's id, which finds nothing for the manager or an unknown id. */
const employeeById = (executor: Executor, employeeId: number) =>
  executor
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, employeeId), eq(users.role, 'employee')));

function assertFound(rows: unknown[]): void {
  if (rows.length === 0) throw new AppError(400, 'VALIDATION_ERROR', 'employeeId: not an employee');
}

/** The shifts the employee is assigned to between two dates, including both. */
async function assignedShifts(executor: Executor, employeeId: number, startDate: string, endDate: string) {
  const rows = await executor
    .select({ shift: shifts })
    .from(assignments)
    .innerJoin(shifts, eq(assignments.shiftId, shifts.id))
    .where(and(eq(assignments.employeeId, employeeId), between(shifts.date, startDate, endDate)))
    .orderBy(asc(shifts.date), asc(shifts.startTime), asc(shifts.locationId), asc(shifts.id));
  return rows.map((row) => row.shift);
}

/** What recording an absence would free, without changing anything. */
export async function previewAbsence(employeeId: number, startDate: string, endDate: string): Promise<ShiftDto[]> {
  assertFound(await employeeById(db, employeeId));
  return toShiftDtos(await assignedShifts(db, employeeId, startDate, endDate));
}

/** Scheduling rule 5: records the absence and takes the employee off every shift inside it. */
export function createAbsence(input: AbsenceInput): Promise<CreateAbsenceResult> {
  const { employeeId, type, startDate, endDate } = input;
  return db.transaction(async (tx) => {
    // The same lock assigning takes, so the two take turns: an assignment is either made first and
    // freed here, or checked afterwards and refused. Inserting the absence first would also block
    // it through the foreign key, but this does not depend on the order of the steps.
    assertFound(await employeeById(tx, employeeId).for('update'));

    const [absence] = await tx
      .insert(absences)
      .values({ employeeId, type, startDate, endDate, note: input.note || null })
      .returning();

    return {
      absence: { id: absence!.id, employeeId, type, startDate, endDate, note: absence!.note },
      freedShifts: await freeShifts(tx, employeeId, startDate, endDate),
    };
  });
}

/** Takes the employee off every shift between two dates, and returns those shifts as they are now. */
async function freeShifts(tx: Executor, employeeId: number, startDate: string, endDate: string): Promise<ShiftDto[]> {
  const freed = await assignedShifts(tx, employeeId, startDate, endDate);
  await tx.delete(assignments).where(
    and(
      eq(assignments.employeeId, employeeId),
      inArray(
        assignments.shiftId,
        freed.map((shift) => shift.id),
      ),
    ),
  );
  // Read after the delete, so the absent employee is no longer listed on them.
  return toShiftDtos(freed, tx);
}

/**
 * Moves an absence's dates. Days it gains are treated as in rule 5, so the employee comes off the
 * shifts there; days it loses are treated as in rule 6, so the freed shifts stay open.
 */
export function updateAbsence(id: number, startDate: string, endDate: string): Promise<CreateAbsenceResult> {
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(absences).where(eq(absences.id, id));
    if (!current) throw new AppError(404, 'NOT_FOUND', 'Absence not found');
    // The same lock as recording an absence, for the same reason.
    await employeeById(tx, current.employeeId).for('update');

    const [absence] = await tx.update(absences).set({ startDate, endDate }).where(eq(absences.id, id)).returning();
    return {
      absence: {
        id,
        employeeId: absence!.employeeId,
        type: absence!.type,
        startDate,
        endDate,
        note: absence!.note,
      },
      freedShifts: await freeShifts(tx, current.employeeId, startDate, endDate),
    };
  });
}

/** Scheduling rule 6: the freed shifts are not reassigned, as someone else may cover them by now. */
export async function deleteAbsence(id: number): Promise<void> {
  const removed = await db.delete(absences).where(eq(absences.id, id)).returning({ id: absences.id });
  if (removed.length === 0) throw new AppError(404, 'NOT_FOUND', 'Absence not found');
}
