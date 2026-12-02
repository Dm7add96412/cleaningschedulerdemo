# Autofill and travel check: design

Date: 2026-12-02. Builds on `docs/specs/2026-12-01-cleaning-scheduler-design.md`.

## 1. Intent

Two manager tools for the cleaning scheduler.

1. **Autofill.** Filling open places one by one from the shift panel is slow. An Autofill button
   proposes a person for every open place on screen at once. The manager checks the proposals,
   changes or drops any of them, and then confirms or cancels. Nothing is saved before confirming.
2. **Travel check.** Cleaners mostly get between sites by bicycle. When someone has two shifts on
   the same day at different locations, the gap between them may be too short to cycle from one to
   the other. The app estimates the ride in the background and warns the manager, so the manager can
   decide whether to give one of the shifts to someone else.

## 2. Goals, non-goals, anti-goals

Goals

- Autofill proposes people the way the manager would pick them from the "Available" list: by the
  same scheduling rules, fewest hours first, and avoiding tight bike trips when someone else can
  take the place.
- The manager can confirm, cancel or change each proposal before anything is saved.
- Tight trips are flagged wherever the manager looks: the grid, the shift panel, the "Available"
  list and the autofill proposals.
- Travel times are realistic for cycling in Oulu.

Non-goals

- Exact route planning, or public transport and car travel.
- Blocking an assignment because of travel. It is a warning only; the manager decides.
- Autofill re-arranging shifts that are already filled.
- Employees seeing travel warnings or autofill.

Anti-goals (a failure even if it works)

- Autofill saving anything without the manager's confirmation.
- A warning that the manager cannot understand at a glance (it must say from where, to where, how
  long the ride is and how long the gap is).
- The app depending on an outside service while running.

## 3. Constraints

- Locations have only a text address today; there are no coordinates.
- Existing scheduling rules (absences, no double booking, weekly hour limit) stay in one place,
  `backend/src/services/availability.ts`, and autofill must reuse them, not copy them.
- Existing ranking: `backend/src/lib/ranking.ts` (fewest week hours, then worked here before, then
  name).
- All data comes from the database; nothing about people or locations is hard-coded outside the
  seed.
- Databases that are already seeded must get the new coordinates without being reset (like the
  location rename in `runSeed`).

## 4. Approaches considered

Travel times (the manager picked **A**):

- **A. Estimate from coordinates.** Straight-line distance × a detour factor, at a cycling speed,
  plus a fixed buffer. Self-contained, cannot fail at runtime, close enough in flat Oulu. *Picked.*
- B. Ask a routing service (e.g. OpenRouteService cycling) on every check. Most accurate, but needs
  an API key at runtime, has rate limits and fails when the service is down.
- C. Fetch real bike times between every pair of locations once, at seed time, and store them.
  Accurate and offline afterwards, but each new location needs another fetch, and seeding needs
  internet and a key.

Autofill (the manager decided): propose first and confirm, rather than assigning straight away.
Autofill also avoids tight trips when it has a choice, rather than picking by hours alone.

## 5. Travel check

### Coordinates

- `locations` gets `latitude` and `longitude` (double precision, nullable). A location without
  coordinates is never part of a warning.
- The seed data gets the real coordinates of the 8 addresses. *(Builder: look them up once, for
  example on OpenStreetMap, and write them into `backend/src/seed/data.ts`.)*
- `runSeed`, when the database already has data, fills in coordinates for seeded locations that
  have none, matched by name, next to the existing rename step.
- `LocationDto` gains `latitude` and `longitude` (number or null).

### Estimate

```
distanceKm   = haversine(from, to)
rideMinutes  = distanceKm × DETOUR_FACTOR / BIKE_SPEED_KMH × 60
neededMinutes = ceil(rideMinutes) + BUFFER_MINUTES
```

Defaults: `BIKE_SPEED_KMH = 15`, `DETOUR_FACTOR = 1.3`, `BUFFER_MINUTES = 5` (locking the bike and
walking in). They live in `backend/src/config.ts`, overridable by environment variables of the
same names. The calculation is a pure function in `backend/src/lib/travel.ts`.

### When it warns

For each employee and day, take their shifts in start-time order. For each pair of **consecutive**
shifts at **different** locations (both with coordinates), `gap = next.start − previous.end`.
If `neededMinutes > gap`, that pair is a **tight trip**. Same location: never. Overlapping shifts
cannot happen (the scheduling rules forbid them).

A tight trip is described in one line, for example:
`Tight trip: Tietomaa Science Centre → Oulu University Hospital, ~14 min by bike, 0 min between`.

### Where the manager sees it

- **Schedule response** (`GET /api/schedule`): for the manager only, a new `travelWarnings` list:
  `{ employeeId, fromShiftId, toShiftId, neededMinutes, gapMinutes, message }`. Employees get an
  empty list.
