import { and, asc, between, eq, inArray, ne, sql, TransactionRollbackError } from 'drizzle-orm';
import type { AssignmentDto, SwapDto, SwapShiftDto } from '@shared/dto';
import { config } from '../config';
import { db, type Executor } from '../db/client';
import { assignments, locations, shifts, users } from '../db/schema';
import { isoWeekBounds, timesOverlap, toMinutes } from '../lib/dates';
import { AppError } from '../lib/errors';
import { findTightTrips } from '../lib/travel';
import { getSuggestions, unavailabilityReasons } from './availability';
import { tripShiftsOf } from './travel';

/**
 * The employee gives `giveShiftId` to the other employee and takes their `takeShiftId`; without
 * `takeShiftId` it is a hand-over, and the employee takes nothing back.
 */
export interface SwapInput {
  employeeId: number;
  giveShiftId: number;
  otherEmployeeId: number;
  takeShiftId?: number;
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
  if (takeShiftId !== undefined) await leave(otherEmployeeId, takeShiftId);

  const reasonsFor = async (who: number, shiftId: number) =>
    (await unavailabilityReasons(executor, shiftId, who)).map((r) => `${names.get(who)}: ${r}`);
  const reasons = [
    ...(takeShiftId === undefined ? [] : await reasonsFor(employeeId, takeShiftId)),
    ...(await reasonsFor(otherEmployeeId, giveShiftId)),
  ];
  if (reasons.length === 0) {
    await executor.insert(assignments).values([
      ...(takeShiftId === undefined ? [] : [{ shiftId: takeShiftId, employeeId }]),
      { shiftId: giveShiftId, employeeId: otherEmployeeId },
    ]);
  }
  return reasons;
}

/**
 * Runs the work, then undoes it, and returns what it found. Its own savepoint is rolled back and
 * released each time: a nested transaction's rollback leaves its savepoint open, and checking many
 * swaps would then nest them ever deeper.
 */
export async function tryThenUndo<T>(tx: Executor, work: () => Promise<T>): Promise<T> {
  await tx.execute(sql`savepoint swap_try`);
  try {
    return await work();
  } finally {
    await tx.execute(sql`rollback to savepoint swap_try`);
    await tx.execute(sql`release savepoint swap_try`);
  }
}

/** Whether a swap breaks no rule and leaves neither person a tight trip on the days it touches. */
function swapWorks(tx: Executor, input: SwapInput, dates: string[], names: Map<number, string>): Promise<boolean> {
  return tryThenUndo(tx, async () => {
    if ((await swapInto(tx, input, names)).length > 0) return false;
    for (const who of [input.employeeId, input.otherEmployeeId]) {
      for (const date of dates) {
        if (findTightTrips(await tripShiftsOf(tx, who, date), config.travel).length > 0) return false;
      }
    }
    return true;
  });
}

/**
 * Ways to remove the employee's tight trip involving the shift, at most 3, best first: hand-overs
 * of one of its two shifts to someone free (fewest hours first), then two-person swaps. Empty
 * when there is no such trip or its day has passed. Changes nothing.
 */
