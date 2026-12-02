# Swap suggestions for tight trips: Design

Date: 2026-12-02
Status: Approved

**Changed after review (user's choice):** fixes are always suggested, not only when nobody is
free. Hand-overs of one of the two shifts to someone free (fewest hours first) come before
swaps; a hand-over is a swap without `take` (`take: null`, no `takeShiftId`). The heading
reads "Suggested fix:", with Hand over or Swap on each. The rule below about "no direct fix"
no longer applies.

## Intent

A tight bike trip (two back-to-back shifts too far apart to cycle between) is shown to the manager,
who can fix it by giving one of the two shifts to someone free. When nobody free can take either
shift, the manager has no help today. This adds a suggestion: a two-person swap that removes the
tight trip, which the manager can make with one click.

## Goals

- For a tight trip with no direct fix, suggest up to 3 two-person swaps, best first.
- One click makes a swap: both changes together, every rule re-checked, or nothing.

## Non-goals and anti-goals

- No chains of three or more people (the user chose the two-person swap).
- No suggestion when someone free could take one of the two shifts: the Available list covers that.
- Never a swap that breaks a scheduling rule or gives either person a tight trip.
- Nothing changes without the manager pressing Swap.

## Approaches

1. **Try each swap inside a database transaction and undo it (chosen).** The rules stay in
   `unavailabilityReasons` and the bike check, as Autofill does; one rule set, no drift.
2. A separate in-memory solver: faster, but the rules would exist twice. Rejected.

## The design

**A swap.** Person P has a tight trip between shifts A and B on one day. P keeps one and trades
the other (S) with one of colleague Q's shifts (T) in the same ISO week: P takes T, Q takes S.

It counts only if:
- S and T are not before today, P is not on T and Q is not on S;
- with both changes made, `unavailabilityReasons` is empty for P on T and for Q on S
  (busy, absence, weekly hours);
- with both changes made, neither P nor Q has any tight trip on the days of S and T.

**When suggested.** Only when the trip exists, its day is today or later, and nobody available
for A or for B is free of a tight trip there (the Available lists offer no direct fix).

**Ranking.** Same-day swaps first; then the smallest difference in length between S and T; then
T's date and start time. At most 3.

**API (manager only).**
- `GET /api/swaps?employeeId=P&shiftId=X`: X is either shift of P's tight trip. Returns
  `SwapDto[]`: `{ employeeId, employeeName, otherEmployeeId, otherEmployeeName, give, take }`,
  where `give` is S and `take` is T, each `{ shiftId, date, startTime, endTime, locationName }`.
- `POST /api/swaps` with `{ employeeId, giveShiftId, otherEmployeeId, takeShiftId }`: in one
  transaction, locks both shifts (lower id first) and both employees, checks P is on S and Q on T
  (else 409 "The schedule has changed"), removes both, re-checks the rules for both new places
  and past days; any reason → 409 `SWAP_CONFLICT` with the reasons, nothing saved. A tight trip
  never blocks. Returns 201 with the two new assignments.

**Screen.** In the shift panel, under an assigned person's tight-trip note, when suggestions exist:

```
⚠ Tight trip: Art Museum → Theatre, ~10 min by bike, 0 min between
  Nobody free can take either shift. Suggested swap:
  Ville takes Oulu City Library Thu 3.12 10:00–13:00 from Laura;
  Laura takes Oulu City Theatre Thu 3.12 10:00–13:00 from Ville   [Swap]
  Show 2 more swaps
```

After a swap, the calendar and panel refresh as after any change.

## Left to the builder

Exact wording, styling, query layout, and how candidates are pre-filtered, as long as the
results match the rules above.
