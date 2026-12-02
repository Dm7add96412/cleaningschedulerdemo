import { describe, expect, it } from 'vitest';
import { bikeMinutes, distanceKm, findTightTrips, type TripShift } from '../src/lib/travel';

const settings = { bikeSpeedKmh: 15, detourFactor: 1.3, bufferMinutes: 5 };
const A = { latitude: 65, longitude: 25.5 };
// 0.1° of latitude north of A: about 11.12 km.
const B = { latitude: 65.1, longitude: 25.5 };

let nextId = 1;
const shift = (
  locationName: string,
  coords: TripShift['coords'],
  startTime: string,
  endTime: string,
  date = '2026-12-09',
): TripShift => ({ shiftId: nextId++, date, startTime, endTime, locationName, coords });

describe('distanceKm', () => {
  it('measures distance on the globe', () => {
    expect(distanceKm(A, B)).toBeCloseTo(11.12, 1);
    expect(distanceKm(A, A)).toBe(0);
  });
});

describe('bikeMinutes', () => {
  it('rounds the ride up and adds the buffer', () => {
    // 11.12 km × 1.3 at 15 km/h = 57.8 min, rounded up to 58, plus 5.
    expect(bikeMinutes(A, B, settings)).toBe(63);
  });

  it('follows the settings', () => {
    expect(bikeMinutes(A, B, { bikeSpeedKmh: 30, detourFactor: 1, bufferMinutes: 0 })).toBe(23);
  });
});

describe('findTightTrips', () => {
  it('flags back-to-back shifts too far apart, with the message', () => {
    const first = shift('A', A, '15:00', '17:00');
    const second = shift('B', B, '17:00', '19:00');
    expect(findTightTrips([second, first], settings)).toEqual([
      {
        fromShiftId: first.shiftId,
        toShiftId: second.shiftId,
        neededMinutes: 63,
        gapMinutes: 0,
        message: 'Tight trip: A → B, ~63 min by bike, 0 min between',
      },
    ]);
  });

  it('accepts a gap that is long enough', () => {
    expect(findTightTrips([shift('A', A, '15:00', '17:00'), shift('B', B, '18:03', '19:00')], settings)).toEqual([]);
    expect(findTightTrips([shift('A', A, '15:00', '17:00'), shift('B', B, '18:02', '19:00')], settings)).toHaveLength(1);
  });

  it('never flags the same location', () => {
    expect(findTightTrips([shift('A', A, '15:00', '17:00'), shift('A', A, '17:00', '19:00')], settings)).toEqual([]);
  });

  it('ignores locations without coordinates', () => {
    expect(findTightTrips([shift('A', A, '15:00', '17:00'), shift('X', null, '17:00', '19:00')], settings)).toEqual([]);
  });

  it('compares only consecutive shifts', () => {
    const trips = findTightTrips(
      [shift('A', A, '08:00', '09:00'), shift('B', B, '09:00', '10:00'), shift('A', A, '10:00', '11:00')],
      settings,
    );
    expect(trips.map((t) => t.message)).toEqual([
      'Tight trip: A → B, ~63 min by bike, 0 min between',
      'Tight trip: B → A, ~63 min by bike, 0 min between',
    ]);
  });

  it('never compares shifts on different days', () => {
    expect(
      findTightTrips([shift('A', A, '15:00', '17:00'), shift('B', B, '17:00', '19:00', '2026-12-10')], settings),
    ).toEqual([]);
  });
});
