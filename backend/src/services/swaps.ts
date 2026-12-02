import { and, asc, between, eq, inArray, ne, TransactionRollbackError } from 'drizzle-orm';
import type { AssignmentDto, SwapDto, SwapShiftDto } from '@shared/dto';
import { config } from '../config';
import { db, type Executor } from '../db/client';
import { assignments, locations, shifts, users } from '../db/schema';
import { isoWeekBounds, toMinutes } from '../lib/dates';
import { AppError } from '../lib/errors';
import { findTightTrips } from '../lib/travel';
import { getSuggestions, unavailabilityReasons } from './availability';
import { tripShiftsOf } from './travel';

/** The employee gives `giveShiftId` to the other employee and takes their `takeShiftId`. */
export interface SwapInput {
  employeeId: number;
  giveShiftId: number;
  otherEmployeeId: number;
  takeShiftId: number;
}

const MAX_SUGGESTIONS = 3;

async function describeShift(executor: Executor, shiftId: number): Promise<SwapShiftDto | undefined> {
  const [row] = await executor
    .select({
      shiftId: shifts.id,
      date: shifts.date,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      locationName: locations.name,
    })
    .from(shifts)
    .innerJoin(locations, eq(shifts.locationId, locations.id))
    .where(eq(shifts.id, shiftId));
  return row;
}

async function namesOf(executor: Executor, ids: number[]): Promise<Map<number, string>> {
  const rows = await executor.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids));
  return new Map(rows.map((r) => [r.id, r.name]));
}

const length = (s: SwapShiftDto) => toMinutes(s.endTime) - toMinutes(s.startTime);

/**
 * Makes the swap on the executor and says why it breaks a rule, one line per reason, each
 * starting with whose reason it is. Inserts the new assignments only when there is none.
 */
async function swapInto(executor: Executor, input: SwapInput, names: Map<number, string>): Promise<string[]> {
  const { employeeId, giveShiftId, otherEmployeeId, takeShiftId } = input;
  const leave = (who: number, shiftId: number) =>
    executor.delete(assignments).where(and(eq(assignments.employeeId, who), eq(assignments.shiftId, shiftId)));
  await leave(employeeId, giveShiftId);
  await leave(otherEmployeeId, takeShiftId);

  const reasonsFor = async (who: number, shiftId: number) =>
    (await unavailabilityReasons(executor, shiftId, who)).map((r) => `${names.get(who)}: ${r}`);
  const reasons = [...(await reasonsFor(employeeId, takeShiftId)), ...(await reasonsFor(otherEmployeeId, giveShiftId))];
  if (reasons.length === 0) {
    await executor.insert(assignments).values([
      { shiftId: takeShiftId, employeeId },
      { shiftId: giveShiftId, employeeId: otherEmployeeId },
    ]);
  }
  return reasons;
}

/** Whether a swap breaks no rule and leaves neither person a tight trip on the days it touches. */
async function swapWorks(
  tx: Executor & { transaction: typeof db.transaction },
  input: SwapInput,
  dates: string[],
  names: Map<number, string>,
): Promise<boolean> {
  let works = false;
  try {
    await tx.transaction(async (savepoint) => {
      if ((await swapInto(savepoint, input, names)).length === 0) {
        works = true;
        for (const who of [input.employeeId, input.otherEmployeeId]) {
          for (const date of dates) {
            if (findTightTrips(await tripShiftsOf(savepoint, who, date), config.travel).length > 0) works = false;
          }
        }
      }
      savepoint.rollback();
    });
  } catch (err) {
    if (!(err instanceof TransactionRollbackError)) throw err;
  }
  return works;
}

/**
 * Two-person swaps that remove the employee's tight trip involving the shift, best first. Empty
 * when there is no such trip, its day has passed, or someone free could simply take one of its
 * two shifts. Changes nothing.
 */
