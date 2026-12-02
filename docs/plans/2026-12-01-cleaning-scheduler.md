# Cleaning Scheduler Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a demo shift-scheduling web app for a fictional Oulu cleaning company. The manager assigns employees to contract-driven cleaning shifts at 8 real Oulu locations and handles sick leave and holidays using availability suggestions. Employees view the schedule read-only.

**Architecture:**
- **Monorepo:** `backend/` (Express + Drizzle + Postgres), `frontend/` (React + Vite), and `shared/dto.ts` (API types imported by both).
- **Data:** contract slots are materialized into dated `shifts` on demand. All business rules live in backend services, and the frontend only renders and calls the API.
- **Docker Compose** runs `db`, `api` and `web`. `web` is nginx serving the built SPA and proxying `/api` to `api`, so everything is on one origin (`http://localhost:8080`).

**Tech Stack:**
- Backend: Node 22, TypeScript 5, Express 4, Drizzle ORM + drizzle-kit, pg, zod, bcryptjs, jsonwebtoken, cookie-parser, date-fns.
- Frontend: React 18, Vite 5, React Router 6, TanStack Query 5, CSS modules.
- Tests: Vitest, supertest, Testing Library.
- Infrastructure: Docker, postgres:16, nginx:alpine.

**Spec:** `docs/specs/2026-12-01-cleaning-scheduler-design.md`. Read it before starting any task.

## Global Constraints

- All API routes are mounted under `/api`. The frontend only ever calls relative `/api/...` URLs.
- Dates are `YYYY-MM-DD` strings and times are `HH:MM` strings, everywhere: DB I/O, DTOs and UI logic. Never convert a date string to a JS `Date` in local time for date arithmetic. Use date-fns `parseISO` + `format`, or UTC-only helpers in `lib/dates.ts`.
- Weeks are ISO weeks, Monday to Sunday.
- The weekly hours limit is **37.5** for every employee. A shift is allowed when the resulting total is **≤ 37.5**.
- Two shifts overlap only if `aStart < bEnd && bStart < aEnd`. Touching times (08:30 end, 08:30 start) do **not** overlap.
- Unavailability reason strings are exact copy. `d.M.` means day and month with no leading zeros:
  - `Sick leave {d.M.}–{d.M.}`
  - `Holiday {d.M.}–{d.M.}`
  - `Busy: {location name} {HH:MM}–{HH:MM}`
  - `Would exceed weekly hours ({h} / 37.5 h)`
  - `Already on this shift`
  For example: "Sick leave 1.12–3.12" and "Would exceed weekly hours (36 / 37.5 h)". Hours are formatted with no trailing `.0`: `36`, `37.5`.
- Absence types are `sick` and `holiday`. Employees see their own absences with the type. Colleagues' absences are returned with `type: 'absent'` and `note: null`.
- UI copy is in English. Location names are kept as in the spec table. The footer reads `Demo – fictional data`.
- The login page lists the 8 employee demo accounts only, never the manager.
- Error response shape: `{ error: { code: string, message: string } }`.
- Commit after each task. Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Back-to-back shifts** (City Hall 06:00–08:30, then something starting at 08:30) must be allowed, not reported as "Busy". Test: Task 3 `timesOverlap` and Task 6 the assignment case.
2. **Exactly reaching 37.5 h** must be allowed; 37.5 + anything is rejected. Test: Task 6.
3. **Two managers' clicks racing for the last place on a shift** must not overfill it. Lock the shift row with `SELECT … FOR UPDATE` inside the assign transaction. Test: Task 6, with parallel `Promise.all` assigns.
4. **Absences that only partly overlap the viewed range**, such as a holiday from Sun 6.12 to Wed 9.12 while viewing week 49, must still appear in the schedule. Test: Task 5.
5. **Year boundary and ISO week 53.** 2026-12-28 is in ISO week 53 of 2026, which ends 2027-01-03. Month and week navigation across December→January must label and fetch correctly. Test: Task 10 `weekLabel` and `rangeFor`.

---

## File Structure

```
.gitignore
docker-compose.yml
README.md
shared/dto.ts                      API DTO types (single source of truth)
docker/db-init/01-test-db.sql      creates scheduler_test database
docker/nginx.conf                  SPA + /api proxy
backend/
  Dockerfile, package.json, tsconfig.json, vitest.config.ts, drizzle.config.ts
  src/server.ts                    boot: migrate, seed if empty, listen
  src/app.ts                       createApp(): Express
  src/config.ts                    env parsing
  src/db/client.ts                 pg Pool + drizzle instance
  src/db/schema.ts                 Drizzle tables
  src/db/migrate.ts                runMigrations()
  src/lib/dates.ts                 pure date/time helpers
  src/lib/errors.ts                AppError + error middleware
  src/lib/ranking.ts               pure candidate ranking comparator
  src/auth/                        jwt.ts, middleware.ts, routes.ts
  src/services/                    shifts.ts, availability.ts, assignments.ts, absences.ts
  src/routes/                      schedule.ts, shifts.ts, assignments.ts, absences.ts, catalog.ts
  src/seed/                        data.ts, planAssignments.ts, seed.ts
  drizzle/                         generated SQL migrations
  test/                            helpers.ts (resetDb, loginAs), *.test.ts
frontend/
  Dockerfile (multi-stage → nginx), package.json, tsconfig.json, vite.config.ts
  src/main.tsx, src/App.tsx
  src/api/client.ts, src/api/hooks.ts
  src/lib/calendar.ts
  src/state/useCalendarParams.ts
  src/components/                  AppShell, Toolbar, WeekGrid, MonthGrid, ShiftCard, AbsenceBand,
                                   ShiftPanel, AbsenceDialog, CoverPanel (+ .module.css each)
  src/pages/LoginPage.tsx, src/pages/CalendarPage.tsx
  src/**/*.test.ts(x)
```

## Shared DTOs (`shared/dto.ts`, created in Task 1, used everywhere)

