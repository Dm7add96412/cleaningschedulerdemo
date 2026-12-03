import { describe, expect, it } from 'vitest';
import type { ShiftDto } from '@shared/dto';
import {
  absentEmployeeIds,
  autofillScope,
  dayHeader,
  formatHours,
  mapsUrl,
  monthGrid,
  monthLabel,
  openPlacesIn,
  rangeFor,
  shiftHours,
  shiftStatus,
  shortDate,
  step,
  weekDays,
  weekLabel,
  clearableShifts,
} from './calendar';
import { makeShift } from '../test/fixtures';

const shift = (assigned: number, requiredStaff = 2): ShiftDto => ({
  id: 1,
  locationId: 1,
  date: '2026-12-01',
  startTime: '06:00',
  endTime: '08:30',
  requiredStaff,
  assignments: Array.from({ length: assigned }, (_, i) => ({ id: i + 1, shiftId: 1, employeeId: i + 1 })),
});

describe('labels', () => {
  it('labels a week with its ISO number and dates', () => {
    expect(weekLabel('2026-12-01')).toBe('Week 49 · 30 Nov – 6 Dec 2026');
  });

  // Review Focus 5.
  it('shows both years for ISO week 53, which crosses into 2027', () => {
    expect(weekLabel('2026-12-30')).toBe('Week 53 · 28 Dec 2026 – 3 Jan 2027');
    expect(weekLabel('2027-01-02')).toBe('Week 53 · 28 Dec 2026 – 3 Jan 2027');
    expect(weekLabel('2027-01-04')).toBe('Week 1 · 4 Jan – 10 Jan 2027');
  });

  it('labels months and days', () => {
    expect(monthLabel('2026-12-15')).toBe('December 2026');
    expect(shortDate('2026-11-30')).toBe('30.11');
    expect(shortDate('2027-01-05')).toBe('5.1');
    expect(dayHeader('2026-11-30')).toBe('Mon 30.11');
  });
});

describe('ranges', () => {
  it('lists the Monday to Sunday of a week', () => {
    expect(weekDays('2026-12-06')).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
  });

  it('builds a month as whole weeks from Monday', () => {
    const december = monthGrid('2026-12-15');
    expect(december).toHaveLength(5);
    expect(december.every((week) => week.length === 7)).toBe(true);
    expect(monthGrid('2027-02-10')).toHaveLength(4);
    expect(monthGrid('2026-08-10')).toHaveLength(6);
  });

  it('fetches exactly what is shown', () => {
    expect(rangeFor('week', '2026-12-30')).toEqual({ from: '2026-12-28', to: '2027-01-03' });
    expect(rangeFor('month', '2026-12-15')).toEqual({ from: '2026-11-30', to: '2027-01-03' });
    expect(rangeFor('month', '2027-01-15')).toEqual({ from: '2026-12-28', to: '2027-01-31' });
  });

  it('steps by a week or a month, across the year boundary', () => {
    expect(step('week', '2026-12-30', 1)).toBe('2027-01-06');
    expect(step('week', '2027-01-06', -1)).toBe('2026-12-30');
    expect(step('month', '2026-12-15', 1)).toBe('2027-01-15');
    expect(step('month', '2027-01-31', 1)).toBe('2027-02-28');
  });
});

describe('shifts', () => {
  it('reports how well a shift is staffed', () => {
    expect([0, 1, 2].map((n) => shiftStatus(shift(n)))).toEqual(['unfilled', 'partial', 'filled']);
  });

  it('measures and formats hours', () => {
    expect(shiftHours(shift(0))).toBe(2.5);
    expect(formatHours(22.5)).toBe('22.5');
    expect(formatHours(36)).toBe('36');
    expect(formatHours(100 / 3)).toBe('33.33');
  });

  it('links to a map search for an address', () => {
    expect(mapsUrl('Kaarlenväylä 3, 90100 Oulu')).toBe(
      'https://www.google.com/maps/search/?api=1&query=Kaarlenv%C3%A4yl%C3%A4%203%2C%2090100%20Oulu',
    );
  });
});

