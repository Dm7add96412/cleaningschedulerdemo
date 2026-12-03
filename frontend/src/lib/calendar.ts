/** Pure calendar helpers. Dates are `YYYY-MM-DD` strings and times are `HH:MM` strings. */
import {
  addDays,
  addMonths,
  addWeeks,
  differenceInCalendarDays,
  endOfISOWeek,
  endOfMonth,
  format,
  getISOWeek,
  parseISO,
  startOfISOWeek,
  startOfMonth,
} from 'date-fns';
import { enGB } from 'date-fns/locale';
import type { AbsenceDto, EmployeeDto, ShiftDto, TravelWarningDto } from '@shared/dto';

export type Range = 'week' | 'month';
export type View = 'location' | 'employee';

export const toDateString = (date: Date) => format(date, 'yyyy-MM-dd');
const formatDate = (date: string, pattern: string) => format(parseISO(date), pattern, { locale: enGB });

/** The 7 days, Monday to Sunday, of the week that contains the date. */
export function weekDays(date: string): string[] {
  const monday = startOfISOWeek(parseISO(date));
  return Array.from({ length: 7 }, (_, i) => toDateString(addDays(monday, i)));
}

/** The whole Monday-to-Sunday weeks that cover the date's month: 4 to 6 rows. */
export function monthGrid(date: string): string[][] {
  const day = parseISO(date);
  const last = toDateString(endOfISOWeek(endOfMonth(day)));
  const weeks: string[][] = [];
  let monday = startOfISOWeek(startOfMonth(day));
  while (toDateString(monday) <= last) {
    weeks.push(weekDays(toDateString(monday)));
    monday = addWeeks(monday, 1);
  }
  return weeks;
}

/** The first and last dates visible, which is what the schedule is fetched for. */
export function rangeFor(range: Range, date: string): { from: string; to: string } {
  const days = range === 'week' ? weekDays(date) : monthGrid(date).flat();
  return { from: days[0]!, to: days.at(-1)! };
}

export function step(range: Range, date: string, direction: -1 | 1): string {
  const add = range === 'week' ? addWeeks : addMonths;
  return toDateString(add(parseISO(date), direction));
}

/** `Week 49` */
export const weekNumberLabel = (date: string) => `Week ${getISOWeek(parseISO(date))}`;

/** `30 Nov – 6 Dec 2026`, with the first year too when the week spans two. */
export function weekDatesLabel(date: string): string {
  const { from, to } = rangeFor('week', date);
  const spansYears = from.slice(0, 4) !== to.slice(0, 4);
  const start = formatDate(from, spansYears ? 'd MMM yyyy' : 'd MMM');
  return `${start} – ${formatDate(to, 'd MMM yyyy')}`;
}

/** `Week 49 · 30 Nov – 6 Dec 2026` */
export const weekLabel = (date: string) => `${weekNumberLabel(date)} · ${weekDatesLabel(date)}`;

export const monthLabel = (date: string) => formatDate(date, 'MMMM yyyy');
export const shortDate = (date: string) => formatDate(date, 'd.M');
export const dayHeader = (date: string) => `${formatDate(date, 'EEE')} ${shortDate(date)}`;

/** The longest range the server returns in one request. */
const MAX_SCHEDULE_DAYS = 42;

/** As few ranges as the server accepts that together cover all the dates. */
export function dateWindows(dates: string[]): { from: string; to: string }[] {
  const windows: { from: string; to: string }[] = [];
  for (const date of [...dates].sort()) {
    const current = windows.at(-1);
    if (current && differenceInCalendarDays(parseISO(date), parseISO(current.from)) < MAX_SCHEDULE_DAYS) {
      current.to = date;
    } else {
      windows.push({ from: date, to: date });
    }
  }
  return windows;
}

export function shiftStatus(shift: ShiftDto): 'unfilled' | 'partial' | 'filled' {
  if (shift.assignments.length === 0) return 'unfilled';
  return shift.assignments.length < shift.requiredStaff ? 'partial' : 'filled';
}

/**
 * Whether any shift in the viewed week or month still needs people. A month's grid also shows
 * days of the months around it, and those do not count.
 */
