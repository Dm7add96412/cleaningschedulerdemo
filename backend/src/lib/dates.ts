/**
 * Pure helpers for `YYYY-MM-DD` dates and `HH:MM` times.
 * Only calendar days are computed, never instants, so the server's timezone has no effect.
 */
import {
  addDays as addCalendarDays,
  addMonths as addCalendarMonths,
  endOfISOWeek,
  endOfMonth,
  format,
  getISODay,
  parseISO,
  startOfISOWeek,
  startOfMonth,
} from 'date-fns';

export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const toDateString = (date: Date) => format(date, 'yyyy-MM-dd');

export function toMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours! * 60 + minutes!;
}

/** Times that only touch, such as one ending 08:30 and another starting 08:30, do not overlap. */
export function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return toMinutes(aStart) < toMinutes(bEnd) && toMinutes(bStart) < toMinutes(aEnd);
}

export function durationHours(start: string, end: string): number {
  return (toMinutes(end) - toMinutes(start)) / 60;
}

export function isoWeekday(date: string): IsoWeekday {
  return getISODay(parseISO(date)) as IsoWeekday;
}

/** The Monday and Sunday of the ISO week that contains the date. */
export function isoWeekBounds(date: string): { start: string; end: string } {
  const day = parseISO(date);
  return { start: toDateString(startOfISOWeek(day)), end: toDateString(endOfISOWeek(day)) };
}

/** The first and last days of the calendar month that contains the date. */
export function monthBounds(date: string): { start: string; end: string } {
  const day = parseISO(date);
  return { start: toDateString(startOfMonth(day)), end: toDateString(endOfMonth(day)) };
}

/** The same day of the month that many months on, or the month's last day if it is shorter. */
export function addMonths(date: string, months: number): string {
  return toDateString(addCalendarMonths(parseISO(date), months));
}

export function addDays(date: string, days: number): string {
  return toDateString(addCalendarDays(parseISO(date), days));
}

/** Every date from `from` to `to`, including both. Empty if `to` is before `from`. */
export function eachDate(from: string, to: string): string[] {
  const dates: string[] = [];
  // YYYY-MM-DD strings sort in calendar order.
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  return dates;
}

/** Day and month without leading zeros: `1.12`. */
export function formatDayMonth(date: string): string {
  return format(parseISO(date), 'd.M');
}

/** At most two decimals and no trailing zeros: `36`, `37.5`. */
export function formatHours(hours: number): string {
  return String(Math.round(hours * 100) / 100);
}
