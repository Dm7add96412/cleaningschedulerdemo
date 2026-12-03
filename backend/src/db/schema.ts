import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  date,
  doublePrecision,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

/** A wall-clock time without a timezone. Postgres returns HH:MM:SS; the app uses HH:MM. */
const wallTime = customType<{ data: string; driverData: string }>({
  dataType: () => 'time',
  fromDriver: (value) => value.slice(0, 5),
});

export const userRole = pgEnum('user_role', ['manager', 'employee']);
export const absenceType = pgEnum('absence_type', ['sick', 'holiday']);

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: userRole('role').notNull(),
  color: text('color').notNull(),
  /** Null for the manager, who is never assigned to shifts. */
  maxWeeklyHours: numeric('max_weekly_hours', { precision: 4, scale: 1, mode: 'number' }),
});

export const locations = pgTable('locations', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  address: text('address').notNull(),
  description: text('description').notNull(),
  /** For estimating bike times between locations. A location without them is never checked. */
  latitude: doublePrecision('latitude'),
  longitude: doublePrecision('longitude'),
});

/** The recurring cleaning times each contract requires. */
export const contractSlots = pgTable(
  'contract_slots',
  {
    id: serial('id').primaryKey(),
    locationId: integer('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'cascade' }),
    /** ISO weekday: 1 is Monday, 7 is Sunday. */
    weekday: integer('weekday').notNull(),
    startTime: wallTime('start_time').notNull(),
    endTime: wallTime('end_time').notNull(),
    requiredStaff: integer('required_staff').notNull(),
  },
  (t) => [check('contract_slots_end_after_start', sql`${t.endTime} > ${t.startTime}`)],
);

/** One dated occurrence of a contract slot. */
export const shifts = pgTable(
  'shifts',
  {
    id: serial('id').primaryKey(),
    locationId: integer('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'cascade' }),
    contractSlotId: integer('contract_slot_id')
      .notNull()
      .references(() => contractSlots.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    startTime: wallTime('start_time').notNull(),
    endTime: wallTime('end_time').notNull(),
    requiredStaff: integer('required_staff').notNull(),
  },
  (t) => [unique('shifts_slot_date_unique').on(t.contractSlotId, t.date)],
);

export const assignments = pgTable(
  'assignments',
  {
    id: serial('id').primaryKey(),
    shiftId: integer('shift_id')
      .notNull()
      .references(() => shifts.id, { onDelete: 'cascade' }),
    employeeId: integer('employee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('assignments_shift_employee_unique').on(t.shiftId, t.employeeId)],
);

export const absences = pgTable(
  'absences',
  {
    id: serial('id').primaryKey(),
    employeeId: integer('employee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: absenceType('type').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('absences_end_not_before_start', sql`${t.endDate} >= ${t.startDate}`)],
);

/** The order a user dragged the calendar's rows into, for each view: location or person ids. */
export const rowOrders = pgTable(
  'row_orders',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    view: text('view').notNull(),
    ids: integer('ids').array().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.view] }), check('row_orders_view', sql`${t.view} in ('location', 'employee')`)],
);