export function hasOpenShifts(shifts: ShiftDto[], range: Range, date: string): boolean {
  return shifts.some(
    (s) => shiftStatus(s) !== 'filled' && (range === 'week' || s.date.startsWith(date.slice(0, 7))),
  );
}

/**
 * Who is absent at some point in the viewed week or calendar month. As with open shifts, the
 * days of neighbouring months in a month's grid do not count.
 */
export function absentEmployeeIds(absences: AbsenceDto[], range: Range, date: string): Set<number> {
  const month = date.slice(0, 7);
  // YYYY-MM-DD strings sort in calendar order, so "-31" bounds even the shorter months.
  const { from, to } = range === 'week' ? rangeFor('week', date) : { from: `${month}-01`, to: `${month}-31` };
  return new Set(absences.filter((a) => a.startDate <= to && a.endDate >= from).map((a) => a.employeeId));
}

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Shifts that start before noon belong to the morning row, the rest to the evening row. */
export const isMorningShift = (shift: ShiftDto) => toMinutes(shift.startTime) < 12 * 60;

export const shiftHours = (shift: ShiftDto) => (toMinutes(shift.endTime) - toMinutes(shift.startTime)) / 60;

/** At most two decimals and no trailing zeros, matching the server's messages. */
export const formatHours = (hours: number) => String(Math.round(hours * 100) / 100);

export const mapsUrl = (address: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

/**
 * The tight-trip messages for one shift card. In a person's row, only that person's; elsewhere
 * everyone's, each starting with the person's name.
 */
export function travelMessagesFor(
  warnings: TravelWarningDto[],
  shiftId: number,
  employees: EmployeeDto[],
  rowEmployeeId?: number,
): string[] {
  return warnings
    .filter((w) => w.fromShiftId === shiftId || w.toShiftId === shiftId)
    .filter((w) => rowEmployeeId === undefined || w.employeeId === rowEmployeeId)
    .map((w) =>
      rowEmployeeId === undefined ? `${employees.find((e) => e.id === w.employeeId)?.name}: ${w.message}` : w.message,
    );
}

/** The open places Autofill covers: never before today, and only a month's own days. */
export interface AutofillScope {
  from: string;
  to: string;
  locationId?: number;
  /** The Location view's location filter: only these locations. */
  locationIds?: number[];
}

/** `places` are the locations the filter chose; none is every location. */
export function autofillScope(
  range: Range,
  date: string,
  focus: 'all' | number,
  today: string,
  places: number[] = [],
): AutofillScope {
  const days =
    range === 'week'
      ? weekDays(date)
      : [toDateString(startOfMonth(parseISO(date))), toDateString(endOfMonth(parseISO(date)))];
  const first = days[0]!;
  const scope: AutofillScope = { from: first > today ? first : today, to: days.at(-1)! };
  if (range === 'month' && focus !== 'all') return { ...scope, locationId: focus };
  return places.length > 0 ? { ...scope, locationIds: places } : scope;
}

/** Whether a shift is at the scope's location, or one of its locations. */
const atScopeLocation = (shift: ShiftDto, { locationId, locationIds }: AutofillScope) =>
  (locationId === undefined || shift.locationId === locationId) &&
  (locationIds === undefined || locationIds.includes(shift.locationId));

/** How many people the shifts in the scope still need. */
export function openPlacesIn(shifts: ShiftDto[], scope: AutofillScope): number {
  const { from, to } = scope;
  return shifts
    .filter((s) => s.date >= from && s.date <= to && atScopeLocation(s, scope))
    .reduce((n, s) => n + Math.max(0, s.requiredStaff - s.assignments.length), 0);
}

/**
 * The shifts in the scope that Clear shifts would take someone off: anyone, or only the chosen
 * people. Shifts that have started by `now` (a date and an HH:MM time) are kept, as the server keeps them.
 */
export function clearableShifts(
  shifts: ShiftDto[],
  scope: AutofillScope,
  people: number[],
  now: { date: string; time: string },
): ShiftDto[] {
  const { from, to } = scope;
  const chosen = new Set(people);
  return shifts.filter(
    (s) =>
      s.date >= from &&
      s.date <= to &&
      (s.date > now.date || (s.date === now.date && s.startTime > now.time)) &&
      atScopeLocation(s, scope) &&
      s.assignments.some((a) => chosen.size === 0 || chosen.has(a.employeeId)),
  );
}
