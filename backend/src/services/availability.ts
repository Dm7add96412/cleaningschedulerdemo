import { and, asc, between, eq, gte, lt, lte } from 'drizzle-orm';
import type { SuggestionDto } from '@shared/dto';
import { db, type Executor } from '../db/client';
import { absences, assignments, locations, shifts, users } from '../db/schema';
import { formatDayMonth, formatHours, isoWeekBounds, timesOverlap, toMinutes } from '../lib/dates';
import { AppError } from '../lib/errors';
import { compareCandidates } from '../lib/ranking';
import { findTightTrips, type TripShift } from '../lib/travel';
import { config } from '../config';
import { tripShiftsOf } from './travel';

type Shift = typeof shifts.$inferSelect;

export async function findShift(executor: Executor, shiftId: number): Promise<Shift> {
  const [shift] = await executor.select().from(shifts).where(eq(shifts.id, shiftId));
  if (!shift) throw new AppError(404, 'NOT_FOUND', 'Shift not found');
  return shift;
}

/** The employee's assigned shifts in the ISO week of a date, with location names. */
function weekShifts(executor: Executor, employeeId: number, date: string) {
  const { start, end } = isoWeekBounds(date);
  return executor
    .select({
      shiftId: shifts.id,
      date: shifts.date,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      locationName: locations.name,
    })
    .from(assignments)
    .innerJoin(shifts, eq(assignments.shiftId, shifts.id))
    .innerJoin(locations, eq(shifts.locationId, locations.id))
    .where(and(eq(assignments.employeeId, employeeId), between(shifts.date, start, end)))
    .orderBy(asc(shifts.date), asc(shifts.startTime), asc(shifts.id));
}

/** Summed in whole minutes, so that rounding errors can never push a total over the limit. */
function totalMinutes(worked: { startTime: string; endTime: string }[]): number {
  return worked.reduce((sum, s) => sum + toMinutes(s.endTime) - toMinutes(s.startTime), 0);
}

/**
 * Why the employee cannot take the shift (scheduling rules 1, 2 and 4), one line per reason.
 * An empty list means they can. Whether the shift is full is a separate question.
 */
export async function unavailabilityReasons(tx: Executor, shiftId: number, employeeId: number): Promise<string[]> {
  const shift = await findShift(tx, shiftId);
  const [employee] = await tx
    .select({ maxWeeklyHours: users.maxWeeklyHours })
    .from(users)
    .where(eq(users.id, employeeId));
  const worked = await weekShifts(tx, employeeId, shift.date);
  const alreadyOnShift = worked.some((s) => s.shiftId === shiftId);

  const reasons: string[] = [];
  if (alreadyOnShift) reasons.push('Already on this shift');

  const covering = await tx
    .select()
    .from(absences)
    .where(
      and(
        eq(absences.employeeId, employeeId),
        lte(absences.startDate, shift.date),
        gte(absences.endDate, shift.date),
      ),
    )
    .orderBy(asc(absences.startDate), asc(absences.id));
  for (const absence of covering) {
    const label = absence.type === 'sick' ? 'Sick leave' : 'Holiday';
    reasons.push(`${label} ${formatDayMonth(absence.startDate)}–${formatDayMonth(absence.endDate)}`);
  }

  for (const other of worked) {
    const clashes =
      other.shiftId !== shiftId &&
      other.date === shift.date &&
      timesOverlap(other.startTime, other.endTime, shift.startTime, shift.endTime);
    if (clashes) reasons.push(`Busy: ${other.locationName} ${other.startTime}–${other.endTime}`);
  }

  // Someone already on the shift has its hours counted, so adding them again would be wrong.
  const limit = employee?.maxWeeklyHours;
  if (!alreadyOnShift && limit != null) {
    const total = (totalMinutes(worked) + totalMinutes([shift])) / 60;
    if (total > limit) {
      reasons.push(`Would exceed weekly hours (${formatHours(total)} / ${formatHours(limit)} h)`);
    }
  }
  return reasons;
}

/**
 * The tight bike trips the employee would have if they took the shift, as one line, or null.
 * Only trips to or from this shift count.
 */
async function travelWarningFor(executor: Executor, shift: Shift, employeeId: number): Promise<string | null> {
  const [location] = await executor.select().from(locations).where(eq(locations.id, shift.locationId));
  const here: TripShift = {
    shiftId: shift.id,
    date: shift.date,
    startTime: shift.startTime,
    endTime: shift.endTime,
    locationName: location!.name,
    coords:
      location!.latitude === null || location!.longitude === null
        ? null
        : { latitude: location!.latitude, longitude: location!.longitude },
  };
  const others = (await tripShiftsOf(executor, employeeId, shift.date)).filter((s) => s.shiftId !== shift.id);
  const trips = findTightTrips([...others, here], config.travel).filter(
    (t) => t.fromShiftId === shift.id || t.toShiftId === shift.id,
  );
  return trips.length > 0 ? trips.map((t) => t.message).join('; ') : null;
}

/**
 * Every employee for one shift: available ones ranked, then unavailable ones with their reasons.
 * Takes an executor so that autofill can ask inside its transaction.
 */
export async function getSuggestions(shiftId: number, executor: Executor = db): Promise<SuggestionDto[]> {
  const shift = await findShift(executor, shiftId);
  const employees = await executor.select().from(users).where(eq(users.role, 'employee'));
  const earlierHere = await executor
    .selectDistinct({ employeeId: assignments.employeeId })
    .from(assignments)
    .innerJoin(shifts, eq(assignments.shiftId, shifts.id))
    .where(and(eq(shifts.locationId, shift.locationId), lt(shifts.date, shift.date)));
  const familiar = new Set(earlierHere.map((row) => row.employeeId));

  // A few queries per employee is fine for a team of this size, and it keeps one copy of the rules.
  const suggestions = await Promise.all(
    employees.map(async ({ id, name, color }): Promise<SuggestionDto> => {
      const reasons = await unavailabilityReasons(executor, shiftId, id);
      const available = reasons.length === 0;
      return {
        employeeId: id,
        name,
        color,
        available,
        weekHours: totalMinutes(await weekShifts(executor, id, shift.date)) / 60,
        workedHereBefore: familiar.has(id),
        travelWarning: available ? await travelWarningFor(executor, shift, id) : null,
        reasons,
      };
    }),
  );

  return [
    ...suggestions.filter((s) => s.available).sort(compareCandidates),
    ...suggestions.filter((s) => !s.available).sort((a, b) => a.name.localeCompare(b.name, 'fi')),
  ];
}
