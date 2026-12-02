import { and, asc, between, count, eq, gte, inArray, lt, lte } from 'drizzle-orm';
import type { AbsenceDto, ScheduleDto, ShiftDto, UserDto } from '@shared/dto';
import { db, type Executor } from '../db/client';
import { absences, assignments, contractSlots, shifts } from '../db/schema';
import { eachDate, isoWeekday } from '../lib/dates';
import { travelWarnings } from './travel';

/** Creates any missing shifts that the contracts require between two dates, including both. */
export async function ensureShifts(from: string, to: string, executor: Executor = db): Promise<void> {
  const slots = await executor.select().from(contractSlots);
  const required = eachDate(from, to).flatMap((date) => {
    const weekday = isoWeekday(date);
    return slots
      .filter((slot) => slot.weekday === weekday)
      .map((slot) => ({
        locationId: slot.locationId,
        contractSlotId: slot.id,
        date,
        startTime: slot.startTime,
        endTime: slot.endTime,
        requiredStaff: slot.requiredStaff,
      }));
  });
  if (required.length === 0) return;
  // The unique (slot, date) constraint skips shifts that exist, even ones another request just made.
  await executor.insert(shifts).values(required).onConflictDoNothing();
}

/** Adds each shift's assignments, keeping the order of the rows. */
export async function toShiftDtos(
  rows: (typeof shifts.$inferSelect)[],
  executor: Executor = db,
): Promise<ShiftDto[]> {
  const shiftIds = rows.map((row) => row.id);
  const assigned = await executor
    .select({ id: assignments.id, shiftId: assignments.shiftId, employeeId: assignments.employeeId })
    .from(assignments)
    .where(inArray(assignments.shiftId, shiftIds))
    .orderBy(asc(assignments.id));
  return rows.map(({ id, locationId, date, startTime, endTime, requiredStaff }) => ({
    id,
    locationId,
    date,
    startTime,
    endTime,
    requiredStaff,
    assignments: assigned.filter((a) => a.shiftId === id),
  }));
}

/** Employees see why they are absent themselves, but only that a colleague is away. */
function toAbsenceDto(row: typeof absences.$inferSelect, viewer: UserDto): AbsenceDto {
  const { id, employeeId, type, startDate, endDate, note } = row;
  const visible = viewer.role === 'manager' || viewer.id === employeeId;
  return {
    id,
    employeeId,
    type: visible ? type : 'absent',
    startDate,
    endDate,
    note: visible ? note : null,
  };
}

export async function getSchedule(from: string, to: string, viewer: UserDto): Promise<ScheduleDto> {
  await ensureShifts(from, to);
  const shiftRows = await db
    .select()
    .from(shifts)
    .where(between(shifts.date, from, to))
    .orderBy(asc(shifts.date), asc(shifts.startTime), asc(shifts.locationId), asc(shifts.id));
  // Any absence that touches the range, even if it starts before it or ends after it.
  const absenceRows = await db
    .select()
    .from(absences)
    .where(and(lte(absences.startDate, to), gte(absences.endDate, from)))
    .orderBy(asc(absences.startDate), asc(absences.employeeId), asc(absences.id));
  return {
    from,
    to,
    shifts: await toShiftDtos(shiftRows),
    absences: absenceRows.map((row) => toAbsenceDto(row, viewer)),
    travelWarnings: viewer.role === 'manager' ? await travelWarnings(db, from, to) : [],
  };
}

/** The dates between two dates, including both, that have a shift still short of people. */
export async function openDays(from: string, to: string): Promise<string[]> {
  await ensureShifts(from, to);
  const rows = await db
    .select({ date: shifts.date })
    .from(shifts)
    .leftJoin(assignments, eq(assignments.shiftId, shifts.id))
    .where(between(shifts.date, from, to))
    .groupBy(shifts.id)
    .having(lt(count(assignments.id), shifts.requiredStaff));
  return [...new Set(rows.map((r) => r.date))].sort();
}