- **Grid:** a ⚠ on the shift cards involved, with the message in the card's tooltip. In the
  employee view it is on the card in that person's row; in the location view, on the card, naming
  the person.
- **Shift panel:** the message under the assigned person it concerns.
- **"Available" list:** a person whose assignment would create a tight trip gets the message as a
  note (like "worked here before"), and is ranked after people with no tight trip.
- **Autofill:** see below.

## 6. Autofill

### What the manager sees

An **Autofill** button next to the "N unfilled" button, for the manager, in the Location view where
that button is. Clicking it opens a side panel (the same kind as the shift panel) with a proposal
for every open place it covers:

- **From today on.** Shifts before today (Helsinki time, `lib/today.ts`) are never proposed: a
  past gap was simply not cleaned, and filling it would also distort that week's hours.
- **Week view:** the 7 days on screen. **Month view:** the days of that month only, not the days of
  the previous and next month that fill out the grid's weeks; and if the view is narrowed to one
  location, that location only.
- The button is disabled when there is no open place in that scope. The backend works out the
  scope from `{ from, to, locationId? }` and today's date, so the button's state comes from a count
  of the same places (not from the "N unfilled" count, which also counts past days).

The panel:

```
Autofill · Week 50                       5 places
Wed 9.12  06:00–08:30  City Hall       [Ville Järvinen   ▾]  ✕
Wed 9.12  06:00–09:00  Valkea (1/2)    [Antti Koskinen   ▾]  ✕
Fri 11.12 17:00–21:00  Hospital (1/2)  [Sanna Heikkinen  ▾]  ✕
            ⚠ Tight trip: Tietomaa → Hospital, ~14 min by bike, 0 min between
Sat 12.12 08:00–12:00  Hospital        No one available
                                  [Cancel]  [Assign 3]
```

- One row per open **place**: a shift needing 2 more people has 2 rows.
- The dropdown lists the other people available for that place (each with their hours and any
  travel warning), plus "Leave open". ✕ also leaves it open.
- A place nobody can take says "No one available" and is skipped.
- **Cancel** closes the panel and saves nothing. **Assign N** saves all chosen rows.

### How proposals are chosen

Open places in date, start time and location order. For each, among employees for whom the
scheduling rules allow it — counting the proposals already made as if they were assigned
(their hours and their busy times) — pick by:

1. no tight trip before a tight trip (with real and proposed shifts that day),
2. fewest hours that week (real + proposed),
3. worked at this location before,
4. name.

This extends `compareCandidates` with the travel step first; the "Available" list uses the same
order.

### API

- `POST /api/autofill/preview` `{ from, to, locationId? }` → `{ places: [{ shiftId, proposed:
  SuggestionDto | null, alternatives: SuggestionDto[] }] }`. Manager only. Saves nothing. Days
  before today are left out, as above.
- `POST /api/autofill/apply` `{ assignments: [{ shiftId, employeeId }] }` → the created assignments.
  Manager only. One transaction, every rule re-checked with the whole set counted together. If any
  row breaks a rule (for example the schedule changed meanwhile, the manager's changes made
  someone double-booked or over their hours, or the shift's day has passed since the preview),
  nothing is saved and the response is 409 with the failing rows and reasons, shown on those rows
  in the panel. Travel warnings never block.

The alternatives in the dropdown are computed at preview time. Changing one row can affect others
(hours, busy times); that is caught by the re-check when applying.

## 7. Left to the builder

- Exact coordinates of the 8 locations.
- Visual details of the ⚠ and the autofill panel, within the existing look (`WarningSign.tsx`,
  `SidePanel`).
- Query shape and performance for preview (the team is 8 people; a few queries per place is fine,
  as in `getSuggestions`).
- Tests at each layer, as in the rest of the project: the pure travel function, the ranking, the
  preview and apply endpoints, and the frontend components.

## 8. Decisions

| Decision | By |
|---|---|
| Travel estimate from coordinates (approach A) | Manager |
| Mostly cycling | Manager |
| Autofill proposes first; confirm, cancel or change | Manager |
| Autofill avoids tight trips when it can | Manager |
| 15 km/h, × 1.3, + 5 min, all adjustable | My call |
| Warning only, never blocks | My call (manager's words: "so the manager would be able to check") |
| Warnings and autofill for the manager only | My call |
| Autofill button in the Location view, next to "N unfilled" | My call (where that button is) |
| Scope: open places in the week or month on screen | My call |
| Autofill never proposes days before today | My call |
| Month view: that month's own days only, and only the focused location if narrowed to one | My call |
| Apply is all-or-nothing, re-checked on the server | My call |
| "Available" list ranks tight trips last, same order as autofill | My call |
| Coordinates backfilled into existing databases by name | My call |