```ts
export type Role = 'manager' | 'employee';
export type AbsenceType = 'sick' | 'holiday' | 'absent'; // 'absent' only in masked responses
export interface UserDto { id: number; name: string; email: string; role: Role; color: string; maxWeeklyHours: number | null }
export interface LocationDto { id: number; name: string; address: string; description: string }
export interface EmployeeDto { id: number; name: string; color: string; maxWeeklyHours: number }
export interface AssignmentDto { id: number; shiftId: number; employeeId: number }
export interface ShiftDto { id: number; locationId: number; date: string; startTime: string; endTime: string; requiredStaff: number; assignments: AssignmentDto[] }
export interface AbsenceDto { id: number; employeeId: number; type: AbsenceType; startDate: string; endDate: string; note: string | null }
export interface ScheduleDto { from: string; to: string; shifts: ShiftDto[]; absences: AbsenceDto[] }
export interface SuggestionDto { employeeId: number; name: string; color: string; available: boolean; weekHours: number; workedHereBefore: boolean; reasons: string[] }
export interface CreateAbsenceResult { absence: AbsenceDto; freedShifts: ShiftDto[] }
export interface ApiErrorBody { error: { code: string; message: string } }
```

Both packages resolve `@shared/*` → `../shared/*` (tsconfig `paths`, plus a Vite alias in the frontend). Docker build contexts are the repo root, so `shared/` is available in both images.

---

### Task 1: Repo, Docker database, backend skeleton with health check

**Files:**
- Create: `.gitignore`, `docker-compose.yml` (only the `db` service for now), `docker/db-init/01-test-db.sql`, `shared/dto.ts`
- Create: `backend/package.json`, `backend/tsconfig.json`, `backend/vitest.config.ts`, `backend/src/config.ts`, `backend/src/app.ts`, `backend/src/server.ts`, `backend/src/lib/errors.ts`
- Test: `backend/test/health.test.ts`

**Interfaces:**
- Produces:
  - `createApp(): Express`
  - `class AppError extends Error { constructor(status: number, code: string, message: string) }`
  - `errorHandler` middleware, which renders `ApiErrorBody`. Zod errors become 400 `VALIDATION_ERROR`, and unknown errors become 500 `INTERNAL`.
  - `config` with fields `{ databaseUrl, jwtSecret, port }`.
  - The compose `db` service: user and db `scheduler` (password from `.env`), port 5432, volume `pgdata`. The init SQL creates `scheduler_test`.

- [x] **Step 1:** Run `git init` in `D:\ClaudeProjekti`. Add `.gitignore` covering `node_modules`, `dist`, `.env` and coverage output.
- [x] **Step 2: Write the failing test.** In `health.test.ts`, `GET /api/health` returns 200 with body `{ status: 'ok' }`. `GET /api/nope` returns 404 with `body.error.code === 'NOT_FOUND'`.
- [x] **Step 3:** Run `cd backend && npm test`. Expected: FAIL (`createApp` not found).
- [x] **Step 4:** Implement `createApp`. It applies `express.json()` and `cookie-parser`, mounts an `/api` router with `/health`, adds a 404 handler that raises `AppError(404,'NOT_FOUND','Not found')`, and finishes with `errorHandler`.
- [x] **Step 5:** Run `npm test`. Expected: PASS.
- [x] **Step 6:** Run `docker compose up -d db`, then `docker compose exec db psql -U scheduler -lqt`. Expected: both `scheduler` and `scheduler_test` are listed.
- [x] **Step 7:** Commit with `chore: scaffold repo, db container and backend health endpoint`.

### Task 2: Database schema, migrations, test DB helpers

**Files:**
- Create: `backend/src/db/schema.ts`, `backend/src/db/client.ts`, `backend/src/db/migrate.ts`, `backend/drizzle.config.ts`, `backend/drizzle/*` (generated), `backend/test/helpers.ts`, `backend/test/globalSetup.ts`
- Test: `backend/test/schema.test.ts`

**Interfaces:**
- Produces:
  - Drizzle tables `users`, `locations`, `contractSlots`, `shifts`, `assignments`, `absences`, with columns exactly as in spec §6:
    - `max_weekly_hours` is `numeric(4,1)`, mapped to number;
    - `role` is a pg enum `user_role`, and absence `type` is a pg enum `absence_type` (`sick`,`holiday`);
    - unique `(contract_slot_id, date)` on shifts and unique `(shift_id, employee_id)` on assignments;
    - check `end_date >= start_date` on absences and check `end_time > start_time` on contract slots;
    - FKs use `ON DELETE CASCADE`.
  - `db` (drizzle) and `pool`. The test DB URL comes from `TEST_DATABASE_URL`.
  - `runMigrations(): Promise<void>`.
  - Test helpers:
    - `resetDb(): Promise<void>` truncates every table with `RESTART IDENTITY CASCADE`;
    - `insertFixture(...)` builders: `makeEmployee(name, opts?)`, `makeLocation(name)`, `makeSlot(locationId, weekday, start, end, staff)`.
  - `globalSetup` runs migrations against the test DB.

- [x] **Step 1: Write the failing test.**
  - After `resetDb()`, inserting two shifts with the same `(contractSlotId, date)` rejects.
  - Inserting an absence with `endDate < startDate` rejects.
- [x] **Step 2:** Run `npm test -- schema`. Expected: FAIL.
- [x] **Step 3:** Write the schema. Run `npx drizzle-kit generate` to produce the migration, then implement `runMigrations` with `drizzle-orm/node-postgres/migrator`.
- [x] **Step 4:** Run `npm test`. Expected: all PASS.
- [x] **Step 5:** Commit with `feat(db): schema and migrations`.

### Task 3: Date/time helpers and ranking comparator (pure)

**Files:**
- Create: `backend/src/lib/dates.ts`, `backend/src/lib/ranking.ts`
- Test: `backend/test/dates.test.ts`, `backend/test/ranking.test.ts`

