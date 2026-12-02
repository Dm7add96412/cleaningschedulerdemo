# Shift planner: Design

Date: 2026-12-02
Status: Approved (the user chose each part below in conversation; the small calls marked
"builder's call" were made while they were away and are listed for them to check)

## Intent

Shifts are planned a week or a month at a time. Today the manager can only fill them by hand or
with Autofill, which fills open places in the period on screen. The shift planner plans a whole
empty week or month in one go, evening out the hours between people over time, and warns the
manager when next week has nobody planned yet.

## Goals

- Under the sidebar's **Views**, a new **Actions** section with **Shift planner** (manager only).
- The planner offers only **future weeks or months with nobody assigned** (the user's rule).
- **Plan automatically** proposes a person for every place in the chosen period.
- **Even things out:** whoever worked fewer hours in the previous week (or month) gets more now.
- Distances count: tight bike trips are avoided whenever someone else can take the place.
- The manager sees the proposal as a draft calendar, changes any place, then **Approve** saves
  everything at once, or **Discard** throws it away. Nothing is saved before Approve.
- A warning sign on **Shift planner** whenever next week has nobody planned, i.e. from a week
  before an empty week begins.

## Non-goals and anti-goals

- No replanning of periods that already have assignments (the user's rule).
- No saved drafts: the draft lives in the browser until Approve (the user chose approach A).
- Never a plan that breaks a scheduling rule; Approve re-checks everything and saves all or none.
- Employees never see the planner or the warning.

## Approaches

- **A. Draft calendar on the planner page (chosen).** The proposal shown in the familiar week grid,
  dashed as a draft; click a shift to change its person; hours table; Approve or Discard.
- B. Autofill's row list on a page: quick, but 260 rows are tedious and a person's week is hidden.
- C. Server-saved drafts: resumable over days, but a draft state in the database and every rule.

## The design

**Periods.** A week is Monday–Sunday (ISO); a month is a calendar month. A period is *empty* when
none of its shifts has anyone assigned (shifts come from the contracts, created on demand with
`ensureShifts`). *Future* means it starts after today. The planner lists the empty future weeks
among the next 8 and the empty future months among the next 3 (builder's call).

**Previous period.** The week before the week, or the month before the month.

**Planning (backend).** Like Autofill's preview, in a transaction that is rolled back: places are
taken in date and time order, each proposal inserted so later places see it. For each place the
available people (the existing rules: absence, busy, weekly hours limit) are ranked:
1. no tight bike trip first;
2. then the lowest *running total* = hours in the previous period + hours planned so far in this
   period (this is the evening out);
3. then worked at this location before, then name.
The best becomes the proposal; the rest, in that order, are the alternatives. A place nobody can
take stays open.

**Warning.** *Next week* is the ISO week after the current one. If it has shifts and nobody on any
of them, the manager sees ⚠ on **Shift planner**, and the planner page says, for example,
"Week 50 · 7 Dec – 13 Dec 2026 starts in 5 days and has nobody planned."

**API (manager only).**
- `GET /api/planner/periods` → `PlannerPeriodsDto { weeks: PeriodDto[]; months: PeriodDto[];
  nextWeekEmpty: PeriodDto | null }`, `PeriodDto { from: string; to: string }`.
- `POST /api/planner/preview` with `{ from, to }` (must be an empty future week or month, else 409
  `PERIOD_NOT_EMPTY` / 400) → `PlannerPreviewDto { previousHours: { employeeId, hours }[];
  places: AutofillPlaceDto[] }`.
- Approve uses the existing `POST /api/autofill/apply` (all or nothing, every rule re-checked,
  up to 500 rows).

**Screen.** Route `/planner`. Sidebar: **Views** (Location, Employee) then **Actions** (Shift
planner, with ⚠ when next week is empty). On the page:
- a choice of Week or Month and a list of the empty periods; **Plan automatically**;
- while planning, "Planning…";
- the draft: one week grid per week of the period (Location view), proposals dashed; clicking a
  shift opens a side panel listing who could take each place there (proposal and alternatives
  with their running hours), choose one or leave the place open;
- an hours table: each person's previous-period hours → planned hours in this draft;
- **Discard** and **Approve N**; after Approve, a confirmation with a link to that period in the
  calendar; refusals from Approve are shown with their reasons.

## Left to the builder

Wording, styling, how the draft grid is drawn (reusing the week grid where possible), and query
layout, as long as the behaviour above holds.
