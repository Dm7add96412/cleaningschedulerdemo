# Cleaning Scheduler: Design

Date: 2026-12-01
Status: Draft, awaiting approval

Later additions: autofill and the bike travel check, in
`docs/superpowers/specs/2026-12-02-autofill-and-travel-check-design.md`.

## 1. Intent

This is a demo app for a job application. It is a shift-scheduling tool for a fictional cleaning company in Oulu, Finland.

- **Manager:** sees every cleaning slot required by contracts across 8 real Oulu locations and assigns employees to them. When an employee is on sick leave or holiday, the manager fills the gaps with help from the app's suggestions.
- **Employees:** see the whole schedule read-only (their own shifts highlighted), so they know where they and their colleagues are working.

Because a recruiter or reviewer will read the code as well as use the app, it must:

- run from a fresh clone with one command,
- load convincing fictional data,
- have clean, readable, well-organized code with sensible tests.

## 2. Goals, non-goals, anti-goals

**Goals**
- A calendar with two views, **Location** and **Employee**, switchable with a toggle.
- Each view has a **Week** and a **Month** range, also switchable with a toggle, with prev/next/today navigation.
- The app *suggests*, the manager *decides*. Nothing is ever assigned automatically.
- Unfilled contract slots are visually obvious in the Location view and can be filled in two clicks: click the empty slot, then pick a suggested employee.
- **Absences:** the manager records **sick leave** or **holiday** for an employee as a date range (1 or more days). That employee's assignments in the range are removed, and the app then suggests available employees for each freed shift.
- Employees get the same calendar, read-only. They see everyone's shifts and the unfilled ones, so they know where colleagues are and which shifts are open. Their own shifts are highlighted. Any change, such as a swap, goes through the manager outside the app.
- One domain, with the frontend at `/` and the backend at `/api`.
- Backend and database run in Docker.

**Non-goals**
- Contract management UI. Contracts are seeded, standing in for an external system.
- Shift swapping, holiday requests by employees, employee availability preferences, payroll, notifications, mobile app, i18n.
- Password reset or user management UI.

**Anti-goals** (a failure even if the app works)
- A cluttered UI. The calendar must stay simple and readable.
- Any real personal or company data. Everything except location names and addresses is fictional.
- A setup that takes more than `docker compose up` (plus an optional dev mode).

## 3. Constraints

- Frontend: React + TypeScript + Vite.
- Backend: Node + TypeScript + Express.
- Database: PostgreSQL.
- Backend runs in a Docker container. The whole app is served under one origin, with the API at `/api`.
- 1 manager and 8 employee accounts, with credentials listed below.
- 8 real destinations in the Oulu city area.
- Every employee can work at most **37.5 hours per week**.
- Contract demand must leave enough spare hours that one or two employees can be absent at once and their shifts can still be covered.

## 4. Approaches considered

**Shift storage** (chosen: A)
- **A. Materialize dated shifts from contract rules.** Each contract slot ("Mon–Fri 06:00–08:30") produces one `shift` row per date, and assignments link employees to shifts. Empty slots, conflicts, absence clearing and suggestions are all plain SQL. Chosen.
- **B. Compute shifts on the fly from rules.** Less stored data, but every query has to rebuild the calendar, and absences and suggestions become fiddly. Rejected as too complex for the value it adds.

**Calendar UI** (chosen: A)
- **A. Custom grid.** Rows are locations or employees, columns are days, and cells hold shift cards. It is simple, matches the two views exactly, has no dependency, and shows off React skills. Chosen.
- **B. Calendar library** (react-big-calendar or FullCalendar). The resource-style views are paid (FullCalendar Premium) or awkward, so most of the effort goes into fighting the library. Rejected.

## 5. Architecture

```
repo/
  frontend/          React + TS + Vite
  backend/           Express + TS
  docker-compose.yml db (postgres:16), api (backend), web (nginx + built frontend)
  README.md          how to run, demo credentials, screenshots
```