**Interfaces:**
- Produces, in `dates.ts`:
  - `toMinutes(t: string): number`
  - `timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean`
  - `durationHours(start: string, end: string): number`
  - `isoWeekday(date: string): 1|2|3|4|5|6|7`
  - `isoWeekBounds(date: string): { start: string; end: string }`
  - `eachDate(from: string, to: string): string[]` (inclusive)
  - `addDays(date: string, n: number): string`
  - `formatDayMonth(date: string): string`, where `'2026-12-01'` gives `'1.12'`
  - `formatHours(h: number): string`, where `36` gives `'36'` and `37.5` gives `'37.5'`
- Produces, in `ranking.ts`:
  - `interface Candidate { employeeId: number; name: string; weekHours: number; workedHereBefore: boolean }`
  - `compareCandidates(a: Candidate, b: Candidate): number`. It orders by weekHours ascending, then workedHereBefore true first, then name using `localeCompare(…, 'fi')`.

- [x] **Step 1: Write the failing tests.**
  - `timesOverlap('06:00','08:30','08:30','10:00') === false`
  - `timesOverlap('06:00','09:00','08:00','10:00') === true`
  - `durationHours('06:00','08:30') === 2.5`
  - `isoWeekBounds('2026-12-01')` gives `{start:'2026-11-30', end:'2026-12-06'}`
  - `isoWeekBounds('2027-01-01')` gives `{start:'2026-12-28', end:'2027-01-03'}`
  - `isoWeekday('2026-12-06') === 7`
  - `eachDate('2026-12-30','2027-01-02').length === 4`
  - `formatDayMonth('2026-12-01') === '1.12'`
  - `formatHours(36) === '36'`
  - Ranking: sorting `[{B,10,false},{A,10,false},{C,10,true},{D,5,false}]` gives the order D, C, A, B.
- [x] **Step 2:** Run `npm test -- dates ranking`. Expected: FAIL.
- [x] **Step 3:** Implement both files. For date maths, use `parseISO`/`format`/`addDays`/`startOfISOWeek` from date-fns on date-only strings. Calendar dates are unaffected by the container TZ because no times are involved.
- [x] **Step 4:** Run the tests. Expected: PASS.
- [x] **Step 5:** Commit with `feat: date helpers and candidate ranking`.

### Task 4: Authentication

**Files:**
- Create: `backend/src/auth/jwt.ts`, `backend/src/auth/middleware.ts`, `backend/src/auth/routes.ts`
- Modify: `backend/src/app.ts` (mount the auth router)
- Modify: `backend/test/helpers.ts` (add `loginAs`)
- Test: `backend/test/auth.test.ts`

**Interfaces:**
- Produces:
  - `signToken(userId: number): string` and `verifyToken(token: string): { userId: number } | null`. Tokens expire after 7 days.
  - The cookie is named `session`, with `httpOnly`, `sameSite: 'lax'`, `path: '/'`, and `secure` when `NODE_ENV === 'production'`. Do **not** set `secure` for the localhost demo; the compose file sets `NODE_ENV=demo`.
  - `requireAuth`, which sets `req.user: UserDto` and otherwise returns 401 `UNAUTHENTICATED`.
  - `requireRole(role: Role)`, which returns 403 `FORBIDDEN` when the role doesn't match.
  - Routes `POST /api/auth/login` (body `{email,password}` → `UserDto`; a bad login is 401 `INVALID_CREDENTIALS`), `POST /api/auth/logout` (204), and `GET /api/auth/me` (`UserDto`).
  - Test helper `loginAs(app, email, password): Promise<supertest.Agent>`.

- [x] **Step 1: Write the failing tests.**
  - A correct login returns 200 with `role === 'employee'`, and the response sets a `session` cookie.
  - A wrong password returns 401 with code `INVALID_CREDENTIALS`.
  - `/me` with no cookie returns 401.
  - `/me` after login returns the same user.
  - After logout, `/me` returns 401.
  - The response never contains `passwordHash`.
- [x] **Step 2:** Run `npm test -- auth`. Expected: FAIL.
- [x] **Step 3:** Implement. Hash passwords with `bcryptjs` at cost 10. Login looks the user up by lower-cased email.
- [x] **Step 4:** Run the tests. Expected: PASS.
- [x] **Step 5:** Commit with `feat(auth): cookie JWT login, logout, me`.

### Task 5: Shift generation, schedule, locations and employees endpoints

**Files:**
- Create: `backend/src/services/shifts.ts`, `backend/src/routes/schedule.ts`, `backend/src/routes/catalog.ts`
- Modify: `backend/src/app.ts`
- Test: `backend/test/schedule.test.ts`

**Interfaces:**
- Consumes: `eachDate`, `isoWeekday` (Task 3); `requireAuth` (Task 4).
- Produces:
  - `ensureShifts(from: string, to: string): Promise<void>`. For each date and each contract slot with a matching weekday, it inserts a shift, using `ON CONFLICT DO NOTHING`.
  - `getSchedule(from: string, to: string, viewer: UserDto): Promise<ScheduleDto>`. It returns:
    - shifts in the range, ordered by date then start time then location id, with their assignments;
    - absences where `start_date <= to AND end_date >= from`, masked for employees per Global Constraints.
  - `GET /api/schedule?from&to`, validated by zod: both dates are required, `to >= from`, and the span is at most 42 days. Anything else is 400 `VALIDATION_ERROR`.
  - `GET /api/locations` returns `LocationDto[]` ordered by id.
  - `GET /api/employees` returns `EmployeeDto[]` for employees only, ordered by name.

- [x] **Step 1: Write the failing tests.**
  - With one location and a slot on weekday 1 (06:00–08:30, staff 1), `/schedule?from=2026-11-30&to=2026-12-13` returns 2 shifts, dated `2026-11-30` and `2026-12-07`. Calling it twice still gives 2 shifts (idempotent).
  - **Review Focus 4:** a holiday from `2026-12-06` to `2026-12-09` appears in `/schedule?from=2026-11-30&to=2026-12-06`.
  - Masking: as employee A, A's own sick leave has `type: 'sick'`, employee B's holiday has `type: 'absent'`, and `note` is null. As the manager, both show their real types and notes.
  - A 43-day span returns 400. No cookie returns 401.
  - `/employees` excludes the manager and has no `email` key.
