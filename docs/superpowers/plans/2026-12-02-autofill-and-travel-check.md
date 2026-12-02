# Autofill and Travel Check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the manager an Autofill tool that proposes people for open places (to confirm, change or cancel), and warn the manager about back-to-back shifts too far apart to cycle between.

**Architecture:** Locations get coordinates. A pure `travel` module estimates bike minutes and finds tight trips. The suggestions service gains a travel note and ranks tight trips last. Autofill reuses the suggestions service inside a transaction: proposals are inserted as it goes so later places see them, then rolled back for a preview, or kept (after re-checking every rule) when the manager applies. The frontend shows ⚠ on cards, notes in the shift panel, and an Autofill side panel.

**Tech Stack:** Express, Drizzle ORM + Postgres, zod, Vitest + supertest (backend); React, TanStack Query, Vitest + Testing Library (frontend).

**Spec:** `docs/superpowers/specs/2026-12-02-autofill-and-travel-check-design.md`

## Global Constraints

- Bike estimate: `neededMinutes = ceil(distanceKm × DETOUR_FACTOR / BIKE_SPEED_KMH × 60) + BUFFER_MINUTES`, defaults `BIKE_SPEED_KMH = 15`, `DETOUR_FACTOR = 1.3`, `BUFFER_MINUTES = 5`, overridable by env vars of the same names.
- Tight trip: consecutive shifts of one person on one day, at different locations that both have coordinates, where `neededMinutes > gap`.
- Message copy: `Tight trip: <from location> → <to location>, ~<needed> min by bike, <gap> min between`.
- Travel warnings never block an assignment. Travel warnings and autofill are manager-only; employees get `travelWarnings: []`.
- Autofill never proposes or applies a shift dated before today (`todayInHelsinki()`).
- Autofill ranking: no tight trip → fewest week hours (real + proposed) → worked here before → name (`'fi'` collation). The "Available" list uses the same order.
- Apply is all-or-nothing; any rule failure → 409 `AUTOFILL_CONFLICT` with per-row reasons, nothing saved.
- Nothing about people or locations is hard-coded outside `backend/src/seed/`.

## Review Focus

1. A location with no coordinates (added later, or an old database before backfill) — no warning, no crash. → Task 2 test `ignores locations without coordinates`.
2. A person with three shifts in a day — only consecutive pairs are compared (A→B and B→C, not A→C). → Task 2 test `compares only consecutive shifts`.
3. A shift needing 2 more people — two proposals, never the same person twice. → Task 5 test `fills every place of a shift with different people`.
4. The manager edits rows so one person is double-booked or over the limit — apply refuses all with reasons. → Task 5 test `refuses the whole set when the rows break a rule together`.
5. The schedule changes between preview and apply (someone assigned by hand meanwhile, shift now full) — 409, nothing saved. → Task 5 test `refuses a row whose shift has filled up since the preview`.

---

## File Structure

Backend
- `backend/src/db/schema.ts` — `latitude`, `longitude` on `locations`. Migration `backend/drizzle/0001_*.sql` via `npm run db:generate`.
- `backend/src/seed/data.ts`, `seed.ts` — coordinates for the 8 locations, backfill.
- `backend/src/config.ts` — `travel` settings.
- `backend/src/lib/travel.ts` (new) — pure estimate and tight-trip finder.
- `backend/src/services/travel.ts` (new) — loads shifts + locations and returns `TravelWarningDto[]`.
- `backend/src/services/shifts.ts` — `getSchedule` adds `travelWarnings`.
- `backend/src/lib/ranking.ts`, `services/availability.ts` — travel note and ranking.
- `backend/src/services/autofill.ts`, `backend/src/routes/autofill.ts` (new).
- `backend/src/lib/errors.ts` — optional `details` on `AppError`.
- `backend/src/app.ts` — `createApp({ today })`, mount `/api/autofill`.

Shared: `shared/dto.ts`.

