import type { EmployeeDto, LocationDto, ScheduleDto, ShiftDto, UserDto } from '@shared/dto';

export const locations: LocationDto[] = [
  { id: 1, name: 'City Hall', address: 'Torikatu 10, 90100 Oulu', description: 'Offices.', latitude: null, longitude: null },
  { id: 2, name: 'Valkea', address: 'Isokatu 25, 90100 Oulu', description: 'Shops.', latitude: null, longitude: null },
];

export const employees: EmployeeDto[] = [
  { id: 2, name: 'Anna Korhonen', color: '#1d4ed8', maxWeeklyHours: 37.5 },
  { id: 3, name: 'Mikko Virtanen', color: '#b91c1c', maxWeeklyHours: 37.5 },
  { id: 4, name: 'Sanna Heikkinen', color: '#c2410c', maxWeeklyHours: 37.5 },
];

export const manager: UserDto = {
  id: 1,
  name: 'Tiina Lehtonen',
  email: 'manager@cleaning.demo',
  role: 'manager',
  color: '#374151',
  maxWeeklyHours: null,
};

/** The logged-in employee in employee tests: Sanna, who is last in the list. */
export const sanna: UserDto = {
  id: 4,
  name: 'Sanna Heikkinen',
  email: 'sanna@cleaning.demo',
  role: 'employee',
  color: '#c2410c',
  maxWeeklyHours: 37.5,
};

export function makeShift(
  id: number,
  locationId: number,
  date: string,
  employeeIds: number[] = [],
  { startTime = '06:00', endTime = '08:30', requiredStaff = 1 } = {},
): ShiftDto {
  return {
    id,
    locationId,
    date,
    startTime,
    endTime,
    requiredStaff,
    assignments: employeeIds.map((employeeId, i) => ({ id: id * 10 + i, shiftId: id, employeeId })),
  };
}

/** Week 49. Anna has two 2.5 h shifts; Mikko is on holiday on Wednesday and Thursday. */
export const schedule: ScheduleDto = {
  from: '2026-11-30',
  to: '2026-12-06',
  travelWarnings: [],
  shifts: [
    makeShift(11, 1, '2026-12-01', [2]),
    makeShift(12, 2, '2026-12-01', [3], { startTime: '06:00', endTime: '09:00', requiredStaff: 2 }),
    makeShift(13, 1, '2026-12-02'),
    makeShift(14, 1, '2026-12-03', [2]),
    makeShift(15, 2, '2026-12-04', [4]),
  ],
  absences: [
    { id: 1, employeeId: 3, type: 'holiday', startDate: '2026-12-02', endDate: '2026-12-03', note: null },
  ],
};
