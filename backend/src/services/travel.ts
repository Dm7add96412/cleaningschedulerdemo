import { and, between, eq } from 'drizzle-orm';
import type { TravelWarningDto } from '@shared/dto';
import { config } from '../config';
import type { Executor } from '../db/client';
import { assignments, locations, shifts } from '../db/schema';
import { findTightTrips, type TripShift } from '../lib/travel';

/** Assigned shifts with where they are, as `{ employeeId, trip }` rows. */
function assignedTrips(executor: Executor, from: string, to: string, employeeId?: number) {
  return executor
    .select({
      employeeId: assignments.employeeId,
      shiftId: shifts.id,
      date: shifts.date,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      locationName: locations.name,
      latitude: locations.latitude,
      longitude: locations.longitude,
    })
    .from(assignments)
    .innerJoin(shifts, eq(assignments.shiftId, shifts.id))
    .innerJoin(locations, eq(shifts.locationId, locations.id))
    .where(
      and(
        between(shifts.date, from, to),
        employeeId === undefined ? undefined : eq(assignments.employeeId, employeeId),
      ),
    );
}

type Row = Awaited<ReturnType<typeof assignedTrips>>[number];

const toTripShift = ({ shiftId, date, startTime, endTime, locationName, latitude, longitude }: Row): TripShift => ({
  shiftId,
  date,
  startTime,
  endTime,
  locationName,
  coords: latitude === null || longitude === null ? null : { latitude, longitude },
});

/** One person's assigned shifts on one day. */
export async function tripShiftsOf(executor: Executor, employeeId: number, date: string): Promise<TripShift[]> {
  return (await assignedTrips(executor, date, date, employeeId)).map(toTripShift);
}

/** Every tight bike trip between assigned shifts in the range. */
export async function travelWarnings(
  executor: Executor,
  from: string,
  to: string,
  employeeId?: number,
): Promise<TravelWarningDto[]> {
  const byEmployee = new Map<number, TripShift[]>();
  for (const row of await assignedTrips(executor, from, to, employeeId)) {
    byEmployee.set(row.employeeId, [...(byEmployee.get(row.employeeId) ?? []), toTripShift(row)]);
  }
  return [...byEmployee].flatMap(([id, trips]) =>
    findTightTrips(trips, config.travel).map((trip) => ({ employeeId: id, ...trip })),
  );
}