**Production-like run** (`docker compose up --build`):
- `web`: an nginx container serving the built frontend. It proxies `/api/*` to `api:3000`, and that single origin is exposed on `http://localhost:8080`.
- `api`: the Express server. On startup it runs migrations, and then runs the seed if the database is empty.
- `db`: Postgres with a named volume.

**Dev mode:** `docker compose up db api`, plus `npm run dev` in `frontend/`. The Vite dev server proxies `/api` to `localhost:3000`, so the same-origin model holds in dev too.

**Deployment readiness:** the frontend always calls relative `/api/...` URLs. No API base URL needs configuring.

### Backend stack *(my calls)*
- **Drizzle ORM** for a typed schema, SQL-like queries and migrations, with **pg** as the driver.
- **zod** for request validation.
- **Auth:** email and password with bcrypt hashes. A JWT is stored in an httpOnly, SameSite=Lax cookie. Middleware `requireAuth` and `requireRole('manager')`.
- **Layout:** `routes/` → `services/` (business rules) → `db/`. The business rules live in services so they can be unit-tested.
- **Tests:** Vitest + supertest against a test Postgres, covering the rules in section 7.

### Frontend stack *(my calls)*
- React Router, TanStack Query for server state, plain CSS modules. No UI kit, to keep it small and simple.
- **Tests:** Vitest + Testing Library for the week grid, the month grid and the assignment panel.

## 6. Data model

| Table | Columns | Notes |
|---|---|---|
| `users` | id, name, email (unique), password_hash, role (`manager`\|`employee`), color, max_weekly_hours | `color` is used for the employee's shift cards. `max_weekly_hours` is 37.5 for every employee and null for the manager |
| `locations` | id, name, address, description | the 8 Oulu sites |
| `contract_slots` | id, location_id, weekday (1=Mon…7=Sun), start_time, end_time, required_staff (1–2) | the seeded "external" contract data |
| `shifts` | id, location_id, contract_slot_id, date, start_time, end_time, required_staff | unique (contract_slot_id, date) |
| `assignments` | id, shift_id, employee_id, created_at | unique (shift_id, employee_id) |
| `absences` | id, employee_id, type (`sick`\|`holiday`), start_date, end_date, note (optional), created_at | end_date ≥ start_date |

- **Times** are local Europe/Helsinki wall-clock values (`date` and `time` columns, no timezone). No shift crosses midnight; the seed data guarantees it.
- **Shift generation:** `ensureShifts(from, to)` inserts the missing shifts for every contract slot in a date range, using `ON CONFLICT DO NOTHING`. It runs on every schedule fetch (a week or a month), so any range someone navigates to is populated. Only ranges that are viewed get rows.
- **Shift status:** a shift is *unfilled* if it has no assignments, *partially filled* if 0 < assignments < `required_staff`, and *filled* if it has `required_staff` assignments.

## 7. Business rules

1. **No double booking.** An employee cannot be assigned to two shifts on the same date with overlapping times.
2. **No assigning while absent.** An employee cannot be assigned to a shift whose date falls inside one of their absences (sick or holiday).
3. **No overfilling.** A shift cannot have more assignments than `required_staff`.
4. **Weekly hours limit.** An employee cannot be assigned if the shift would take their scheduled hours in that ISO week (Mon–Sun) above 37.5 hours.
5. **Recording an absence** (single transaction):
   - insert the `absence` (sick or holiday),
   - delete that employee's assignments whose shift date is within the range,
   - return the freed shifts.
   Sick leave and holiday behave identically; only the label and the color differ. An absence that overlaps an existing one for the same employee is allowed, and rules 2 and 5 handle it the same way.