Frontend
- `frontend/src/api/client.ts`, `hooks.ts` — `details` on `ApiError`; `useAutofillPreview`, `useAutofillApply`.
- `frontend/src/components/ShiftCard.tsx`, `WeekGrid.tsx`, `MonthGrid.tsx` — ⚠ on cards.
- `frontend/src/components/ShiftDetails.tsx` — warnings under assigned people and in the Available list.
- `frontend/src/components/AutofillPanel.tsx` (+ `.module.css`, `.test.tsx`) (new).
- `frontend/src/components/Toolbar.tsx`, `pages/CalendarPage.tsx` — Autofill button and panel.
- `frontend/src/lib/calendar.ts` — `autofillScope`, `openPlacesIn`.

---

### Task 1: Location coordinates

**Files:**
- Modify: `backend/src/db/schema.ts:36-41`, `backend/src/seed/data.ts`, `backend/src/seed/seed.ts`, `shared/dto.ts`, `backend/test/helpers.ts` (`makeLocation`), `frontend/src/test/fixtures.ts`
- Create: `backend/drizzle/0001_<generated>.sql`
- Test: `backend/test/seed.test.ts`

**Interfaces:**
- Produces: `locations.latitude`, `locations.longitude` (`doublePrecision`, nullable); `LocationDto { …; latitude: number | null; longitude: number | null }`; `makeLocation(name: string, coords?: { latitude: number; longitude: number })`.

- [ ] **Step 1: Write the failing tests** in `seed.test.ts`:

```ts
it('gives every location real coordinates in Oulu', () => {
  for (const l of data.locations) {
    expect(l.latitude, l.name).toBeGreaterThan(64.9);
    expect(l.latitude, l.name).toBeLessThan(65.1);
    expect(l.longitude, l.name).toBeGreaterThan(25.3);
    expect(l.longitude, l.name).toBeLessThan(25.6);
  }
});

it('fills in missing coordinates of seeded locations, and nothing else', async () => {
  await db.update(locations).set({ latitude: null, longitude: null });
  expect(await runSeed(TODAY)).toBe(false);
  expect(await load()).toEqual(data);
});
```

- [ ] **Step 2: Run** `cd backend && npx vitest run test/seed.test.ts` — expected FAIL (no such column / undefined).
- [ ] **Step 3: Implement.** Add the columns, run `npm run db:generate` (commit the generated SQL and meta). Look up each address's coordinates once (OpenStreetMap) and add `latitude`/`longitude` to each entry in `LOCATIONS`. In `runSeed`'s already-seeded branch, after the rename loop: for each seeded location, `update locations set latitude, longitude where name = … and latitude is null`. Add the optional coords to `makeLocation` and `null` coords to the frontend `locations` fixture.
- [ ] **Step 4: Run** backend `npx vitest run` and `npm run typecheck`, frontend `npx tsc --noEmit` — all PASS.
- [ ] **Step 5: Commit** `feat(backend): coordinates for locations`.

### Task 2: Bike estimate and tight trips (pure)

**Files:**
- Create: `backend/src/lib/travel.ts`, `backend/test/travel.test.ts`
- Modify: `backend/src/config.ts`, `backend/test/env.test.ts` only if config parsing is tested there

**Interfaces:**
- Produces:
  - `config.travel: TravelSettings` where `interface TravelSettings { bikeSpeedKmh: number; detourFactor: number; bufferMinutes: number }`
  - `distanceKm(a: Coords, b: Coords): number` (haversine, R = 6371 km); `type Coords = { latitude: number; longitude: number }`
  - `bikeMinutes(a: Coords, b: Coords, s: TravelSettings): number`
  - `interface TripShift { shiftId: number; date: string; startTime: string; endTime: string; locationName: string; coords: Coords | null }`
  - `interface TightTrip { fromShiftId: number; toShiftId: number; neededMinutes: number; gapMinutes: number; message: string }`
  - `findTightTrips(shifts: TripShift[], s: TravelSettings): TightTrip[]` — one person's shifts, any order, any days.

- [ ] **Step 1: Write the failing tests** (settings `{ bikeSpeedKmh: 15, detourFactor: 1.3, bufferMinutes: 5 }`):

