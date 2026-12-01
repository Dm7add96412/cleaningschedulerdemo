# Build progress

Detailed step checkboxes are in [the plan](plans/2026-12-01-cleaning-scheduler.md).

Status: ✅ done · 🟡 partly done · ⬜ not started

| # | Task | Status | Notes |
|---|---|---|---|
| 1 | Repo, database container, backend health check | 🟡 | Steps 1–5 and 7 done, 3/3 tests pass. Step 6 (start the database) needs Docker. |
| 2 | Database schema and migrations | ⬜ | Needs Docker |
| 3 | Date helpers and suggestion ranking | ⬜ | |
| 4 | Login | ⬜ | |
| 5 | Shift generation and schedule API | ⬜ | |
| 6 | Scheduling rules, suggestions, assignments | ⬜ | |
| 7 | Sick leave and holiday | ⬜ | |
| 8 | Demo seed data | ⬜ | |
| 9 | Docker setup on one address | ⬜ | |
| 10 | Frontend basics and login page | ⬜ | |
| 11 | Toolbar and week view | ⬜ | |
| 12 | Month view | ⬜ | |
| 13 | Shift side panel | ⬜ | |
| 14 | Absence dialog and "Shifts to cover" | ⬜ | |
| 15 | README and full demo check | ⬜ | |

## Changes from the plan

- Task 1: uses zod 4 and Vitest 5, because the older versions the install picked had security advisories (`npm audit`: 0 findings now).
- Commit messages credit Claude Sonnet 5.5, the model doing the build.
