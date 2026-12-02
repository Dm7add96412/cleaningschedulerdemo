import { and, asc, between, count, countDistinct, eq, TransactionRollbackError } from 'drizzle-orm';
import type { AutofillPlaceDto, PeriodDto, PlannerPeriodsDto, PlannerPreviewDto } from '@shared/dto';
import { db, type Executor } from '../db/client';
import { assignments, shifts, users } from '../db/schema';
import { addDays, addMonths, durationHours, isoWeekBounds, isoWeekday, monthBounds } from '../lib/dates';
import { AppError } from '../lib/errors';
import { compareCandidates } from '../lib/ranking';
import { getSuggestions } from './availability';
import { ensureShifts } from './shifts';

/** How far ahead the planner looks. */
const WEEKS_AHEAD = 8;
const MONTHS_AHEAD = 3;

/** The period has shifts, and nobody on any of them. */
export async function isEmptyPeriod(executor: Executor, { from, to }: PeriodDto): Promise<boolean> {
  const [counts] = await executor
    .select({ shifts: countDistinct(shifts.id), staffed: countDistinct(assignments.shiftId) })
    .from(shifts)
    .leftJoin(assignments, eq(assignments.shiftId, shifts.id))
    .where(and(between(shifts.date, from, to)));
  return counts!.shifts > 0 && counts!.staffed === 0;
}

/** The weeks after this one and the months after this one that the planner looks at. */
function upcoming(today: string): { weeks: PeriodDto[]; months: PeriodDto[] } {
  const thisMonday = isoWeekBounds(today).start;
  const weeks = Array.from({ length: WEEKS_AHEAD }, (_, i) => {
    const from = addDays(thisMonday, 7 * (i + 1));
    return { from, to: addDays(from, 6) };
  });
  const firstOfMonth = monthBounds(today).start;
  const months = Array.from({ length: MONTHS_AHEAD }, (_, i) => {
    const { start, end } = monthBounds(addMonths(firstOfMonth, i + 1));
    return { from: start, to: end };
  });
  return { weeks, months };
}

/** Empty future weeks and months, and next week if nobody is planned on it yet. */
export async function plannerPeriods(today: string): Promise<PlannerPeriodsDto> {
  const { weeks, months } = upcoming(today);
  const last = [...weeks, ...months].map((p) => p.to).sort().at(-1)!;
  // The contracts' shifts may not exist yet that far ahead.
  await ensureShifts(weeks[0]!.from, last);

  const emptyOf = async (periods: PeriodDto[]) => {
    const found: PeriodDto[] = [];
    for (const period of periods) if (await isEmptyPeriod(db, period)) found.push(period);
    return found;
  };
  const emptyWeeks = await emptyOf(weeks);
  const nextWeek = weeks[0]!;
  return {
    weeks: emptyWeeks,
    months: await emptyOf(months),
    nextWeekEmpty: emptyWeeks.some((w) => w.from === nextWeek.from) ? nextWeek : null,
  };
}

/** Whether the dates are a whole ISO week or a whole calendar month. */
export function isWholePeriod({ from, to }: PeriodDto): boolean {
  const wholeWeek = isoWeekday(from) === 1 && to === addDays(from, 6);
  const month = monthBounds(from);
  return wholeWeek || (from === month.start && to === month.end);
}

/** The week before a week, or the month before a month. */
function previousPeriod(period: PeriodDto): PeriodDto {
  if (isoWeekday(period.from) === 1 && period.to === addDays(period.from, 6)) {
    return { from: addDays(period.from, -7), to: addDays(period.to, -7) };
  }
  const { start, end } = monthBounds(addMonths(period.from, -1));
  return { from: start, to: end };
}

/** Each employee's hours in the period, including those with none. */
async function hoursIn(period: PeriodDto): Promise<Map<number, number>> {
  const hours = new Map<number, number>();
  for (const { id } of await db.select({ id: users.id }).from(users).where(eq(users.role, 'employee'))) hours.set(id, 0);
  const worked = await db
    .select({ employeeId: assignments.employeeId, startTime: shifts.startTime, endTime: shifts.endTime })
    .from(assignments)
    .innerJoin(shifts, eq(assignments.shiftId, shifts.id))
    .where(between(shifts.date, period.from, period.to));
  for (const w of worked) {
    if (hours.has(w.employeeId)) hours.set(w.employeeId, hours.get(w.employeeId)! + durationHours(w.startTime, w.endTime));
  }
  return hours;
}

/**
 * Proposes a person for every place of an empty, future week or month, evening out the hours:
 * people are ranked as in the "Available" list, except that their hours are the running total of
 * the previous period's and those planned so far. Each proposal is inserted as it is made, so the
 * rules see it (busy, weekly limit, bike trips); at the end everything is rolled back.
 */
export async function previewPlan(period: PeriodDto, today: string): Promise<PlannerPreviewDto> {
  if (period.from <= today) throw new AppError(409, 'PERIOD_STARTED', 'This period has already begun');
  await ensureShifts(period.from, period.to);
  if (!(await isEmptyPeriod(db, period))) {
    throw new AppError(409, 'PERIOD_NOT_EMPTY', 'Someone is already planned in this period');
  }

  const previous = await hoursIn(previousPeriod(period));
  const running = new Map(previous);
  const places: AutofillPlaceDto[] = [];
  try {
    await db.transaction(async (tx) => {
      const open = await tx
        .select()
        .from(shifts)
        .where(between(shifts.date, period.from, period.to))
        .orderBy(asc(shifts.date), asc(shifts.startTime), asc(shifts.locationId), asc(shifts.id));
      for (const shift of open) {
        const [{ taken }] = (await tx
          .select({ taken: count() })
          .from(assignments)
          .where(eq(assignments.shiftId, shift.id))) as [{ taken: number }];
        for (let i = taken; i < shift.requiredStaff; i++) {
          const ranked = (await getSuggestions(shift.id, tx))
            .filter((s) => s.available)
            .map((s) => ({ ...s, weekHours: running.get(s.employeeId) ?? 0 }))
            .sort(compareCandidates);
          const [proposed = null, ...alternatives] = ranked;
          places.push({ shiftId: shift.id, proposed, alternatives });
          if (proposed) {
            await tx.insert(assignments).values({ shiftId: shift.id, employeeId: proposed.employeeId });
            running.set(proposed.employeeId, (running.get(proposed.employeeId) ?? 0) + durationHours(shift.startTime, shift.endTime));
          }
        }
      }
      tx.rollback();
    });
  } catch (err) {
    if (!(err instanceof TransactionRollbackError)) throw err;
  }
  return { previousHours: [...previous].map(([employeeId, hours]) => ({ employeeId, hours })), places };
}
