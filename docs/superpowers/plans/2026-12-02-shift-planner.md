# Shift Planner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A manager-only Shift planner that plans an empty future week or month in one go, evening out hours against the previous period and avoiding tight bike trips, with a draft to edit and approve, and a warning when next week is empty.

**Architecture:** Two new backend endpoints under `/api/planner` (periods + warning, and a rolled-back preview like Autofill's); approval reuses `POST /api/autofill/apply`. A new `/planner` page reuses `WeekGrid` to draw the draft.

**Tech Stack:** Express, Drizzle (Postgres), zod, Vitest + supertest; React, React Router, TanStack Query, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-02-shift-planner-design.md`

## Global Constraints

- Manager only: 403 for employees, 401 without login; the sidebar's Actions section is hidden from employees.
- Empty = none of the period's shifts has anyone; future = starts after today; weeks are ISO Mon–Sun, months calendar months.
- Lists: empty future weeks among the next 8, empty future months among the next 3.
- Ranking: no tight trip first, then lowest running total (previous-period hours + hours planned so far), then worked here before, then name (`'fi'` collation as in `compareCandidates`).
- Nothing saved before Approve; Approve = `POST /api/autofill/apply`.
- Work on `main`.

## Review Focus

1. A period that gets an assignment between listing and planning — preview refuses with 409 `PERIOD_NOT_EMPTY`. Test in Task 2.
2. Weekly hours limit across a month plan — never exceeded (each proposal inserted before the next). Test in Task 2.
3. A month whose first or last week straddles another month — only the month's own days are planned, but weekly limits count the whole ISO week. Test in Task 2.
4. Next week empty but it has no shifts at all (no contracts) — no warning. Test in Task 1.
5. The manager leaves a place open or picks an alternative, then Approve — exactly the chosen rows are sent. Test in Task 4.

---

### Task 1: Backend — empty periods and the warning

**Files:** Create `backend/src/services/planner.ts`, `backend/src/routes/planner.ts`, `backend/test/planner.test.ts`; modify `backend/src/app.ts` (mount `createPlannerRouter(today)` at `/api/planner`), `shared/dto.ts`.

**Interfaces — Produces:** `PeriodDto { from: string; to: string }`, `PlannerPeriodsDto { weeks: PeriodDto[]; months: PeriodDto[]; nextWeekEmpty: PeriodDto | null }`; service `plannerPeriods(today: string): Promise<PlannerPeriodsDto>`, helper `isEmptyPeriod(executor, from, to): Promise<boolean>` (has shifts, none assigned).

- [ ] **Step 1: Failing tests** (`today` = '2026-12-09', Wed of week 50; one location with a Monday–Sunday contract slot so `ensureShifts` creates shifts):
  - `lists empty future weeks and months` — assign someone on 2026-12-15 (week 51) → weeks exclude week 50 (not future) and week 51, include week 52 `{from:'2026-12-21',to:'2026-12-27'}` …; months exclude December (not future), include January `{from:'2027-01-01',to:'2027-01-31'}`.
  - `warns when next week is empty` → `nextWeekEmpty` = `{from:'2026-12-14',to:'2026-12-20'}`; after an assignment in week 51 → `null`.
  - `does not warn about a week without shifts` → no contract slots → `nextWeekEmpty: null`, `weeks: []`.
  - access 403/401.
- [ ] **Step 2: Run** `npx vitest run test/planner.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** (`ensureShifts` for each listed period first, then count assignments).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(backend): empty periods and the next-week warning for the planner`.

### Task 2: Backend — plan a period

**Files:** Modify `backend/src/services/planner.ts`, `backend/src/routes/planner.ts`, `backend/test/planner.test.ts`, `shared/dto.ts`, `backend/src/lib/ranking.ts` (add `compareForPlan`).

**Interfaces — Produces:** `PlannerPreviewDto { previousHours: { employeeId: number; hours: number }[]; places: AutofillPlaceDto[] }`; `previewPlan(period: PeriodDto, today: string): Promise<PlannerPreviewDto>`; `POST /api/planner/preview {from,to}`. In each place, `SuggestionDto.weekHours` carries the person's running total (previous + planned so far) — the planner shows it as "h this plan".

- [ ] **Step 1: Failing tests:**
  - `gives more to whoever worked less in the previous week` — Ann 6 h last week, Ben 0 h; two 3-h shifts this week → Ben first, then (3 vs 6) Ben again; `previousHours` lists both.
  - `prefers someone without a tight trip`.
  - `never goes over the weekly limit in a month` — Ann limit 3 h, four 3-h shifts in one week of January → Ann at most once.
  - `plans only the month's own days` — January preview has no place dated 2026-12-28..31 or in February.
  - `refuses a period that is not empty or not ahead` — assignment inside → 409 `PERIOD_NOT_EMPTY`; current week → 409; `from/to` not a whole week or month → 400.
  - `saves nothing`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** in a rolled-back transaction: `getSuggestions(shift, tx)` for each place, filter available, re-rank with `compareForPlan` using running totals, insert the best.
- [ ] **Step 4: Run** the backend suite — Expected: PASS.
- [ ] **Step 5: Commit** `feat(backend): plan an empty week or month, evening out hours`.

### Task 3: Frontend — Actions section, route, warning

**Files:** Modify `frontend/src/App.tsx` (route `/planner`), `frontend/src/components/Sidebar.tsx` + `.module.css` + `AppShell.test.tsx`, `frontend/src/api/hooks.ts` (`usePlannerPeriods()`).

- [ ] **Step 1: Failing tests** (AppShell): manager sees heading **Actions** with a **Shift planner** link to `/planner`; employee doesn't; ⚠ on Shift planner when `nextWeekEmpty` is set (read out "Next week has nobody planned"), none when null; a view button on `/planner` goes back to the calendar.
- [ ] **Step 2–4:** Run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit** `feat(frontend): Actions section with the shift planner and its warning`.

### Task 4: Frontend — the planner page

**Files:** Create `frontend/src/pages/PlannerPage.tsx` + `.module.css` + `.test.tsx`, `frontend/src/components/PlanPlacePanel.tsx`; modify `frontend/src/api/hooks.ts` (`usePlanPreview`), `frontend/src/components/WeekGrid.tsx` (+ `draft` prop: dashed cards).

- [ ] **Step 1: Failing tests** (PlannerPage):
  - lists empty weeks; switching to Month lists months; the warning line when `nextWeekEmpty` is set.
  - **Plan automatically** posts `{from,to}` and draws the draft (proposed names in the grid, marked draft); hours table shows `previous → planned`.
  - clicking a shift opens the panel; choosing an alternative or Leave open changes the grid and the hours table.
  - **Approve N** posts exactly the chosen rows to `/api/autofill/apply`, then shows "Planned" with a link to the calendar; a 409 shows the reasons; **Discard** clears the draft without a request.
- [ ] **Step 2–4:** Run (FAIL) → implement → `npx tsc --noEmit && npx vitest run` (PASS) → `npm run build`.
- [ ] **Step 5: Commit** `feat(frontend): the shift planner page`.

### Task 5: Docs and a check in the real app

- [ ] README "Try this": a step for the Shift planner and its warning.
- [ ] `docker compose up -d --build api web`; open `/planner` as the manager, plan an empty period, screenshot the draft; **do not Approve** (keeps the user's data); time the month preview.
- [ ] Commit `docs: shift planner`.
