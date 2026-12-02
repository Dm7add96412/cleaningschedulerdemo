import { toMinutes } from './dates';

export interface Coords {
  latitude: number;
  longitude: number;
}

export interface TravelSettings {
  bikeSpeedKmh: number;
  /** Streets are longer than a straight line; this multiplies the straight-line distance. */
  detourFactor: number;
  /** Locking the bike and walking in. */
  bufferMinutes: number;
}

/** One assigned shift of a person, with where it is. */
export interface TripShift {
  shiftId: number;
  date: string;
  startTime: string;
  endTime: string;
  locationName: string;
  coords: Coords | null;
}

export interface TightTrip {
  fromShiftId: number;
  toShiftId: number;
  neededMinutes: number;
  gapMinutes: number;
  message: string;
}

const EARTH_RADIUS_KM = 6371;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Straight-line (great-circle) distance. */
export function distanceKm(a: Coords, b: Coords): number {
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** An estimate of the time to cycle from one place to another and be ready to start. */
export function bikeMinutes(a: Coords, b: Coords, s: TravelSettings): number {
  const ride = ((distanceKm(a, b) * s.detourFactor) / s.bikeSpeedKmh) * 60;
  return Math.ceil(ride) + s.bufferMinutes;
}

/**
 * One person's shifts that follow each other on the same day at different places too far apart
 * to cycle between in the gap. Only consecutive shifts are compared.
 */
export function findTightTrips(shifts: TripShift[], s: TravelSettings): TightTrip[] {
  const ordered = [...shifts].sort(
    (a, b) => a.date.localeCompare(b.date) || toMinutes(a.startTime) - toMinutes(b.startTime),
  );
  const trips: TightTrip[] = [];
  for (let i = 1; i < ordered.length; i++) {
    const from = ordered[i - 1]!;
    const to = ordered[i]!;
    if (from.date !== to.date || !from.coords || !to.coords || from.locationName === to.locationName) continue;
    const neededMinutes = bikeMinutes(from.coords, to.coords, s);
    const gapMinutes = toMinutes(to.startTime) - toMinutes(from.endTime);
    if (neededMinutes > gapMinutes) {
      trips.push({
        fromShiftId: from.shiftId,
        toShiftId: to.shiftId,
        neededMinutes,
        gapMinutes,
        message: `Tight trip: ${from.locationName} → ${to.locationName}, ~${neededMinutes} min by bike, ${gapMinutes} min between`,
      });
    }
  }
  return trips;
}