- [x] **Step 2:** Run `npm test -- schedule`. Expected: FAIL.
- [x] **Step 3:** Implement the service and routes.
- [x] **Step 4:** Run the tests. Expected: PASS.
- [x] **Step 5:** Commit with `feat: on-demand shift generation and schedule endpoint`.

### Task 6: Availability, suggestions and assignments (rules 1–4 and 7)

**Files:**
- Create: `backend/src/services/availability.ts`, `backend/src/services/assignments.ts`, `backend/src/routes/shifts.ts`, `backend/src/routes/assignments.ts`
- Modify: `backend/src/app.ts`
- Test: `backend/test/assignments.test.ts`, `backend/test/suggestions.test.ts`

**Interfaces:**
- Consumes: `timesOverlap`, `durationHours`, `isoWeekBounds`, `formatDayMonth`, `formatHours` and `compareCandidates` (Task 3).
- Produces:
  - `unavailabilityReasons(tx, shiftId: number, employeeId: number): Promise<string[]>`. It returns an empty array when the employee is available. The order of checks is: already on this shift, absence, busy (one reason per overlapping shift), weekly hours. The text is exact, per Global Constraints.
  - `getSuggestions(shiftId: number): Promise<SuggestionDto[]>`. Every employee is included. Available employees come first, sorted with `compareCandidates`; unavailable ones follow, sorted by name. `weekHours` is the employee's scheduled hours in the shift's ISO week. `workedHereBefore` means the employee has any assignment at that location on any earlier date.
  - `assignEmployee(shiftId: number, employeeId: number): Promise<AssignmentDto>`. Inside one transaction it:
    1. runs `SELECT … FROM shifts WHERE id=$1 FOR UPDATE`;
    2. if the shift is already full, throws 409 `SHIFT_FULL` with the message `This shift is already fully staffed`;
    3. if there are unavailability reasons, throws 409 `RULE_VIOLATION` with the reasons joined by `; `;
    4. inserts the assignment.
    An unknown shift or employee gives 404.
  - `removeAssignment(id: number): Promise<void>`.
  - Routes, all requiring the manager role:
    - `GET /api/shifts/:id/suggestions`
    - `POST /api/shifts/:id/assignments` with body `{employeeId}`, returning 201 and an `AssignmentDto`
    - `DELETE /api/assignments/:id`, returning 204

- [x] **Step 1: Write the failing tests** in `assignments.test.ts`:
  - The manager assigns an available employee and gets 201. An employee calling the same endpoint gets 403.
  - Overlap: an employee on Valkea 06:00–09:00 cannot take City Hall 06:00–08:30 that day. The response is 409 and the message contains `Busy: Valkea Shopping Centre 06:00–09:00`.
  - **Review Focus 1:** an employee on City Hall 06:00–08:30 *can* take a shift starting at 08:30.
  - Absence: an employee with sick leave 2026-12-01–2026-12-03 is rejected for a 2026-12-02 shift with a message containing `Sick leave 1.12–3.12`.
  - **Review Focus 2:** an employee at 35 h that week can take a 2.5 h shift, giving 37.5. At 37.5 h, a 2 h shift is rejected with `Would exceed weekly hours (39.5 / 37.5 h)`.
  - Overfill: a third assign on a staff-2 shift gives 409 `SHIFT_FULL`.
  - **Review Focus 3:** two different employees assigned in parallel (`Promise.all`) to a staff-1 shift. Exactly one gets 201 and the other gets 409, and the DB has 1 assignment.
  - Delete removes the assignment and returns 204.
- [x] **Step 2: Write the failing tests** in `suggestions.test.ts`:
  - The response includes every employee.
  - Available employees come first, in `compareCandidates` order.
  - An absent employee has `available: false` and the reason `Holiday 7.12–13.12`.
  - An employee who previously worked the location has `workedHereBefore: true`.
  - `weekHours` sums only the shift's ISO week.
- [x] **Step 3:** Run `npm test -- assignments suggestions`. Expected: FAIL.
- [x] **Step 4:** Implement the services and routes. The "would exceed" figure is the current weekly hours plus this shift's hours, formatted with `formatHours`.
- [x] **Step 5:** Run `npm test`. Expected: everything PASS.
- [x] **Step 6:** Commit with `feat: availability rules, suggestions and assignments`.

### Task 7: Absences (sick leave and holiday)

**Files:**
- Create: `backend/src/services/absences.ts`, `backend/src/routes/absences.ts`
- Modify: `backend/src/app.ts`
- Test: `backend/test/absences.test.ts`

**Interfaces:**
- Consumes: `getSchedule`'s shift→DTO mapping (export it from `shifts.ts` as `toShiftDtos(rows)`).
- Produces:
  - `previewAbsence(employeeId: number, startDate: string, endDate: string): Promise<ShiftDto[]>`, the employee's assigned shifts in the range.
  - `createAbsence(input: { employeeId: number; type: 'sick'|'holiday'; startDate: string; endDate: string; note?: string }): Promise<CreateAbsenceResult>`. In one transaction it:
    1. inserts the absence;
    2. collects the shifts the employee is assigned to in the range;
    3. deletes those assignments;
    4. returns the freed shifts, whose `assignments` arrays no longer include the employee.
  - `deleteAbsence(id: number): Promise<void>`. It does not restore assignments.
  - Routes, all requiring the manager role:
    - `GET /api/absences/preview?employeeId&startDate&endDate`
    - `POST /api/absences`, returning 201 and a `CreateAbsenceResult`
    - `DELETE /api/absences/:id`, returning 204
    Zod rejects `endDate < startDate`, an unknown `type`, and an `employeeId` that is not an employee, each with 400.

