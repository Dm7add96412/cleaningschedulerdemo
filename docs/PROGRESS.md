# Build progress

Detailed step checkboxes are in [the plan](plans/2026-12-01-cleaning-scheduler.md).

Status: ✅ done · 🟡 partly done · ⬜ not started

| # | Task | Status | Notes |
|---|---|---|---|
| 1 | Repo, database container, backend health check | ✅ | All steps done, 3/3 tests pass. The database runs in Docker with `scheduler` and `scheduler_test`. |
| 2 | Database schema and migrations | ✅ | 12/12 tests pass, type check clean, `npm audit` 0 findings. |
| 3 | Date helpers and suggestion ranking | ✅ | 26/26 tests pass, type check clean, `npm audit` 0 findings. |
| 4 | Login | ✅ | 44/44 tests pass, type check clean, `npm audit` 0 findings. |
| 5 | Shift generation and schedule API | ✅ | 63/63 tests pass, type check clean. |
| 6 | Scheduling rules, suggestions, assignments | ✅ | 97/97 tests pass, type check clean. |
| 7 | Sick leave and holiday | ✅ | 123/123 tests pass, type check clean. |
| 8 | Demo seed data | ✅ | Tests pass. Full weeks give each employee 19–24 h. |
| 9 | Docker setup on one address | ✅ | All three services healthy; API works through http://localhost:8080. |
| 10 | Frontend basics and login page | ✅ | 14 frontend tests pass, build succeeds. |
| 11 | Toolbar and week view | ✅ | 30 frontend tests pass. Adds an Open shifts row to the Employee view. |
| 12 | Month view | ✅ | 40 frontend tests pass. |
| 13 | Shift side panel | ✅ | 49 frontend tests pass. |
| 14 | Absence dialog and "Shifts to cover" | ✅ | 71 frontend tests pass. |
| 15 | README and full demo check | ✅ | README with screenshots. All demo steps pass in a headless browser. |

## Changes from the plan

- Task 1: uses zod 4 and Vitest 5, because the older versions the install picked had security advisories (`npm audit`: 0 findings now).
- Task 1: the database port is open on `127.0.0.1` only, so other devices on the network can't reach it. The default database URLs use `127.0.0.1` to match.
- Task 2: `package.json` overrides an old `esbuild` inside `drizzle-kit` that had security advisories.
- Task 2: added schema tests beyond the two in the plan, and `resetDb()` refuses to erase a database whose name doesn't end in `_test`.
- Task 6: assigning also locks the employee, not just the shift. Without this, simultaneous requests could give one person overlapping shifts.
- Task 7: recording an absence also locks the employee, so a simultaneous assignment can't end up inside it. Absence notes are trimmed and limited to 500 characters.
- Task 8: the demo schedule prefers each employee's home locations, as the spec asks. Full weeks give each person 19–24 hours.
- Task 9: the API and web ports are also open on `127.0.0.1` only. All three services have healthchecks.
- Task 10: React Router 7 instead of 6, because version 6 had security advisories. Vite 8 instead of 5, to match Vitest 5.
- Task 15: fixed the toolbar so it fits narrow screens.
- Final review: in Month view with All selected, the unfilled button now filters the days. Before, it did nothing. The frontend now has 73 tests.
- After the plan: the database password and the login signing key are read from a required `.env` file, with no built-in fallback. Starting the app now takes one extra step, so it differs from the spec's one-command setup. Both old values were also removed from the Git history.
- After the plan: failed logins are limited to 5 per email and address, and 20 per address, in 15 minutes (`express-rate-limit`).
- After the plan: the manager's password is a required `.env` setting (`MANAGER_PASSWORD`). The old one was replaced and removed from the Git history. The employee passwords stay public, because the login page offers them.
- After the plan: added a left sidebar, which differs from the spec's layout. The Location and Employee views are at the top under **Views**, and the user name and **Log out** are at the bottom. The app name stays in the top bar. On phones the sidebar sits above the calendar.
- After the plan: the unfilled button is red with a warning sign, and unfilled shifts have a red dashed border and light red stripes instead of the spec's grey. Half-filled shifts stay amber.
- After the plan: there is no list of open shifts of its own (the extra row from Task 11, later a separate view, was removed on request). Everyone, employees included, sees open shifts in the Location view.
- After the plan: the **Location** sidebar button shows a red warning sign when the week or month being viewed has empty or half-filled shifts.
- After the plan: clicking an employee's name opens **Mark absent** directly, without the spec's menu in between. The unfilled button is in the Location view only.
- After the plan: in the Employee view the manager has an **N absent** button, in the same place as the unfilled button. It counts people with sick leave or a holiday in the week or month shown, and filters to them: their rows by week, or who is absent each day by month.
- After the plan: the right side panel (shift details and shifts to cover) closes on a click anywhere else. Clicking another shift switches to it, and using a scrollbar leaves the panel open.
- After the plan: in the week's Employee view every person has a Morning row (shifts starting before 12:00) and an Evening row, so empty halves of the day stand out. A Sick/Holiday/Absent day is one box over both rows (if the person still has a shift that day, each row shows its own box). A row is one box tall; when someone has two shifts in the same half of a day, both boxes are squeezed into it (time and start of the location, full details in the tooltip).
- After the plan: in the Employee view (and a month filtered to one employee) cards leave out that person's name and introduce anyone else with **With**. Cards keep the same natural size as in the Location view, names stack one under another ("With" shares the line of the first), and every row of the week and month grids is as tall as the tallest one. All shift cards in a view are one fixed height (a taller one in the Employee view, which also names the location, clamped to 3 lines with a tooltip).
- After the plan: **Clear all shifts** (red, by the arrows) takes people off exactly the shifts on screen, after a confirm dialog, and keeps shifts that have started. The server gets the shift ids.
- After the plan: week rows can be dragged into order in both views; the order is kept per account on the server (`row_orders`). **Hours** sorts by hours, **Reset** brings back the default.
- After the plan: a location filter in the Location view. The employee and location filters narrow each other; the one chosen first leads and is never changed by the other. **Clear all filters** turns every filter off.
- After the plan: deployed to Fly.io (`thecleaningscheduler`, one machine in Frankfurt) with a Neon database (Postgres 18).
- Commit messages credit the Claude model doing the work.