6. **Removing an absence** does *not* restore the deleted assignments. The manager reassigns them manually, since the shifts may already be covered by someone else.
7. **Suggestions for a shift.** The app only suggests; the manager always makes the final choice by clicking Assign. The panel lists **all employees** in two groups.
   - **Available** employees come first. They are ranked by:
     1. fewest scheduled hours in that ISO week (spreads the load fairly),
     2. then those who have worked at that location before (familiarity),
     3. then name.
     Each one shows why it is ranked where it is, for example "18 / 37.5 h this week · worked here before".
   - **Unavailable** employees come below, greyed out, with every reason that applies:
     - "Sick leave 1.12–3.12"
     - "Holiday 7.12–13.12"
     - "Busy: Valkea Shopping Centre 06:00–09:00"
     - "Would exceed weekly hours (36 / 37.5 h)"
     - "Already on this shift"
   - The Assign button is disabled for unavailable employees. The backend enforces the same rules (1–4), so the UI and the API always agree.

## 8. API (all under `/api`)

| Method | Path | Role | Purpose |
|---|---|---|---|
| POST | `/auth/login` | — | email and password; sets cookie, returns user |
| POST | `/auth/logout` | any | clears cookie |
| GET | `/auth/me` | any | current user |
| GET | `/locations` | any | all locations |
| GET | `/employees` | any | employees: id, name, color, max_weekly_hours (no emails for employees) |
| GET | `/schedule?from=YYYY-MM-DD&to=YYYY-MM-DD` | any | ensures shifts, then returns all shifts in the range with their assignments, plus absences overlapping the range. Range is at most 6 weeks, which covers a month grid. Managers get full absence records (type, note). Employees get their **own** absences with the type, and **colleagues'** absences as dates only, labeled "Absent" |
| GET | `/shifts/:id/suggestions` | manager | all employees, available ones ranked, unavailable ones with reasons (rule 7) |
| POST | `/shifts/:id/assignments` | manager | body `{ employeeId }`; enforces rules 1–4, returns 409 with a readable message on a violation |
| DELETE | `/assignments/:id` | manager | unassign |
| GET | `/absences/preview?employeeId&startDate&endDate` | manager | shifts that would be freed (for the dialog's "This will remove N shifts") |
| POST | `/absences` | manager | body `{ employeeId, type, startDate, endDate, note? }`; returns the freed shifts |
| DELETE | `/absences/:id` | manager | remove an absence |
| GET | `/health` | — | for Docker healthcheck |

Errors use one format: `{ error: { code, message } }`.

## 9. UI

Everything uses one simple layout:
- a top bar: app name, user name, logout;
- a toolbar below it: `[ Location | Employee ]` `[ Week | Month ]` ◀ "Week 49 · 30 Nov – 6 Dec 2026" (or "December 2026") ▶ Today.

The selected view, range and date are kept in the URL query string, so a reload or a shared link keeps the same view.

**Login page.** An email and password form, with no list of accounts: the accounts live in the database, so the page's code names none of them. The employee logins are in the README. The manager's password is set in `.env`; for a hosted demo it is given in the job application.

**Manager, Location view, Week** (default):

```
[ Location | Employee ]  [ Week | Month ]        ◀  Week 49 · 30.11–6.12  ▶  Today
                 Mon 30.11         Tue 1.12          Wed 2.12     ...
City Hall        06–08:30 Anna     06–08:30 ░EMPTY░  06–08:30 Mikko
Valkea           06–09 Anna+Juho   06–09 ░1/2░ Sanna ...
Hospital         17–21 Laura+Ville 17–21 ░EMPTY░     ...
```

- Each cell holds shift cards. A filled card shows the employee names in their colors, an empty card is grey and hatched, and a partially filled card is amber and shows "1/2".
- A count at the top ("5 unfilled this week") also works as a filter toggle for showing only unfilled shifts.
- Clicking any shift card opens a **side panel** showing:
  - location, date and time,
  - the assigned employees, each with a remove (×) button,
  - the suggestions list (rule 7), each available employee with an **Assign** button.

**Manager, Employee view, Week.**
- Rows are employees, each with their weekly hours total ("22.5 / 37.5 h"). Cells hold that employee's shift cards, labeled with the location.
- Absences appear as a band across the cell: red "Sick", or blue "Holiday".
- The employee name opens a small menu with **Mark absent…**. This opens a dialog with:
  - a type choice, **Sick leave** or **Holiday**,
  - a start date and an end date (end date defaults to the start date),
  - an optional note,
  - a preview: "This will remove N shifts".
  On confirm, the side panel opens with a **"Shifts to cover"** list: each freed shift has its own suggestions and an Assign button.
- Clicking an absence band shows its details with a **Remove absence** button.

**Month range** (both views). A week-style grid with 8 rows and 31 day columns would be unreadably wide, so Month is a classic calendar grid instead: 7 columns, 5–6 week rows. A picker sits next to the toggle:
- **All locations / All employees** (default): each day shows a compact summary such as "8 shifts · 2 unfilled", with a red dot when anything is unfilled. In the Employee view the summary shows the number of people working and the number absent.
- **One location or one employee** selected: each day shows that location's or that person's shift cards in compact form (time and name) and any absence band. Clicking a card opens the same side panel as the week view.

Clicking a day number jumps to the Week range for that week.

**Employee login (read-only).**
- The same toolbar and the same Location/Employee and Week/Month options. The default is Employee view, Week, with the logged-in employee's row pinned at the top and highlighted.
- Unfilled shifts are visible, so employees can see open work and raise it with the manager.
- Clicking a shift shows a read-only panel: location, address, a "Map" link (a Google Maps search URL), times, and who is assigned. There are no Assign, remove or Mark absent controls.
- Employees see their own absences as "Sick" or "Holiday". Colleagues' absences, of either type, show as a neutral grey "Absent".

Responsive: the grid scrolls horizontally on narrow screens. There's no separate mobile design.

## 10. Seed data (fictional, apart from location names and addresses)

**Company:** a fictional demo company. The UI footer reads "Demo – fictional data".

**Accounts** (every employee: max 37.5 h/week)

| Role | Name | Email | Password |
|---|---|---|---|
| Manager | Tiina Lehtonen | manager@cleaning.demo | `MANAGER_PASSWORD` in `.env` |
| Employee | Anna Korhonen | anna@cleaning.demo | Employee123! |
| Employee | Mikko Virtanen | mikko@cleaning.demo | Employee123! |
| Employee | Laura Mäkinen | laura@cleaning.demo | Employee123! |
| Employee | Juho Nieminen | juho@cleaning.demo | Employee123! |
| Employee | Sanna Heikkinen | sanna@cleaning.demo | Employee123! |
| Employee | Antti Koskinen | antti@cleaning.demo | Employee123! |
| Employee | Elina Laine | elina@cleaning.demo | Employee123! |
| Employee | Ville Järvinen | ville@cleaning.demo | Employee123! |

**Locations and fictional contracts**

The times follow how each kind of site is really cleaned. Offices, shops, libraries and museums are cleaned before they open. The university and the hospital's outpatient wing are cleaned after the day ends. The theatre is cleaned late morning, after evening performances and before rehearsals.

| # | Location | Address | Contract slots | Staff | h/week |
|---|---|---|---|---|---|
| 1 | Oulu City Hall | Torikatu 10, 90100 Oulu | Mon–Fri 06:00–08:30 | 1 | 12.5 |
| 2 | Valkea Shopping Centre | Isokatu 25, 90100 Oulu | Mon–Sat 06:00–09:00 | 2 | 36 |
|   |  |  | Sun 08:00–11:00 | 1 | 3 |
| 3 | University of Oulu, Linnanmaa campus | Pentti Kaiteran katu 1, 90570 Oulu | Mon–Fri 17:00–20:00 | 2 | 30 |
| 4 | Oulu City Library | Kaarlenväylä 3, 90100 Oulu | Mon–Fri 07:30–09:30 | 1 | 10 |
|   |  |  | Sat 08:00–10:00 | 1 | 2 |
| 5 | Oulu City Theatre | Kaarlenväylä 2, 90100 Oulu | Tue–Sat 10:00–13:00 | 1 | 15 |
| 6 | Tietomaa Science Centre | Nahkatehtaankatu 6, 90130 Oulu | Mon–Fri 17:30–19:30 | 1 | 10 |
| 7 | Oulu Art Museum | Kasarmintie 7, 90100 Oulu | Tue, Thu, Sat 08:00–10:00 | 1 | 6 |
| 8 | Oulu University Hospital, outpatient wing | Kajaanintie 50, 90220 Oulu | Mon–Fri 17:00–21:00 | 2 | 40 |
|   |  |  | Sat–Sun 08:00–12:00 | 1 | 8 |
|   | **Total** |  | 43 shifts, 59 person-shifts a week |  | **172.5** |

**Capacity check** (the "spare hours" requirement):

| Situation | Available hours | Demand | Load | Spare |
|---|---|---|---|---|
| All 8 working | 300 h (8 × 37.5) | 172.5 h | 58 % | 127.5 h |
| 1 absent for a week | 262.5 h | 172.5 h | 66 % | 90 h |
| 2 absent for a week | 225 h | 172.5 h | 77 % | 52.5 h |

- On average each employee works about **21.5 h a week**, well under 37.5 h, so nobody is maxed out.
- The most people needed at the same moment is **5**:
  - weekday mornings around 08:00: City Hall, Valkea × 2, the Library, plus the Art Museum on Tue/Thu;
  - weekday evenings around 18:00: the University × 2 and the Hospital × 2, plus Tietomaa;
  - Saturday around 08:00: Valkea × 2, the Library, the Art Museum and the Hospital.
  Even with 2 of the 8 absent, 6 people remain, so every slot can still be covered without anyone exceeding 37.5 h.

**Addresses should be double-checked before the demo.**

**Seeded assignments:**
- Covers the previous week through 4 weeks ahead.
- Uses a deterministic algorithm (the same ranking as the suggestions, with a fixed seed). Each employee gets 1–2 "home" locations for continuity.
- Weekly hours land around 18–26 h per employee, so the hours column looks realistic and varied.
- About 10% of shifts in the current and next week are left unfilled, so the Location view shows gaps right away.
- One **holiday** is seeded for one employee in week 51, so the "Holiday" and "Absent" labels are visible immediately. No sick leave is seeded; marking one is the live demo.

## 11. Left to the builder

- Exact styling, colors and component breakdown.
- Migration tooling details within Drizzle.
- Whether `ensureShifts` also runs once at startup for a fixed window. Fine either way.
- README contents: run steps, credentials table, a short architecture note, screenshots.

## 12. Decisions

**Decided by the user**
- The UI is in **English**; location names keep their Finnish forms.
- The app suggests and the manager decides. Nothing is assigned automatically.
- Suggestions list all employees, with unavailable ones greyed out and their reasons shown.
- The login page lists no accounts.
- Employees see everyone's shifts, including unfilled ones, read-only. Colleagues' absences show only as "Absent".
- Every view has both a Week range and a Month range.
- The manager records both sick leave and holiday.
- The limit is 37.5 h/week per person, and it is strict.
- The contract timetable leaves enough spare hours to cover absences (section 10).

**My calls**
- Removing an absence does not restore the deleted assignments.
- Month is a classic calendar grid with an All/one-item picker.
- Sick leave and holiday share one `absences` table and behave identically, apart from the label and color.
- Employees see their own absence type; colleagues' show as "Absent".
- One holiday is seeded so the feature is visible on first login.
- Drizzle, TanStack Query, CSS modules and nginx are the tooling choices.
- Fictional contract times and staffing levels, as in the locations table.