```ts
it('measures distance on the globe', () => {
  // 0.1° of latitude ≈ 11.12 km
  expect(distanceKm({ latitude: 65, longitude: 25.5 }, { latitude: 65.1, longitude: 25.5 })).toBeCloseTo(11.12, 1);
});
it('rounds the ride up and adds the buffer', () => {
  // 11.12 km × 1.3 / 15 km/h = 57.8 min → 58 + 5
  expect(bikeMinutes(A, B11km, s)).toBe(63);
});
it('flags back-to-back shifts too far apart, with the message', () => { /* 17:00 end at A, 17:00 start at B11km */
  expect(findTightTrips(shifts, s)).toEqual([{ fromShiftId: 1, toShiftId: 2, neededMinutes: 63, gapMinutes: 0,
    message: 'Tight trip: A → B, ~63 min by bike, 0 min between' }]);
});
it('accepts a gap that is long enough', ...);            // gap 63 → []
it('never flags the same location', ...);
it('ignores locations without coordinates', ...);
it('compares only consecutive shifts', ...);            // A 8–9, B 9–10, A 10–11 → two trips, not three
it('never compares shifts on different days', ...);
```

- [ ] **Step 2: Run** `npx vitest run test/travel.test.ts` — FAIL (module not found).
- [ ] **Step 3: Implement** `lib/travel.ts`; `config.travel` reads `BIKE_SPEED_KMH`, `DETOUR_FACTOR`, `BUFFER_MINUTES` with `Number(process.env.X ?? default)`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(backend): estimate bike time between shifts`.

### Task 3: Travel warnings in the schedule

**Files:**
- Create: `backend/src/services/travel.ts`
- Modify: `backend/src/services/shifts.ts:64-80`, `shared/dto.ts`, `frontend/src/test/fixtures.ts` (`schedule.travelWarnings = []`)
- Test: `backend/test/schedule.test.ts`

**Interfaces:**
- Consumes: `findTightTrips`, `config.travel` (Task 2).
- Produces:
  - `TravelWarningDto { employeeId: number; fromShiftId: number; toShiftId: number; neededMinutes: number; gapMinutes: number; message: string }`; `ScheduleDto.travelWarnings: TravelWarningDto[]`.
  - `travelWarnings(executor: Executor, from: string, to: string, employeeId?: number): Promise<TravelWarningDto[]>` — assigned shifts in the range, grouped by employee.
  - `tripShiftsOf(executor: Executor, employeeId: number, date: string): Promise<TripShift[]>` — that person's assigned shifts on one day.

- [ ] **Step 1: Write the failing tests:** manager's `GET /api/schedule` lists a warning for a person on two back-to-back shifts at two locations ~11 km apart (coords via `makeLocation`), with exact fields; an employee's response has `travelWarnings: []`.
- [ ] **Step 2: Run** `npx vitest run test/schedule.test.ts` — FAIL.
- [ ] **Step 3: Implement** the service; `getSchedule` adds `travelWarnings: viewer.role === 'manager' ? await travelWarnings(db, from, to) : []`.
- [ ] **Step 4: Run** backend tests + typecheck, frontend `tsc` — PASS.
- [ ] **Step 5: Commit** `feat(backend): travel warnings in the schedule for the manager`.

### Task 4: Travel in suggestions and ranking

**Files:**
- Modify: `backend/src/lib/ranking.ts`, `backend/src/services/availability.ts`, `shared/dto.ts`, `frontend/src/components/ShiftPanel.test.tsx` (`suggestion()` default `travelWarning: null`)
- Test: `backend/test/ranking.test.ts`, `backend/test/suggestions.test.ts`

**Interfaces:**
- Consumes: `tripShiftsOf`, `findTightTrips` (Tasks 2–3).
- Produces:
  - `Candidate` gains `travelWarning: string | null`; `compareCandidates` puts `travelWarning === null` first, then the existing order.
  - `SuggestionDto` gains `travelWarning: string | null`.
  - `getSuggestions(shiftId: number, executor: Executor = db): Promise<SuggestionDto[]>`.

- [ ] **Step 1: Write the failing tests:** ranking — a candidate with a warning and 0 h ranks after one without and 10 h. Suggestions — an available person with a shift ending 17:00 at a far location gets `travelWarning` with the exact message for a 17:00 shift, and is listed after an available person with more hours; unavailable people have `travelWarning: null`.
- [ ] **Step 2: Run** `npx vitest run test/ranking.test.ts test/suggestions.test.ts` — FAIL.
- [ ] **Step 3: Implement.** For an available person: `findTightTrips([...await tripShiftsOf(executor, id, shift.date), thisShiftAsTripShift], config.travel)`, keep trips touching this shift, join their messages with `'; '` or `null`. Use `executor` for every query in `getSuggestions`.
- [ ] **Step 4: Run** backend tests + typecheck — PASS.
- [ ] **Step 5: Commit** `feat(backend): travel notes in suggestions, tight trips ranked last`.

### Task 5: Autofill preview and apply

**Files:**
- Create: `backend/src/services/autofill.ts`, `backend/src/routes/autofill.ts`, `backend/test/autofill.test.ts`
- Modify: `backend/src/app.ts`, `backend/src/lib/errors.ts`, `shared/dto.ts`

**Interfaces:**
- Consumes: `getSuggestions(shiftId, executor)`, `unavailabilityReasons`, `ensureShifts`.
- Produces:
  - `createApp(options?: { today?: () => string }): Express` (default `todayInHelsinki`).
  - `AutofillPlaceDto { shiftId: number; proposed: SuggestionDto | null; alternatives: SuggestionDto[] }`; `AutofillPreviewDto { places: AutofillPlaceDto[] }`.
  - `AutofillConflictDto { shiftId: number; employeeId: number; reasons: string[] }`; `ApiErrorBody.error.details?: AutofillConflictDto[]`.
  - `AppError(status, code, message, details?)`.
  - `POST /api/autofill/preview` body `{ from, to, locationId? }` → `AutofillPreviewDto`; `POST /api/autofill/apply` body `{ assignments: { shiftId, employeeId }[] }` (1–200 rows) → `AssignmentDto[]` (201). Manager only (403 otherwise).
  - `previewAutofill(from, to, today, locationId?)`, `applyAutofill(rows, today)`.

- [ ] **Step 1: Write the failing tests** (`createApp({ today: () => '2026-12-09' })`):
  - `proposes the person with the fewest hours, counting earlier proposals` — two 1-place shifts, A has 0 h, B has 2 h; place 1 → A, place 2 → B if A's proposal pushes A above B.
  - `prefers someone without a tight trip`
  - `fills every place of a shift with different people` — `requiredStaff 2`, empty → 2 rows, different `proposed.employeeId`.
  - `leaves out days before today` — shift on 2026-12-08 not in `places`.
  - `limits to one location when asked`
  - `says when no one is available` — `proposed: null`.
  - `saves nothing on preview` — assignment count unchanged.
  - `applies all rows in one go` — 201, rows in DB.
  - `refuses the whole set when the rows break a rule together` — same person on two overlapping shifts → 409 `AUTOFILL_CONFLICT`, `details` names the row, DB unchanged.
  - `refuses a row whose shift has filled up since the preview`
  - `refuses a row dated before today`
  - `allows a tight trip` — apply succeeds.
  - employee → 403 on both.
- [ ] **Step 2: Run** `npx vitest run test/autofill.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Preview: in `db.transaction`, `ensureShifts`, select shifts in `[max(from, today), to]` (and location) ordered by date, start, location id, id; for each, for each open place: `getSuggestions(shift.id, tx)`, `proposed` = first available, `alternatives` = the other available ones; if proposed, insert the assignment in `tx`. End by throwing a private rollback marker caught outside, returning the collected places. Apply: one transaction; for each row lock the shift (`for update`, as `assignEmployee`), check `date >= today`, capacity, `unavailabilityReasons(tx, …)`; on success insert (so later rows see it), otherwise collect a conflict; if any conflict, throw `AppError(409, 'AUTOFILL_CONFLICT', 'Some assignments could not be made', conflicts)`. `errorHandler` passes `details` through.
- [ ] **Step 4: Run** all backend tests + typecheck — PASS.
- [ ] **Step 5: Commit** `feat(backend): autofill preview and apply`.