describe('who is absent', () => {
  const absence = (employeeId: number, startDate: string, endDate: string) => ({
    id: employeeId,
    employeeId,
    type: 'sick' as const,
    startDate,
    endDate,
    note: null,
  });

  it('counts each person once for the week, including absences that only touch it', () => {
    const list = [
      absence(2, '2026-12-01', '2026-12-01'),
      absence(2, '2026-12-03', '2026-12-04'),
      absence(3, '2026-11-20', '2026-11-30'),
      absence(4, '2026-12-06', '2026-12-20'),
      absence(5, '2026-12-07', '2026-12-08'),
    ];
    expect([...absentEmployeeIds(list, 'week', '2026-12-02')].sort()).toEqual([2, 3, 4]);
  });

  it('counts the calendar month only, not the greyed days around it', () => {
    const list = [
      absence(2, '2026-11-30', '2026-11-30'),
      absence(3, '2026-11-30', '2026-12-01'),
      absence(4, '2026-12-31', '2027-01-02'),
      absence(5, '2027-01-01', '2027-01-03'),
    ];
    expect([...absentEmployeeIds(list, 'month', '2026-12-15')].sort()).toEqual([3, 4]);
  });
});

describe('autofillScope', () => {
  it('covers the rest of the week on screen, from today', () => {
    expect(autofillScope('week', '2026-12-09', 'all', '2026-12-10')).toEqual({ from: '2026-12-10', to: '2026-12-13' });
    expect(autofillScope('week', '2026-12-09', 'all', '2026-12-01')).toEqual({ from: '2026-12-07', to: '2026-12-13' });
  });

  it("covers only the month's own days, and the chosen location", () => {
    expect(autofillScope('month', '2026-12-15', 3, '2026-11-20')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
      locationId: 3,
    });
  });

  it('is empty once the whole range has passed', () => {
    const scope = autofillScope('week', '2026-12-09', 'all', '2026-12-14');
    expect(scope.from > scope.to).toBe(true);
  });
});

describe('openPlacesIn', () => {
  const at = (id: number, locationId: number, date: string, assigned: number, requiredStaff: number): ShiftDto => ({
    id,
    locationId,
    date,
    startTime: '06:00',
    endTime: '08:00',
    requiredStaff,
    assignments: Array.from({ length: assigned }, (_, i) => ({ id: id * 10 + i, shiftId: id, employeeId: i + 1 })),
  });
  const shifts = [
    at(1, 1, '2026-12-06', 0, 1), // before the scope
    at(2, 1, '2026-12-07', 1, 3), // 2 open
    at(3, 2, '2026-12-08', 0, 1), // 1 open, at another location
    at(4, 1, '2026-12-09', 1, 1), // full
  ];

  it('counts the open places in the scope', () => {
    expect(openPlacesIn(shifts, { from: '2026-12-07', to: '2026-12-13' })).toBe(3);
    expect(openPlacesIn(shifts, { from: '2026-12-07', to: '2026-12-13', locationId: 1 })).toBe(2);
    expect(openPlacesIn(shifts, { from: '2026-12-14', to: '2026-12-13' })).toBe(0);
  });
});

describe('clearableShifts', () => {
  const scope = { from: '2026-12-09', to: '2026-12-13' };
  const now = { date: '2026-12-09', time: '12:00' };
  const ids = (shifts: ShiftDto[]) => shifts.map((s) => s.id);

  it('keeps shifts that have started, and those nobody is on', () => {
    const shifts = [
      makeShift(1, 1, '2026-12-09', [2], { startTime: '06:00' }),
      makeShift(2, 1, '2026-12-09', [2], { startTime: '18:00' }),
      makeShift(3, 1, '2026-12-10', [2]),
      makeShift(4, 1, '2026-12-10'),
    ];
    expect(ids(clearableShifts(shifts, scope, [], now))).toEqual([2, 3]);
  });

  it('counts only shifts with a chosen person on them, at the scope’s locations', () => {
    const shifts = [makeShift(1, 1, '2026-12-10', [2]), makeShift(2, 1, '2026-12-10', [3]), makeShift(3, 2, '2026-12-10', [2])];
    expect(ids(clearableShifts(shifts, { ...scope, locationIds: [1] }, [2], now))).toEqual([1]);
  });
});
