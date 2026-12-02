/**
 * The demo data from the spec, section 10. All people, contracts and schedules are fictional;
 * only the location names and addresses are real.
 */
import type { IsoWeekday } from '../lib/dates';

export const MANAGER = {
  name: 'Tiina Lehtonen',
  email: 'manager@cleaning.demo',
  // The password is not here: it comes from the MANAGER_PASSWORD setting.
  color: '#374151',
};

const CITY_HALL = 'Oulu City Hall';
const VALKEA = 'Valkea Shopping Centre';
const UNIVERSITY = 'University of Oulu, Linnanmaa campus';
const LIBRARY = 'Oulu City Library';
const THEATRE = 'Oulu City Theatre';
const TIETOMAA = 'Tietomaa Science Centre';
const ART_MUSEUM = 'Oulu Art Museum';
const HOSPITAL = 'Oulu University Hospital, outpatient wing';

/** Names earlier versions seeded, so that a database seeded before a rename can catch up. */
export const OLD_LOCATION_NAMES: [old: string, current: string][] = [
  ['Oulu City Hall (Oulun kaupungintalo)', CITY_HALL],
  ['Kauppakeskus Valkea', VALKEA],
  ['Oulu City Library (pääkirjasto)', LIBRARY],
  ['Oulu City Theatre (Oulun teatteri)', THEATRE],
  ['Oulu Art Museum (OMA)', ART_MUSEUM],
  ['Oulu University Hospital (OYS), outpatient wing', HOSPITAL],
];

const employee = (name: string, color: string, homes: string[]) => ({
  name,
  email: `${name.split(' ')[0]!.toLowerCase()}@cleaning.demo`,
  password: 'Employee123!',
  color,
  maxWeeklyHours: 37.5,
  /** Where the seeded schedule prefers to place them, so that it shows continuity. */
  homes,
});

// Every colour is dark enough for white text.
export const EMPLOYEES = [
  employee('Anna Korhonen', '#1d4ed8', [CITY_HALL, LIBRARY]),
  employee('Mikko Virtanen', '#b91c1c', [VALKEA]),
  employee('Laura Mäkinen', '#15803d', [HOSPITAL]),
  employee('Juho Nieminen', '#7e22ce', [VALKEA, ART_MUSEUM]),
  employee('Sanna Heikkinen', '#c2410c', [UNIVERSITY]),
  employee('Antti Koskinen', '#0f766e', [HOSPITAL, TIETOMAA]),
  employee('Elina Laine', '#be185d', [UNIVERSITY, THEATRE]),
  employee('Ville Järvinen', '#854d0e', [THEATRE, CITY_HALL]),
];

/** Coordinates from OpenStreetMap, for estimating bike times between locations. */
export const LOCATIONS = [
  {
    name: CITY_HALL,
    address: 'Torikatu 10, 90100 Oulu',
    latitude: 65.01394, longitude: 25.46939,
    description: 'Offices and meeting rooms, cleaned before they open.',
  },
  {
    name: VALKEA,
    address: 'Isokatu 25, 90100 Oulu',
    latitude: 65.01119, longitude: 25.47356,
    description: 'Shopping centre common areas, cleaned before the shops open.',
  },
  {
    name: UNIVERSITY,
    address: 'Pentti Kaiteran katu 1, 90570 Oulu',
    latitude: 65.05903, longitude: 25.46416,
    description: 'Lecture halls and corridors, cleaned after teaching ends.',
  },
  {
    name: LIBRARY,
    address: 'Kaarlenväylä 3, 90100 Oulu',
    latitude: 65.01538, longitude: 25.46341,
    description: 'Main library, cleaned before it opens.',
  },
  {
    name: THEATRE,
    address: 'Kaarlenväylä 2, 90100 Oulu',
    latitude: 65.01458, longitude: 25.46236,
    description: 'Foyers and auditorium, cleaned between performances and rehearsals.',
  },
  {
    name: TIETOMAA,
    address: 'Nahkatehtaankatu 6, 90130 Oulu',
    latitude: 65.01844, longitude: 25.48524,
    description: 'Exhibition floors, cleaned after closing time.',
  },
  {
    name: ART_MUSEUM,
    address: 'Kasarmintie 7, 90100 Oulu',
    latitude: 65.01777, longitude: 25.4805,
    description: 'Galleries, cleaned before the museum opens.',
  },
  {
    name: HOSPITAL,
    address: 'Kajaanintie 50, 90220 Oulu',
    latitude: 65.00964, longitude: 25.51899,
    description: 'Outpatient wing, cleaned after appointments end.',
  },
];

// ISO weekdays: 1 is Monday.
const MON_TO_FRI: IsoWeekday[] = [1, 2, 3, 4, 5];
const SATURDAY: IsoWeekday[] = [6];
const SUNDAY: IsoWeekday[] = [7];

const contract = (location: string, days: IsoWeekday[], startTime: string, endTime: string, requiredStaff = 1) =>
  days.map((weekday) => ({ location, weekday, startTime, endTime, requiredStaff }));

/** One entry per contract slot and weekday: 43 shifts and 59 person-shifts a week. */
export const CONTRACTS = [
  ...contract(CITY_HALL, MON_TO_FRI, '06:00', '08:30'),
  ...contract(VALKEA, [...MON_TO_FRI, ...SATURDAY], '06:00', '09:00', 2),
  ...contract(VALKEA, SUNDAY, '08:00', '11:00'),
  ...contract(UNIVERSITY, MON_TO_FRI, '17:00', '20:00', 2),
  ...contract(LIBRARY, MON_TO_FRI, '07:30', '09:30'),
  ...contract(LIBRARY, SATURDAY, '08:00', '10:00'),
  ...contract(THEATRE, [2, 3, 4, 5, 6], '10:00', '13:00'),
  ...contract(TIETOMAA, MON_TO_FRI, '17:30', '19:30'),
  ...contract(ART_MUSEUM, [2, 4, 6], '08:00', '10:00'),
  ...contract(HOSPITAL, MON_TO_FRI, '17:00', '21:00', 2),
  ...contract(HOSPITAL, [...SATURDAY, ...SUNDAY], '08:00', '12:00'),
];