- [x] **Step 1: Write the failing tests.**
  - An employee has 3 shifts on 1.12, 2.12 and 5.12. Preview for 1.12–2.12 returns 2 shifts.
  - Creating sick leave for 1.12–2.12 returns 2 freed shifts. The 5.12 assignment remains, and the employee is no longer assigned to the freed shifts.
  - A holiday behaves identically, and its `type` is `holiday`.
  - A single day (`startDate === endDate`) works.
  - Deleting the absence returns 204, and the freed shifts stay unassigned.
  - An employee calling POST gets 403.
  - `endDate < startDate` returns 400.
- [x] **Step 2:** Run `npm test -- absences`. Expected: FAIL.
- [x] **Step 3:** Implement the service and routes.
- [x] **Step 4:** Run `npm test`. Expected: all PASS.
- [x] **Step 5:** Commit with `feat: sick leave and holiday absences`.

### Task 8: Seed data

**Files:**
- Create: `backend/src/seed/data.ts`, `backend/src/seed/planAssignments.ts`, `backend/src/seed/seed.ts`
- Test: `backend/test/seed.test.ts`

**Interfaces:**
- Consumes: `ensureShifts` (Task 5), `compareCandidates`, `timesOverlap`, `durationHours` and `isoWeekBounds` (Task 3).
- Produces:
  - `data.ts` holds:
    - `MANAGER` and `EMPLOYEES`: names, emails and passwords exactly as in spec §10, all employees with `maxWeeklyHours: 37.5`, plus 8 distinct accessible colors;
    - `LOCATIONS`: names and addresses exactly as in spec §10, with a one-line description each;
    - `CONTRACTS`: every slot row from the spec §10 table, expanded per weekday.
  - `planAssignments(shifts: PlanShift[], employees: PlanEmployee[], opts: { seed: number; unfilledRatio: number; unfilledFrom: string; unfilledTo: string; absences: {employeeId:number; startDate:string; endDate:string}[] }): { shiftId: number; employeeId: number }[]`. This is a pure function:
    - it walks the shifts in date and start-time order, filling each place with the best candidate by `compareCandidates`, using in-memory week hours and history;
    - it respects rules 1–4;
    - for shifts dated inside `[unfilledFrom, unfilledTo]`, each place is skipped with probability `unfilledRatio`, using a mulberry32 PRNG seeded with `seed`.
  - `runSeed(today: string): Promise<boolean>`. It does nothing and returns `false` if any user exists. Otherwise it:
    1. inserts the users, locations and contracts;
    2. runs `ensureShifts` from the Monday of the previous week to the Sunday 4 weeks after the current week;
    3. inserts a holiday for Elina Laine covering the whole ISO week 2 weeks after `today`'s week (week 51 when seeded on 2026-12-01);
    4. plans and inserts assignments with `seed: 49`, `unfilledRatio: 0.1`, and the unfilled window being the current and next ISO weeks;
    5. returns `true`.

