import { and, asc, between, count, eq, inArray, TransactionRollbackError } from 'drizzle-orm';
import type { AssignmentDto, AutofillConflictDto, AutofillPlaceDto, AutofillPreviewDto } from '@shared/dto';
import { db, type Executor } from '../db/client';
import { assignments, shifts, users } from '../db/schema';
import { AppError } from '../lib/errors';
import { getSuggestions, unavailabilityReasons } from './availability';
import { ensureShifts } from './shifts';

export interface AutofillScope {
  from: string;
  to: string;
  locationId?: number;
  /** Only these locations, as the calendar's location filter chooses; all of them when left out. */
  locationIds?: number[];
}

export interface AutofillRow {
  shiftId: number;
  employeeId: number;
}

const takenPlaces = async (executor: Executor, shiftId: number) =>
  (await executor.select({ n: count() }).from(assignments).where(eq(assignments.shiftId, shiftId)))[0]!.n;

/**
 * Who would fill each open place from today on, best first, as the "Available" list ranks them.
 * Each proposal is inserted as it is made, so the ones after it see that person's new hours and
 * busy times; at the end everything is rolled back, so nothing is saved.
 */
export async function previewAutofill(scope: AutofillScope, today: string): Promise<AutofillPreviewDto> {
  const from = scope.from > today ? scope.from : today;
  if (from > scope.to) return { places: [] };
  await ensureShifts(from, scope.to);

  const places: AutofillPlaceDto[] = [];
  try {
    await db.transaction(async (tx) => {
      const open = await tx
        .select()
        .from(shifts)
        .where(
          and(
            between(shifts.date, from, scope.to),
            scope.locationId === undefined ? undefined : eq(shifts.locationId, scope.locationId),
            scope.locationIds === undefined ? undefined : inArray(shifts.locationId, scope.locationIds),
          ),
        )
        .orderBy(asc(shifts.date), asc(shifts.startTime), asc(shifts.locationId), asc(shifts.id));
      for (const shift of open) {
        const missing = shift.requiredStaff - (await takenPlaces(tx, shift.id));
        for (let i = 0; i < missing; i++) {
          const available = (await getSuggestions(shift.id, tx)).filter((s) => s.available);
          const [proposed = null, ...alternatives] = available;
          places.push({ shiftId: shift.id, proposed, alternatives });
          if (proposed) await tx.insert(assignments).values({ shiftId: shift.id, employeeId: proposed.employeeId });
        }
      }
      tx.rollback();
    });
  } catch (err) {
    if (!(err instanceof TransactionRollbackError)) throw err;
  }
  return { places };
}

/**
 * Makes all the assignments, or none. Every rule is checked again, with the rows counted
 * together, because the schedule may have changed since the preview and the manager may have
 * changed the proposals. A tight bike trip is never a reason to refuse.
 */
export function applyAutofill(rows: AutofillRow[], today: string): Promise<AssignmentDto[]> {
  return db.transaction(async (tx) => {
    const created: AssignmentDto[] = [];
    const conflicts: AutofillConflictDto[] = [];
    for (const row of rows) {
      const reasons = await refusal(tx, row, today);
      if (reasons.length > 0) {
        conflicts.push({ ...row, reasons });
        continue;
      }
      const [assignment] = await tx
        .insert(assignments)
        .values(row)
        .returning({ id: assignments.id, shiftId: assignments.shiftId, employeeId: assignments.employeeId });
      created.push(assignment!);
    }
    if (conflicts.length > 0) {
      throw new AppError(409, 'AUTOFILL_CONFLICT', 'Some assignments could not be made', conflicts);
    }
    return created;
  });
}

/** Why one row cannot be made, given the rows made before it; empty if it can. */
async function refusal(tx: Executor, { shiftId, employeeId }: AutofillRow, today: string): Promise<string[]> {
  // Locked as in assignEmployee: the shift first, then the employee.
  const [shift] = await tx.select().from(shifts).where(eq(shifts.id, shiftId)).for('update');
  if (!shift) return ['Shift not found'];
  if (shift.date < today) return ['This day has already passed'];
  const [employee] = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, employeeId), eq(users.role, 'employee')))
    .for('update');
  if (!employee) return ['Employee not found'];
  if ((await takenPlaces(tx, shiftId)) >= shift.requiredStaff) return ['This shift is already fully staffed'];
  return unavailabilityReasons(tx, shiftId, employeeId);
}
