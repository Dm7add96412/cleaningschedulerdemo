import { describe, expect, it } from 'vitest';
import {
  addDays,
  durationHours,
  eachDate,
  formatDayMonth,
  formatHours,
  isoWeekBounds,
  isoWeekday,
  timesOverlap,
  toMinutes,
} from '../src/lib/dates';

describe('times', () => {
  it('converts a time to minutes after midnight', () => {
    expect(toMinutes('00:00')).toBe(0);
    expect(toMinutes('08:30')).toBe(510);
  });

  it('does not treat back-to-back shifts as overlapping, in either order', () => {
    expect(timesOverlap('06:00', '08:30', '08:30', '10:00')).toBe(false);
    expect(timesOverlap('08:30', '10:00', '06:00', '08:30')).toBe(false);
  });

  it('detects partial, contained and identical overlaps', () => {
    expect(timesOverlap('06:00', '09:00', '08:00', '10:00')).toBe(true);
    expect(timesOverlap('06:00', '12:00', '08:00', '10:00')).toBe(true);
    expect(timesOverlap('08:00', '10:00', '08:00', '10:00')).toBe(true);
  });

  it('measures a duration in hours', () => {
    expect(durationHours('06:00', '08:30')).toBe(2.5);
  });
});

describe('dates', () => {
  it('finds the Monday to Sunday week around a date', () => {
    expect(isoWeekBounds('2026-12-01')).toEqual({ start: '2026-11-30', end: '2026-12-06' });
    expect(isoWeekBounds('2026-12-06')).toEqual({ start: '2026-11-30', end: '2026-12-06' });
  });

  it('keeps ISO week 53 together across the year boundary', () => {
    expect(isoWeekBounds('2027-01-01')).toEqual({ start: '2026-12-28', end: '2027-01-03' });
  });

  it('numbers weekdays from Monday (1) to Sunday (7)', () => {
    expect(isoWeekday('2026-11-30')).toBe(1);
    expect(isoWeekday('2026-12-06')).toBe(7);
  });

  it('lists every date in a range, including both ends', () => {
    expect(eachDate('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(eachDate('2026-12-01', '2026-12-01')).toEqual(['2026-12-01']);
    expect(eachDate('2026-12-02', '2026-12-01')).toEqual([]);
  });

  it('adds and subtracts days across daylight saving changes', () => {
    // Finland changes clocks on these Sundays in 2026.
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(addDays('2026-10-26', -2)).toBe('2026-10-24');
  });
});

describe('formatting', () => {
  it('formats a day and month without leading zeros', () => {
    expect(formatDayMonth('2026-12-01')).toBe('1.12');
    expect(formatDayMonth('2027-01-09')).toBe('9.1');
  });

  it('formats hours without a trailing .0', () => {
    expect(formatHours(36)).toBe('36');
    expect(formatHours(37.5)).toBe('37.5');
  });

  it('rounds long fractions to two decimals', () => {
    expect(formatHours(100 / 3)).toBe('33.33');
  });
});