- [x] **Step 1: Write the failing tests**, running `runSeed('2026-12-01')` against the test DB:
  - The DB has 9 users, 8 locations, and contracts totalling **43 shifts and 172.5 staff-hours** per week (sum of `durationHours × requiredStaff` over one week's shifts).
  - Week 49 has **59 person-places**.
  - At no moment in a sample week are more than **5** people required at once. Check each shift's start minute against all shifts that day.
  - In weeks 48–53, no assignment breaks rules 1–4. No employee exceeds 37.5 h in any week, and every employee is between 15 and 28 h in weeks 48 and 52.
  - In weeks 49–50, between 5% and 15% of person-places are empty. In weeks 48, 51 and 52, every place is filled except during Elina's holiday week, where all places should still be filled thanks to the spare capacity.
  - Elina has a holiday from 2026-12-14 to 2026-12-20 and no assignments in that range.
  - A second `runSeed` returns `false` and changes nothing.
- [x] **Step 2:** Run `npm test -- seed`. Expected: FAIL.
- [x] **Step 3:** Implement the seed files. `seed.ts` hashes the passwords and inserts everything in one transaction.
- [x] **Step 4:** Run the tests. Expected: PASS. If the hour-spread assertion fails, adjust only the tie-breaking in `planAssignments`, not the contracts.
- [x] **Step 5:** Commit with `feat: deterministic demo seed for Oulu locations`.

### Task 9: Containerised backend and single-origin compose

**Files:**
- Create: `backend/Dockerfile`, `docker/nginx.conf`, `frontend/Dockerfile` (a placeholder stage serving a static `index.html` until Task 10 replaces it with the Vite build)
- Modify: `backend/src/server.ts`, `docker-compose.yml`

**Interfaces:**
- Produces:
  - `server.ts`: `await runMigrations(); await runSeed(todayInHelsinki()); app.listen(config.port)`. `todayInHelsinki()` uses `Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Helsinki' })`.
  - Compose services:
    - `db`, with a healthcheck using `pg_isready`;
    - `api`, built from the repo-root context with `backend/Dockerfile`. It has `depends_on: db (healthy)`, the env vars `DATABASE_URL`, `JWT_SECRET=REMOVED` and `NODE_ENV=demo`, and port 3000 published for dev mode;
    - `web`, built from the repo-root context with `frontend/Dockerfile`, published as `8080:80`, with `depends_on: api`.
  - `nginx.conf`: `location /api/ { proxy_pass http://api:3000; }` and `location / { try_files $uri /index.html; }`.

- [x] **Step 1:** Run `docker compose up --build -d`.
- [x] **Step 2:** Run `curl -s http://localhost:8080/api/health`. Expected: `{"status":"ok"}`.
- [x] **Step 3:** Run `curl -s -c c.txt -H "Content-Type: application/json" -d "{\"email\":\"manager@cleaning.demo\",\"password\":\"$MANAGER_PASSWORD\"}" http://localhost:8080/api/auth/login`, then `curl -s -b c.txt "http://localhost:8080/api/schedule?from=2026-11-30&to=2026-12-06"`. Expected: a user with `role: "manager"`, then a schedule with 43 shifts.
- [x] **Step 4:** Run `docker compose restart api`, then check the logs. Expected: the seed is skipped (no duplicate users).
- [x] **Step 5:** Commit with `chore(docker): api image, nginx single-origin proxy`.

### Task 10: Frontend foundation: API client, calendar maths, URL state, login

**Files:**
- Create: `frontend/package.json`, `frontend/tsconfig.json`, `frontend/vite.config.ts` (with the `/api` proxy to `http://localhost:3000`, the `@shared` alias and the Vitest jsdom config), `frontend/index.html`, `frontend/src/main.tsx`, `frontend/src/App.tsx`
- Create: `frontend/src/api/client.ts`, `frontend/src/api/hooks.ts`, `frontend/src/lib/calendar.ts`, `frontend/src/state/useCalendarParams.ts`, `frontend/src/pages/LoginPage.tsx`, `frontend/src/components/AppShell.tsx`
- Modify: `frontend/Dockerfile` (multi-stage: `npm ci && npm run build`, then `nginx:alpine` with `docker/nginx.conf` and `dist/`)
- Test: `frontend/src/lib/calendar.test.ts`, `frontend/src/pages/LoginPage.test.tsx`

**Interfaces:**
- Produces:
  - `apiFetch<T>(path: string, init?: RequestInit): Promise<T>`. It always sends `credentials: 'same-origin'` and on a non-2xx response throws `ApiError { status; code; message }`.
  - Hooks:
    - `useMe()`, `useLogin()`, `useLogout()`
    - `useSchedule(from, to)`, with query key `['schedule', from, to]`
    - `useLocations()`, `useEmployees()`
    - `useSuggestions(shiftId | null)`
    - `useAssign()`, `useUnassign()`
    - `useAbsencePreview(params | null)`, `useCreateAbsence()`, `useDeleteAbsence()`
    Every mutation invalidates `['schedule']` and `['suggestions']`.
  - In `calendar.ts`:
    - `type Range = 'week'|'month'`; `type View = 'location'|'employee'`
    - `weekDays(date: string): string[]`, 7 days from Monday to Sunday
    - `monthGrid(date: string): string[][]`, the Monday-start weeks covering the month (5–6 rows)
    - `rangeFor(range: Range, date: string): { from: string; to: string }`. For a week, that's the week's Monday to Sunday. For a month, it's the first and last cells of `monthGrid`.
    - `step(range: Range, date: string, dir: -1|1): string`
    - `weekLabel(date): string`, which gives `'Week 49 · 30 Nov – 6 Dec 2026'`
    - `monthLabel(date): string`, which gives `'December 2026'`
    - `shortDate(date): string`, which gives `'30.11'`
    - `dayHeader(date): string`, which gives `'Mon 30.11'`
    - `shiftStatus(s: ShiftDto): 'unfilled'|'partial'|'filled'`
    - `shiftHours(s: ShiftDto): number`
    - `formatHours(h: number): string`, with the same rule as the backend
    - `mapsUrl(address: string): string`, which gives `https://www.google.com/maps/search/?api=1&query=<encoded>`
  - `useCalendarParams(role: Role): { view; range; date; focus: 'all' | number; set(p: Partial<...>): void }`. It is backed by `useSearchParams`, with keys `view`, `range`, `date` and `focus`. Defaults: `view` is `location` for the manager and `employee` for an employee, `range` is `week`, `date` is today (local), and `focus` is `all`.
  - `LoginPage` shows the demo list of the 8 `EMPLOYEES` emails, defined as a constant in the page with password `Employee123!`. Clicking a row fills both fields. On success it navigates to `/`.
  - `App` routes:
    - `/login` → `LoginPage`
    - `/` → `AppShell` wrapping `CalendarPage`, guarded by `useMe`; a 401 redirects to `/login`.
    - `AppShell` shows the app name, the user name, a logout button, and the footer `Demo – fictional data`.

- [x] **Step 1: Write the failing tests** in `calendar.test.ts`:
  - `weekLabel('2026-12-01') === 'Week 49 · 30 Nov – 6 Dec 2026'`
  - **Review Focus 5:** `weekLabel('2026-12-30') === 'Week 53 · 28 Dec 2026 – 3 Jan 2027'`. When the range spans years, both dates get their year.
  - `rangeFor('month','2026-12-15')` gives `{from:'2026-11-30', to:'2027-01-03'}`.
  - `step('month','2026-12-15',1)` gives `'2027-01-15'`.
  - `monthGrid('2027-02-10').length === 4`
  - `shiftStatus` returns all three statuses for 0/2, 1/2 and 2/2 assignments.
  - `formatHours(22.5) === '22.5'`
- [x] **Step 2: Write the failing tests** in `LoginPage.test.tsx`:
  - It renders 8 demo rows and none containing `manager@`.
  - Clicking `anna@cleaning.demo` fills the email and password inputs.
  - Submitting calls `fetch('/api/auth/login', …)`, with fetch mocked.
- [x] **Step 3:** Run `cd frontend && npm test`. Expected: FAIL.
- [x] **Step 4:** Implement. Use date-fns, with dates parsed via `parseISO` and formatted via `format` using `'d MMM'`, `'d.M'` and `'EEE'` with the en-GB locale.
- [x] **Step 5:** Run `npm test` and `npm run build`. Expected: PASS, with the build succeeding.
- [x] **Step 6:** Run `docker compose up --build -d web` and open `http://localhost:8080`. Expected: the login page; logging in as anna lands on an empty calendar page shell.
- [x] **Step 7:** Commit with `feat(frontend): api client, calendar utils, url state, login`.

### Task 11: Toolbar and week grid (Location and Employee views)

**Files:**
- Create: `frontend/src/components/Toolbar.tsx`, `frontend/src/components/WeekGrid.tsx`, `frontend/src/components/ShiftCard.tsx`, `frontend/src/components/AbsenceBand.tsx` (+ `.module.css` each), `frontend/src/pages/CalendarPage.tsx`
- Test: `frontend/src/components/WeekGrid.test.tsx`

**Interfaces:**
- Consumes: hooks, `calendar.ts` and `useCalendarParams` (Task 10).
- Produces:
  - `Toolbar` props: `{ params; label: string; locations; employees }`. It contains:
    - the `[Location|Employee]` and `[Week|Month]` segmented toggles;
    - ◀ and ▶ buttons that call `step`, and a Today button;
    - the focus `<select>`, shown in the Month range only (Task 12 uses it);
    - an "N unfilled" toggle chip, for the manager only, which sets the local `onlyUnfilled` state passed down from `CalendarPage`.
  - `WeekGrid` props: `{ view: View; days: string[]; schedule: ScheduleDto; locations: LocationDto[]; employees: EmployeeDto[]; me: UserDto; onlyUnfilled: boolean; onShiftClick(shiftId: number): void; onAbsenceClick(a: AbsenceDto): void; onEmployeeMenu?(employeeId: number): void }`.
    - **Location view:** one row per location, with the shifts on that day and location inside each cell.
    - **Employee view:** one row per employee, with the row header showing `{name}` and `{formatHours(week total)} / 37.5 h`. Cells hold that employee's shifts, labeled with the location name, and an `AbsenceBand` when the day is inside an absence.
    - For an employee viewer, their own row is first and has the class `own`, and every `ShiftCard` they are assigned to has the class `mine`.
    - `onEmployeeMenu` is only passed for the manager. It renders the name as a button that opens a menu with "Mark absent…".
  - `ShiftCard` shows `HH:MM–HH:MM`, the assigned names as colored chips, and a status class of `unfilled` (grey hatched), `partial` (amber, with "1/2") or `filled`.
  - `AbsenceBand`:
    - `sick` is red and labeled "Sick";
    - `holiday` is blue and labeled "Holiday";
    - `absent` is grey and labeled "Absent".
  - `CalendarPage` reads the params, fetches `useSchedule(rangeFor(...))`, and renders `Toolbar` plus `WeekGrid` (or `MonthGrid` after Task 12). It also holds the selected-shift, dialog and cover-panel state used in Tasks 13 and 14.

- [x] **Step 1: Write the failing tests**, with a fixture schedule of 2 locations, 3 employees, one unfilled shift, one partial shift and one holiday:
  - The Location view renders 2 rows, and the unfilled card has class `unfilled`.
  - `onlyUnfilled` hides filled cards.
  - The Employee view shows `5 / 37.5 h` for an employee with two 2.5 h shifts.
  - With `me` set to an employee, that employee's row is first, has class `own`, and their cards have class `mine`.
  - A holiday renders the "Holiday" band for the manager, and an `absent` record renders "Absent".
  - Clicking a card calls `onShiftClick` with its id.
- [x] **Step 2:** Run `npm test -- WeekGrid`. Expected: FAIL.
- [x] **Step 3:** Implement. The grid is CSS grid with `grid-template-columns: 180px repeat(7, minmax(120px, 1fr))` inside a horizontally scrollable wrapper.
- [x] **Step 4:** Run `npm test`. Expected: PASS.
- [x] **Step 5:** Commit with `feat(frontend): toolbar and week grid`.

### Task 12: Month grid

**Files:**
- Create: `frontend/src/components/MonthGrid.tsx` (+ `.module.css`)
- Modify: `frontend/src/pages/CalendarPage.tsx`
- Test: `frontend/src/components/MonthGrid.test.tsx`

**Interfaces:**
- Consumes: `monthGrid`, `shiftStatus` (Task 10); `ShiftCard`, `AbsenceBand` (Task 11).
- Produces: `MonthGrid` props: `{ view; date; focus: 'all'|number; schedule; locations; employees; me; onShiftClick; onDayClick(date: string) }`.
  - **Focus `all`, Location view:** each day cell shows `{n} shifts · {u} unfilled`, plus a red dot when `u > 0`. The unfilled count includes partial shifts.
  - **Focus `all`, Employee view:** each day cell shows `{w} working · {a} absent`.
  - **Focus on one location or employee:** each day cell shows compact `ShiftCard`s for that location or employee, plus that employee's `AbsenceBand`.
  - Days outside the month are dimmed.
  - Clicking a day number calls `onDayClick`. `CalendarPage` then sets `range: 'week'` and `date` to that day.

- [x] **Step 1: Write the failing tests.**
  - `date='2026-12-15'` renders 35 day cells.
  - The cell for 1.12 shows `3 shifts · 1 unfilled` and a red dot.
  - The Employee view summary counts are correct.
  - With focus on a location, only that location's cards render.
  - Clicking day number `9` calls `onDayClick('2026-12-09')`.
- [x] **Step 2:** Run `npm test -- MonthGrid`. Expected: FAIL.
- [x] **Step 3:** Implement, and wire it into `CalendarPage` using the toolbar focus select (options: All, then each location or employee depending on the view).
- [x] **Step 4:** Run `npm test`. Expected: PASS.
- [x] **Step 5:** Commit with `feat(frontend): month view`.

### Task 13: Shift side panel (manager assign/unassign; employee read-only)

**Files:**
- Create: `frontend/src/components/ShiftPanel.tsx` (+ `.module.css`)
- Modify: `frontend/src/pages/CalendarPage.tsx`
- Test: `frontend/src/components/ShiftPanel.test.tsx`

**Interfaces:**
- Consumes: `useSuggestions`, `useAssign`, `useUnassign` (Task 10); `mapsUrl`, `formatHours`.
- Produces: `ShiftPanel` props: `{ shift: ShiftDto; location: LocationDto; employees: EmployeeDto[]; me: UserDto; onClose(): void }`.
  - **Header:** location name, address, `mapsUrl` "Map" link, `dayHeader(date)`, times, and `{assigned}/{required} staffed`.
  - **Assigned list:** each employee, with a remove (×) button for the manager only.
  - **Manager only, "Available" section:** each available suggestion shows its name, `{formatHours(weekHours)} / 37.5 h this week`, plus ` · worked here before` when that applies, and an **Assign** button. The buttons are disabled when the shift is full.
  - **Manager only, "Unavailable" section:** greyed rows listing every reason, with disabled Assign buttons.
  - **Employees:** no suggestions section and no buttons.
  - An `ApiError` on assign is shown inline using its message.

- [x] **Step 1: Write the failing tests**, with `fetch` mocked:
  - The manager sees "Available" rows in the API order, plus an unavailable row showing `Sick leave 1.12–3.12` with its Assign button disabled.
  - Clicking Assign POSTs to `/api/shifts/7/assignments` with `{"employeeId":3}`.
  - An employee viewer sees no Assign or × buttons, and the Map link `href` contains `maps/search`.
  - A 409 response shows its message.
- [x] **Step 2:** Run `npm test -- ShiftPanel`. Expected: FAIL.
- [x] **Step 3:** Implement. Open the panel from `onShiftClick` in both grids.
- [x] **Step 4:** Run `npm test`. Expected: PASS.
- [x] **Step 5:** Commit with `feat(frontend): shift panel with suggestions`.

### Task 14: Absence dialog, "Shifts to cover" panel, remove absence

**Files:**
- Create: `frontend/src/components/AbsenceDialog.tsx`, `frontend/src/components/CoverPanel.tsx` (+ `.module.css`)
- Modify: `frontend/src/pages/CalendarPage.tsx`
- Test: `frontend/src/components/AbsenceDialog.test.tsx`, `frontend/src/components/CoverPanel.test.tsx`

**Interfaces:**
- Consumes: `useAbsencePreview`, `useCreateAbsence`, `useDeleteAbsence` (Task 10); `ShiftPanel` (Task 13).
- Produces:
  - `AbsenceDialog` props: `{ employee: EmployeeDto; onClose(): void; onCreated(result: CreateAbsenceResult): void }`. The fields are:
    - a type radio: Sick leave (default) or Holiday;
    - a start date (default: today);
    - an end date, which defaults to the start date and follows it until it's edited;
    - an optional note.
    Below the fields is the preview line `This will remove {n} shift(s)`. Confirm is disabled while end < start.
  - `CoverPanel` props: `{ shifts: ShiftDto[]; locations; employees; me; onClose(): void }`. Its title is `Shifts to cover ({n})`. It lists each freed shift, and clicking one opens it in `ShiftPanel` with a "Back to list" link. Shifts that become filled show a ✓.
  - The manager clicks an `AbsenceBand` to open a small popover showing type, dates, note and a **Remove absence** button.

- [x] **Step 1: Write the failing tests.**
  - `AbsenceDialog`:
    - Changing the start date to 2026-12-03 also sets the end date to 2026-12-03.
    - An end date before the start disables Confirm.
    - A preview response with 2 shifts shows `This will remove 2 shifts`.
    - Confirming POSTs `{employeeId, type:'holiday', startDate, endDate}` and calls `onCreated`.
  - `CoverPanel`:
    - Its title shows `Shifts to cover (2)`.
    - Clicking an item renders `ShiftPanel` for that shift.
- [x] **Step 2:** Run `npm test -- Absence Cover`. Expected: FAIL.
- [x] **Step 3:** Implement, and wire them into `CalendarPage`: the employee menu "Mark absent…" opens `AbsenceDialog`, `onCreated` opens `CoverPanel`, and the absence band click opens the popover.
- [x] **Step 4:** Run `npm test`. Expected: PASS.
- [x] **Step 5:** Commit with `feat(frontend): absences with cover suggestions`.

### Task 15: README and end-to-end demo check

**Files:**
- Create: `README.md`

**Contents:** a one-paragraph description; `docker compose up --build` → `http://localhost:8080`; dev mode; the credentials table from spec §10 including the manager; the architecture sketch; the business rules summary; test commands; and the note "Demo – all people, contracts and schedules are fictional; location names and addresses are real public places in Oulu."

- [x] **Step 1:** Run `docker compose down -v && docker compose up --build -d`. Expected: all 3 services are healthy.
- [x] **Step 2:** Run `cd backend && npm test && cd ../frontend && npm test`. Expected: all PASS.
- [x] **Step 3: Manual demo script** at `http://localhost:8080`, where every step must behave as described:
  1. Log in as manager. The Location/Week view of the current week shows hatched unfilled cards, and the "N unfilled" chip filters them.
  2. Click an unfilled card. The panel shows Available employees, ranked with their hours, and greyed Unavailable ones with reasons. Assign one, and the card updates.
  3. Switch to the Employee view. Hours are shown per row, and Elina's holiday shows as a blue band in week 51.
  4. On an employee, choose Mark absent… → Sick leave for 3 days. The preview count matches. Confirm, and Shifts to cover opens; cover every shift.
  5. Check Month view, with All and with one location. Then cross Dec→Jan with ▶; the labels are correct.
  6. Log out and use the demo list to log in as anna. The view is read-only, anna's row is pinned and highlighted, colleagues' absences show as "Absent", and the Map link opens Google Maps.
- [x] **Step 4:** Commit with `docs: README with demo instructions`.

---

## Self-review notes

- **Spec coverage:**
  - §2 goals: Tasks 5, 6, 7, 11–14.
  - §5 architecture: Tasks 1, 9, 10.
  - §6 data model: Task 2.
  - §7 rules: Tasks 6 and 7.
  - §8 API: Tasks 4–7.
  - §9 UI: Tasks 10–14.
  - §10 seed: Task 8.
  - README: Task 15.
- **Seed holiday week:** the spec says "week 51". The plan makes it "2 weeks after the seed week", which is week 51 for today's date and keeps the demo correct if it's seeded later.
