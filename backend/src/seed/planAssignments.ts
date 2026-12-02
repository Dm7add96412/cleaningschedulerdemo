import { durationHours, isoWeekBounds, timesOverlap } from '../lib/dates';
import { compareCandidates, type Candidate } from '../lib/ranking';

export interface PlanShift {
  id: number;
  locationId: number;
  date: string;
  startTime: string;
  endTime: string;
  requiredStaff: number;
}

export interface PlanEmployee {
  id: number;
  name: string;
  maxWeeklyHours: number;
  homeLocationIds: number[];
}

export interface PlanOptions {
  seed: number;
  /** The share of places left empty between the two dates below, including both. */
  unfilledRatio: number;
  unfilledFrom: string;
  unfilledTo: string;
  absences: { employeeId: number; startDate: string; endDate: string }[];
}

/**
 * How many hours ahead of the least busy candidate someone may be and still get a shift at a
 * home location. Larger gives more continuity; smaller spreads the hours more evenly.
 */
const HOME_PREFERENCE_HOURS = 4;

/** A small seeded random number generator, so that every seed run gives the same schedule. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Builds a believable schedule for the demo: fills shifts in time order with the same ranking as
 * the suggestions, leaning towards each person's home locations. Follows scheduling rules 1 to 4.
 */
export function planAssignments(
  shifts: PlanShift[],
  employees: PlanEmployee[],
  options: PlanOptions,
): { shiftId: number; employeeId: number }[] {
  const random = mulberry32(options.seed);
  const worked = new Map<number, PlanShift[]>(employees.map((e) => [e.id, []]));
  const planned: { shiftId: number; employeeId: number }[] = [];
  const inOrder = [...shifts].sort(
    (a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.id - b.id,
  );

  for (const shift of inOrder) {
    const week = isoWeekBounds(shift.date);
    const mayBeLeftOpen = shift.date >= options.unfilledFrom && shift.date <= options.unfilledTo;

    for (let place = 0; place < shift.requiredStaff; place++) {
      if (mayBeLeftOpen && random() < options.unfilledRatio) continue;

      const candidates: (Candidate & { isHome: boolean })[] = [];
      for (const employee of employees) {
        const own = worked.get(employee.id)!;
        const weekHours = own
          .filter((s) => s.date >= week.start && s.date <= week.end)
          .reduce((sum, s) => sum + durationHours(s.startTime, s.endTime), 0);
        const unavailable =
          own.includes(shift) ||
          options.absences.some(
            (a) => a.employeeId === employee.id && a.startDate <= shift.date && shift.date <= a.endDate,
          ) ||
          own.some(
            (s) => s.date === shift.date && timesOverlap(s.startTime, s.endTime, shift.startTime, shift.endTime),
          ) ||
          weekHours + durationHours(shift.startTime, shift.endTime) > employee.maxWeeklyHours;
        if (unavailable) continue;
        candidates.push({
          employeeId: employee.id,
          name: employee.name,
          weekHours,
          workedHereBefore: own.some((s) => s.locationId === shift.locationId),
          // The demo schedule is planned without coordinates; tight trips show up as warnings.
          travelWarning: null,
          isHome: employee.homeLocationIds.includes(shift.locationId),
        });
      }
      candidates.sort(compareCandidates);

      const leastHours = candidates[0]?.weekHours ?? 0;
      const chosen =
        candidates.find((c) => c.isHome && c.weekHours <= leastHours + HOME_PREFERENCE_HOURS) ?? candidates[0];
      if (!chosen) continue;
      worked.get(chosen.employeeId)!.push(shift);
      planned.push({ shiftId: shift.id, employeeId: chosen.employeeId });
    }
  }
  return planned;
}
