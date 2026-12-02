# Swap Suggestions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Suggest two-person swaps that remove a tight bike trip when nobody free can take either shift, and make a chosen swap in one click.

**Architecture:** A backend service tries each candidate swap inside a savepoint, checks it with the existing `unavailabilityReasons` and `findTightTrips`, and rolls it back; a second endpoint makes a swap all-or-nothing. The shift panel asks for suggestions only for an assigned person with a tight trip.

**Tech Stack:** Express, Drizzle (Postgres), zod, Vitest + supertest; React, TanStack Query, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-02-swap-suggestions-design.md`

## Global Constraints

- Manager only: both endpoints 403 for employees, 401 without login.
- At most 3 suggestions; same-day first, then smallest length difference between S and T, then T's date and start time.
- Candidates: T is one of Q's shifts in the ISO week of S; neither S nor T before today.
- A suggestion leaves no tight trip for P or Q on the days of S and T, and breaks no rule.
- No suggestions when a direct fix exists: someone available for A or B with `travelWarning === null`.
- Apply: lock shifts lower id first, then employees; 409 `SWAP_CONFLICT` with reasons, nothing saved; tight trips never block.
- Work on `main` (user preference).

## Review Focus

1. The schedule changes between suggestion and Swap (P or Q no longer on the shift) — 409, nothing saved. Test in Task 1.
2. A candidate that would push Q over the weekly hours limit — not suggested. Test in Task 1.
3. A tight trip on a past day — no suggestions. Test in Task 1.
4. A location without coordinates in the swap — no crash; it cannot make a tight trip. Covered by `findTightTrips` skipping null coords.
5. Several tight trips for one person in one day (three shifts) — the trip asked about is the one involving `shiftId`; a swap must leave none on that day. Test in Task 1 via "leaves neither person a tight trip".

---

### Task 1: Backend — suggest and make swaps

**Files:**
- Create: `backend/src/services/swaps.ts`, `backend/src/routes/swaps.ts`, `backend/test/swaps.test.ts`
- Modify: `backend/src/app.ts` (mount `/api/swaps` with `createSwapsRouter(today)`), `backend/src/lib/errors.ts` (details type), `shared/dto.ts`

**Interfaces:**
- Produces (shared/dto.ts):
  - `SwapShiftDto { shiftId: number; date: string; startTime: string; endTime: string; locationName: string }`
  - `SwapDto { employeeId: number; employeeName: string; otherEmployeeId: number; otherEmployeeName: string; give: SwapShiftDto; take: SwapShiftDto }`
  - `SwapConflictDto { reasons: string[] }`; `ApiErrorBody.error.details` widens to `AutofillConflictDto[] | SwapConflictDto[]`.
- Produces (service): `suggestSwaps(employeeId: number, shiftId: number, today: string): Promise<SwapDto[]>`, `applySwap(input: SwapInput, today: string): Promise<AssignmentDto[]>` where `SwapInput = { employeeId, giveShiftId, otherEmployeeId, takeShiftId }`.
- Routes: `GET /api/swaps?employeeId&shiftId`, `POST /api/swaps` (201).

- [ ] **Step 1: Write the failing tests** in `backend/test/swaps.test.ts` with `createApp({ today: () => '2026-12-09' })`, NEAR/FAR locations as in autofill.test. Scenario: Ann has FAR 15:00–17:00 and NEAR 17:00–19:00 on 2026-12-09 (tight); Ben has FAR 17:00–19:00 that day; nobody else.
  - `suggests swapping with a colleague when nobody is free` → one suggestion: Ann gives NEAR 17:00, takes Ben's FAR 17:00.
  - `suggests nothing when someone free could take a shift` → add Cid, free → `[]`.
  - `leaves out a swap that would give the colleague a tight trip` → Ben also has NEAR 19:00–20:00… (Ben's own day makes FAR 17:00 swap fine but NEAR→ … ) assert no suggestion when Ben's other shift would become a tight trip.
  - `leaves out a swap over the colleague's weekly hours` → Ben maxWeeklyHours so that taking the longer shift exceeds it → `[]`.
  - `suggests nothing for a past day` → trip on 2026-12-08 → `[]`.
  - `makes the swap` → POST → 201, assignments now Ann@BenFar, Ben@AnnNear, Ann still on FAR 15:00.
  - `refuses when the schedule has changed` → remove Ben's assignment first → 409 `SWAP_CONFLICT`, nothing changed.
  - access: employee 403 / no login 401 for GET and POST.
- [ ] **Step 2: Run** `npx vitest run test/swaps.test.ts` — Expected: FAIL (route missing).
- [ ] **Step 3: Implement** the service: one outer transaction rolled back at the end; each candidate in a nested `tx.transaction` (savepoint) that deletes P@S and Q@T, checks `unavailabilityReasons` both ways, inserts both, checks `findTightTrips` for P and Q on both dates via `tripShiftsOf`, then `rollback()`; the direct-fix check uses `getSuggestions(shift, tx)`. Routes with zod (`id` validators), managerOnly.
- [ ] **Step 4: Run** the backend suite — Expected: all pass.
- [ ] **Step 5: Commit** `feat(backend): suggest and make swaps for tight trips`.

### Task 2: Frontend — swap suggestions in the shift panel

**Files:**
- Create: `frontend/src/components/SwapSuggestions.tsx`, `.module.css`, `.test.tsx`
- Modify: `frontend/src/api/hooks.ts`, `frontend/src/api/client.ts` (details type), `frontend/src/components/ShiftPanel.tsx`

**Interfaces:**
- Consumes: `SwapDto`, `GET/POST /api/swaps` from Task 1.
- Produces: `useSwaps(employeeId: number, shiftId: number)`, `useSwap()`; `<SwapSuggestions employeeId shiftId />`.

- [ ] **Step 1: Write the failing tests** in `SwapSuggestions.test.tsx`:
  - shows the first swap as "Ville takes Oulu City Library Thu 3.12 10:00–13:00 from Laura" and "Laura takes Oulu City Theatre Thu 3.12 10:00–13:00 from Ville", a **Swap** button, and "Show 2 more swaps" that reveals the others.
  - renders nothing when the list is empty.
  - **Swap** posts `{ employeeId, giveShiftId, otherEmployeeId, takeShiftId }`.
  - a 409 shows the reasons in an alert.
  - ShiftPanel test: an assigned person with a tight trip asks `/api/swaps?employeeId=…&shiftId=…`; one without does not.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the hooks (`useChange` for the swap so the schedule refreshes) and component; ShiftPanel renders it under the travel note of each assigned person that has one.
- [ ] **Step 4: Run** `npx tsc --noEmit && npx vitest run` — Expected: all pass.
- [ ] **Step 5: Commit** `feat(frontend): swap suggestions for tight trips`.

### Task 3: Docs and a check in the real app

- [ ] README "Try this" step 4: one sentence on swap suggestions.
- [ ] `docker compose up -d --build api web`; call `GET /api/swaps` for the demo tight trip (expect `[]`: free people exist) to confirm the endpoint works; no data changes.
- [ ] Commit `docs: swap suggestions`.