export async function suggestSwaps(employeeId: number, shiftId: number, today: string): Promise<SwapDto[]> {
  const found: SwapDto[] = [];
  try {
    await db.transaction(async (tx) => {
      const shift = await describeShift(tx, shiftId);
      const trip =
        shift && shift.date >= today
          ? findTightTrips(await tripShiftsOf(tx, employeeId, shift.date), config.travel).find(
              (t) => t.fromShiftId === shiftId || t.toShiftId === shiftId,
            )
          : undefined;
      if (!shift || !trip) return tx.rollback();

      const ends = [trip.fromShiftId, trip.toShiftId];
      for (const end of ends) {
        const direct = (await getSuggestions(end, tx)).some((s) => s.available && s.travelWarning === null);
        if (direct) return tx.rollback();
      }

      // Every shift a colleague works in the same week, from today on.
      const week = isoWeekBounds(shift.date);
      const theirs = await tx
        .select({ employeeId: assignments.employeeId, shiftId: assignments.shiftId })
        .from(assignments)
        .innerJoin(shifts, eq(assignments.shiftId, shifts.id))
        .innerJoin(users, eq(assignments.employeeId, users.id))
        .where(
          and(
            between(shifts.date, week.start > today ? week.start : today, week.end),
            ne(assignments.employeeId, employeeId),
            eq(users.role, 'employee'),
          ),
        )
        .orderBy(asc(shifts.date), asc(shifts.startTime), asc(shifts.id));
      const names = await namesOf(tx, [employeeId, ...new Set(theirs.map((t) => t.employeeId))]);

      for (const giveShiftId of ends) {
        const give = (await describeShift(tx, giveShiftId))!;
        for (const { employeeId: otherEmployeeId, shiftId: takeShiftId } of theirs) {
          const take = (await describeShift(tx, takeShiftId))!;
          const input = { employeeId, giveShiftId, otherEmployeeId, takeShiftId };
          if (await swapWorks(tx, input, [...new Set([give.date, take.date])], names)) {
            found.push({
              employeeId,
              employeeName: names.get(employeeId)!,
              otherEmployeeId,
              otherEmployeeName: names.get(otherEmployeeId)!,
              give,
              take,
            });
          }
        }
      }
      tx.rollback();
    });
  } catch (err) {
    if (!(err instanceof TransactionRollbackError)) throw err;
  }

  const rank = (s: SwapDto) => [
    s.give.date === s.take.date ? 0 : 1,
    Math.abs(length(s.give) - length(s.take)),
  ];
  return found
    .sort((a, b) => {
      const [ra, rb] = [rank(a), rank(b)];
      return (
        ra[0]! - rb[0]! ||
        ra[1]! - rb[1]! ||
        a.take.date.localeCompare(b.take.date) ||
        a.take.startTime.localeCompare(b.take.startTime)
      );
    })
    .slice(0, MAX_SUGGESTIONS);
}

/**
 * Makes a swap: both changes or neither. Every rule is checked again, since the schedule may have
 * changed since it was suggested. A tight bike trip is never a reason to refuse.
 */
export function applySwap(input: SwapInput, today: string): Promise<AssignmentDto[]> {
  const { employeeId, giveShiftId, otherEmployeeId, takeShiftId } = input;
  return db.transaction(async (tx) => {
    // Locked as in assignEmployee, shifts before employees, each in id order so that two swaps
    // made at once take turns instead of waiting on each other.
    const locked = await tx
      .select()
      .from(shifts)
      .where(inArray(shifts.id, [giveShiftId, takeShiftId]))
      .orderBy(asc(shifts.id))
      .for('update');
    const people = await tx
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(inArray(users.id, [employeeId, otherEmployeeId]), eq(users.role, 'employee')))
      .orderBy(asc(users.id))
      .for('update');
    const names = new Map(people.map((p) => [p.id, p.name]));

    const fail = (reasons: string[]): never => {
      throw new AppError(409, 'SWAP_CONFLICT', 'The swap could not be made', [{ reasons }]);
    };
    if (locked.length < 2 || people.length < 2 || employeeId === otherEmployeeId) fail(['Shift or employee not found']);
    if (locked.some((s) => s.date < today)) fail(['This day has already passed']);

    const holds = async (who: number, shiftId: number) =>
      (
        await tx
          .select({ id: assignments.id })
          .from(assignments)
          .where(and(eq(assignments.employeeId, who), eq(assignments.shiftId, shiftId)))
      ).length > 0;
    const gone = [];
    if (!(await holds(employeeId, giveShiftId))) gone.push(`${names.get(employeeId)} is no longer on that shift`);
    if (!(await holds(otherEmployeeId, takeShiftId))) gone.push(`${names.get(otherEmployeeId)} is no longer on that shift`);
    if (gone.length > 0) fail(gone);

    const reasons = await swapInto(tx, input, names);
    if (reasons.length > 0) fail(reasons);

    return tx
      .select({ id: assignments.id, shiftId: assignments.shiftId, employeeId: assignments.employeeId })
      .from(assignments)
      .where(
        and(
          inArray(assignments.shiftId, [giveShiftId, takeShiftId]),
          inArray(assignments.employeeId, [employeeId, otherEmployeeId]),
        ),
      )
      .then((rows) =>
        rows.filter(
          (r) =>
            (r.employeeId === employeeId && r.shiftId === takeShiftId) ||
            (r.employeeId === otherEmployeeId && r.shiftId === giveShiftId),
        ),
      );
  });
}