export async function suggestSwaps(employeeId: number, shiftId: number, today: string): Promise<SwapDto[]> {
  const found: SwapDto[] = [];
  const handOvers: { hours: number; fix: SwapDto }[] = [];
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
      // Hand-overs: someone free takes one end, without a tight trip of their own there, and the
      // employee is left with none that day.
      const day = await tripShiftsOf(tx, employeeId, shift.date);
      const ownName = (await namesOf(tx, [employeeId])).get(employeeId)!;
      for (const end of ends) {
        const leftOver = findTightTrips(
          day.filter((d) => d.shiftId !== end),
          config.travel,
        );
        if (leftOver.length > 0) continue;
        const give = (await describeShift(tx, end))!;
        for (const free of await getSuggestions(end, tx)) {
          if (!free.available || free.travelWarning !== null) continue;
          handOvers.push({
            hours: free.weekHours,
            fix: {
              employeeId,
              employeeName: ownName,
              otherEmployeeId: free.employeeId,
              otherEmployeeName: free.name,
              give,
              take: null,
            },
          });
        }
      }
      // Enough simple fixes: no need for the long search for swaps.
      if (handOvers.length >= MAX_SUGGESTIONS) return tx.rollback();

      // Every shift a colleague works in the same week, from today on, with where and when it is.
      const week = isoWeekBounds(shift.date);
      const theirs = await tx
        .select({
          employeeId: assignments.employeeId,
          shiftId: shifts.id,
          date: shifts.date,
          startTime: shifts.startTime,
          endTime: shifts.endTime,
          locationName: locations.name,
        })
        .from(assignments)
        .innerJoin(shifts, eq(assignments.shiftId, shifts.id))
        .innerJoin(locations, eq(shifts.locationId, locations.id))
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
      // The employee's own shifts in the week, to skip at once what they could never take.
      const own = await tx
        .select({ shiftId: shifts.id, date: shifts.date, startTime: shifts.startTime, endTime: shifts.endTime })
        .from(assignments)
        .innerJoin(shifts, eq(assignments.shiftId, shifts.id))
        .where(and(eq(assignments.employeeId, employeeId), between(shifts.date, week.start, week.end)));

      for (const giveShiftId of ends) {
        const give = (await describeShift(tx, giveShiftId))!;
        const kept = own.filter((o) => o.shiftId !== giveShiftId);
        for (const { employeeId: otherEmployeeId, ...take } of theirs) {
          // Cheap refusals the full check would also make: the employee is on that shift already
          // or busy then, or the colleague is already on the shift they would get.
          const clash = kept.some(
            (o) =>
              o.shiftId === take.shiftId ||
              (o.date === take.date && timesOverlap(o.startTime, o.endTime, take.startTime, take.endTime)),
          );
          const alreadyThere = theirs.some((t) => t.employeeId === otherEmployeeId && t.shiftId === giveShiftId);
          if (clash || alreadyThere) continue;

          const input = { employeeId, giveShiftId, otherEmployeeId, takeShiftId: take.shiftId };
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

  // Swaps are only ever found with a `take`.
  const take = (s: SwapDto) => s.take!;
  const swapRank = (s: SwapDto) => [s.give.date === take(s).date ? 0 : 1, Math.abs(length(s.give) - length(take(s)))];
  const swaps = found.sort((a, b) => {
    const [ra, rb] = [swapRank(a), swapRank(b)];
    return (
      ra[0]! - rb[0]! ||
      ra[1]! - rb[1]! ||
      take(a).date.localeCompare(take(b).date) ||
      take(a).startTime.localeCompare(take(b).startTime)
    );
  });
  const simple = handOvers
    .sort((a, b) => a.hours - b.hours || a.fix.give.startTime.localeCompare(b.fix.give.startTime))
    .map((h) => h.fix);
  return [...simple, ...swaps].slice(0, MAX_SUGGESTIONS);
}

/**
 * Makes a swap or a hand-over: every change or none. Every rule is checked again, since the
 * schedule may have changed since it was suggested. A tight bike trip is never a reason to refuse.
 */
export function applySwap(input: SwapInput, today: string): Promise<AssignmentDto[]> {
  const { employeeId, giveShiftId, otherEmployeeId, takeShiftId } = input;
  const shiftIds = takeShiftId === undefined ? [giveShiftId] : [giveShiftId, takeShiftId];
  return db.transaction(async (tx) => {
    // Locked as in assignEmployee, shifts before employees, each in id order so that two swaps
    // made at once take turns instead of waiting on each other.
    const locked = await tx
      .select()
      .from(shifts)
      .where(inArray(shifts.id, shiftIds))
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
    if (locked.length < shiftIds.length || people.length < 2 || employeeId === otherEmployeeId) fail(['Shift or employee not found']);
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
    if (takeShiftId !== undefined && !(await holds(otherEmployeeId, takeShiftId))) gone.push(`${names.get(otherEmployeeId)} is no longer on that shift`);
    if (gone.length > 0) fail(gone);

    const reasons = await swapInto(tx, input, names);
    if (reasons.length > 0) fail(reasons);

    return tx
      .select({ id: assignments.id, shiftId: assignments.shiftId, employeeId: assignments.employeeId })
      .from(assignments)
      .where(
        and(
          inArray(assignments.shiftId, shiftIds),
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