### Task 6: Travel warnings in the UI

**Files:**
- Modify: `frontend/src/components/ShiftCard.tsx`, `ShiftCard.module.css`, `WeekGrid.tsx`, `MonthGrid.tsx`, `ShiftDetails.tsx`, `ShiftPanel.tsx`, `pages/CalendarPage.tsx`
- Test: `frontend/src/components/WeekGrid.test.tsx`, `ShiftPanel.test.tsx`

**Interfaces:**
- Consumes: `ScheduleDto.travelWarnings`, `SuggestionDto.travelWarning`.
- Produces: `ShiftCard` prop `travelWarnings?: string[]` (messages for this card); `ShiftPanel`/`ShiftDetails` prop `travelWarnings: TravelWarningDto[]` (those touching the shift).

- [ ] **Step 1: Write the failing tests:** WeekGrid employee view — the cards of both shifts in a warning, in that person's row, show an element with `aria-label="Tight trip"` and the message in the card's `title`; location view — the card's `title` includes `<name>: <message>`. ShiftPanel — the message appears under the assigned person; an Available person with `travelWarning` shows it.
- [ ] **Step 2: Run** the two test files — FAIL.
- [ ] **Step 3: Implement.** A card's warnings = those whose `fromShiftId` or `toShiftId` is the card's shift (employee view: only that row's person). Render `<WarningSign />` in a span with `aria-label="Tight trip"` after the time; append messages to the tooltip.
- [ ] **Step 4: Run** frontend tests + `tsc` — PASS.
- [ ] **Step 5: Commit** `feat(frontend): show tight bike trips to the manager`.

### Task 7: Autofill panel

**Files:**
- Create: `frontend/src/components/AutofillPanel.tsx`, `AutofillPanel.module.css`, `AutofillPanel.test.tsx`
- Modify: `frontend/src/api/client.ts`, `api/hooks.ts`, `lib/calendar.ts`, `components/Toolbar.tsx`, `pages/CalendarPage.tsx`

**Interfaces:**
- Consumes: Task 5 endpoints and DTOs.
- Produces:
  - `ApiError.details?: AutofillConflictDto[]`.
  - `useAutofillPreview(scope: AutofillScope | null)`, `useAutofillApply()` (refreshes like other changes).
  - `interface AutofillScope { from: string; to: string; locationId?: number }`; `autofillScope(range, date, focus, today): AutofillScope` (week: the week clipped to start at today; month: the month's own days clipped to today; `focus` number → `locationId`); `openPlacesIn(shifts: ShiftDto[], scope): number`.
  - `Toolbar` prop `autofill?: { disabled: boolean; open(): void }` — button text `Autofill`, right after the unfilled chip.
  - `AutofillPanel({ scope, title, locations, onClose })`.

- [ ] **Step 1: Write the failing tests:**
  - calendar: `autofillScope('week', '2026-12-09', 'all', '2026-12-10')` → `{ from: '2026-12-10', to: '2026-12-13' }`; month `'2026-12-15'`, focus 3, today `'2026-11-20'` → `{ from: '2026-12-01', to: '2026-12-31', locationId: 3 }`.
  - panel: lists one row per place (date, time, location, a select with the proposed person chosen, "Leave open" option and the alternatives), "No one available" rows, travel warnings under rows; ✕ sets the row to leave open; the button reads `Assign N` counting chosen rows; Assign posts exactly the chosen rows and closes on success; on 409 shows each conflict's reasons on its row and keeps the panel open; Cancel posts nothing.
  - Toolbar/CalendarPage: Autofill button only for the manager in the Location view, disabled when `openPlacesIn` is 0.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** with `SidePanel` (title `Autofill · <week or month label>`), styles following `ShiftPanel.module.css`.
- [ ] **Step 4: Run** frontend tests + `tsc` + `npm run build` — PASS.
- [ ] **Step 5: Commit** `feat(frontend): autofill panel`.

### Task 8: Docs and check in the real app

**Files:**
- Modify: `README.md` (manager features: Autofill and tight trips; the three env settings), `.env.example` (commented `BIKE_SPEED_KMH`, `DETOUR_FACTOR`, `BUFFER_MINUTES`), `docs/specs/2026-12-01-cleaning-scheduler-design.md` (a line pointing to the new design)

- [ ] **Step 1:** Rebuild `docker compose up -d --build api web`; check the API log shows the migration ran and the seed was skipped.
- [ ] **Step 2:** As the manager in a headless browser: open week 50, click Autofill, screenshot the panel; change one row, Assign; check the grid fills; find a tight trip ⚠ (or create one by assigning back-to-back shifts far apart) and screenshot it. Look at the screenshots.
- [ ] **Step 3:** Update the docs; commit `docs: autofill and travel check`.
