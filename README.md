# Cleaning Scheduler

A shift-scheduling demo for a fictional cleaning company in Oulu, Finland. Contracts decide when each
of 8 sites must be cleaned. The manager assigns employees to those shifts and, when someone is sick or
on holiday, fills the gaps with help from ranked suggestions. The app suggests and the manager decides:
nothing is assigned automatically. Employees see the whole schedule, read-only.

![The manager's week view by location](docs/screenshots/manager-week.png)

**Live demo:** <https://thecleaningscheduler.fly.dev>, with the employee logins below. It sleeps
when unused, so the first visit takes a few seconds.

> Demo – all people, contracts and schedules are fictional; location names and addresses are real
> public places in Oulu.

## Run it

You need Git and [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker
Engine with Compose). Nothing else: Node.js and PostgreSQL run inside the containers.

**1. Get the code.**

```sh
git clone <this repository's URL> cleaning-scheduler
cd cleaning-scheduler
```

**2. Create the `.env` file.** It holds the database password, the key that signs logins and the
manager's password, and the app does not start without it. Copy the example and fill in all three values:

```sh
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
```

Use a different long random value for each. This prints one; run it once for each (for the manager
password you can also make up your own):

```sh
docker run --rm node:22-alpine node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Git ignores `.env`. Never commit it.

**3. Start the app.**

```sh
docker compose up --build
```

Then open <http://localhost:8080>. The first start creates the database and fills it with demo data
dated around today.

The app runs from images built at that moment. **After pulling or changing the code, run
`docker compose up -d --build` again**, or you keep seeing the old version. Your data is kept: on
start the API applies any new database changes (migrations) by itself.

To stop the app, run `docker compose down`. To start again with fresh data, run
`docker compose down -v` first. **This deletes the database.**

The database keeps the password it was first created with. If you change `POSTGRES_PASSWORD` later,
change it in the database too, or delete the database with `docker compose down -v`.

The ports are open on your own computer only (`127.0.0.1`), because the employee passwords below are
public. The setup is meant for local use: before running it anywhere else, remove those accounts or change
their passwords, and serve the app over HTTPS with `NODE_ENV=production`.

## Demo accounts

| Role | Name | Email | Password |
|---|---|---|---|
| Manager | Tiina Lehtonen | manager@cleaning.demo | your `MANAGER_PASSWORD` in `.env` |
| Employee | Anna Korhonen | anna@cleaning.demo | Employee123! |
| Employee | Mikko Virtanen | mikko@cleaning.demo | Employee123! |
| Employee | Laura Mäkinen | laura@cleaning.demo | Employee123! |
| Employee | Juho Nieminen | juho@cleaning.demo | Employee123! |
| Employee | Sanna Heikkinen | sanna@cleaning.demo | Employee123! |
| Employee | Antti Koskinen | antti@cleaning.demo | Employee123! |
| Employee | Elina Laine | elina@cleaning.demo | Employee123! |
| Employee | Ville Järvinen | ville@cleaning.demo | Employee123! |

The login page lists the employee accounts; click one to fill in the form.

The manager's password is set when the demo data is first created. Changing `MANAGER_PASSWORD`
afterwards has no effect until the database is recreated with `docker compose down -v`, which deletes
all its data.

## Try this

1. Log in as the manager. Unfilled shifts have red stripes and half-filled ones are amber. The
   **unfilled** button shows only those; it disappears when every shift is filled.
2. Click one. The side panel ranks who can take it and says why the others cannot.
3. Click **Autofill**, next to the unfilled button. It proposes a person for every open place from
   today on, fewest hours first. Change or drop any proposal, then **Assign** them all at once, or
   **Cancel** to save nothing.
4. Narrow the calendar with the **employee** and **location** filters in the toolbar. The one you
   choose first leads: pick two locations, and the employee list offers only the people working
   there, while ticking people on and off leaves your locations alone. Pick people first, and it is
   the other way round. **Clear all filters** turns every filter off. Autofill and the red **Clear
   all shifts** (by the arrows) act only on what the filters show; Clear all shifts asks first, and
   keeps shifts that have already started.
5. Drag a row by its name to reorder the week's rows, in either view. The order is saved for your
   account, so it follows you to another browser. In the Employee view, **Hours** in the top left
   corner sorts people by their hours this week; **Reset** brings back the default order.
6. An amber ⚠ on a shift means a **tight trip**: someone has two shifts in a row at places too far
   apart to cycle between in the gap. Hover it, or open the shift, to see the estimate. It never
   blocks anything; it is for you to decide. The shift panel suggests one-click
   fixes under the warning: hand one of the shifts to someone free, or swap shifts with a colleague. The estimate is the straight-line distance × 1.3 at
   15 km/h, plus 5 minutes; set `BIKE_SPEED_KMH`, `DETOUR_FACTOR` and `BUFFER_MINUTES` in `.env` to
   change it.
7. In the sidebar, switch to the **Employee** view (its **absent** button shows only the people who are
   away) and click a name to mark that person absent. After
   you confirm, the freed shifts are listed so you can cover them one by one. Click a sick leave or holiday to
   move its dates or remove it; days it gains free that person's shifts in the same way. A warning sign on
   **Location** shows that the week or month you are viewing has shifts that still need people.
8. Under **Plan**, open the **Shift planner**. It lists the coming weeks and months that nobody is
   planned on yet. Pick one and press **Plan automatically**: whoever worked fewer hours in the
   previous week or month gets more this time, and tight bike trips are avoided. The proposal is a
   dashed draft beside each person's hours (last period → this plan); click a shift to change who
   works it, then **Approve shifts** to save it all at once or **Discard** it. A warning sign on **Shift planner**
   means next week has nobody planned yet.
9. Click your name at the bottom left and choose **Log out**, then log in as an employee. Their own row comes first, and colleagues' absences show only
   as "Absent".

![Suggestions for an unfilled shift](docs/screenshots/suggestions.png)

![A draft plan for a week in the shift planner](docs/screenshots/planner.png)

![Autofill proposals, before anything is saved](docs/screenshots/autofill.png)

![A tight bike trip with a one-click fix](docs/screenshots/tight-trip.png)

![What an employee sees](docs/screenshots/employee-week.png)

## Login limit

After 5 failed logins for one email from one address, or 20 failed logins from one address in total,
further attempts are refused until the 15-minute period ends, even with the right password. Successful
logins don't count. Restarting the API clears the counts: `docker compose restart api`.

nginx passes each visitor's address to the API, which trusts it because of `TRUST_PROXY=1` in
`docker-compose.yml`. Keep these in mind before running the app anywhere else:

- Don't expose the API's port 3000. Anyone who reaches it directly can fake an address.
- If you put another proxy in front of nginx, such as for HTTPS, all visitors will seem to share its
  address until nginx is set up to read theirs.
- With Docker Desktop, visitors may all appear under one internal address.
- Someone guessing from many addresses gets 5 tries per account from each.

## Scheduling rules

The server enforces rules 1–4, so the interface and the API always agree.

1. **No double booking.** Shifts on the same day cannot overlap. One may start exactly when another ends.
2. **No work while absent**, whether on sick leave or holiday.
3. **No overfilling.** A shift takes at most the number of people its contract requires.
4. **At most 37.5 hours** in an ISO week (Monday to Sunday).
5. **Recording an absence** removes the employee from every shift in it.
6. **Removing an absence** does not give those shifts back, as someone else may be covering them.
7. **Suggestions** rank available employees by fewest hours that week, then earlier work at the site,
   then name. Unavailable employees are listed with every reason.

Rules 1–4 also hold when requests arrive at the same moment: assigning locks the shift and the
employee in the database, and tests race the requests against each other.

## How it is built

```
browser ──► web (nginx, :8080) ──┬─► the built React app
                                 └─► /api/* ──► api (Express, :3000) ──► db (PostgreSQL 16)
```

One origin serves both the app and the API, so the login cookie needs no cross-site setup.

| Folder | Contents |
|---|---|
| `frontend/` | React, TypeScript, Vite, React Router, TanStack Query, CSS modules |
| `backend/` | Express, TypeScript, Drizzle ORM, zod; `routes/` → `services/` → `db/` |
| `shared/` | The API's types, used by both |
| `docker/` | nginx configuration and database setup |
| `docs/` | The [design spec](docs/specs/2026-12-01-cleaning-scheduler-design.md) and [implementation plan](docs/plans/2026-12-01-cleaning-scheduler.md); later features (Autofill, swaps, the shift planner) in [`docs/superpowers/`](docs/superpowers/) |

Contract times are turned into dated shifts the first time a date range is viewed. Passwords are
stored as bcrypt hashes, and the session is a signed token in an `HttpOnly` cookie. Dates and times
are Finnish wall-clock values without timezones.

## Deploying to Fly.io with a Neon database

The app runs on [Fly.io](https://fly.io) as one machine, and the API serves the built frontend
too (`Dockerfile.fly`, `fly.toml`). The database is a free [Neon](https://neon.tech) Postgres. On
its first start the app creates the tables and loads the demo data.

1. **Neon:** create a project in the region **AWS Europe Central 1 (Frankfurt)**, close to the
   app's Fly region. Any Postgres version from 16 on works. Leave the database empty. Under
   **Connect**, turn **connection pooling off** and copy the connection string, the one that
   starts with `postgresql://`. Keep `?sslmode=require` at its end, but remove
   `&channel_binding=require` if it is there.
2. **Fly:** install [flyctl](https://fly.io/docs/flyctl/install/) and log in with `fly auth login`.
3. Create the app with a name of your own, `fly apps create <app name>`, and set `app` in
   `fly.toml` to it. The name there now, `thecleaningscheduler`, is the live demo's.
4. Set the secrets in your own terminal, so that they never end up anywhere else:

   ```sh
   fly secrets set --stage \
     DATABASE_URL='postgresql://…?sslmode=require' \
     JWT_SECRET="$(openssl rand -hex 32)" \
     MANAGER_PASSWORD='a long password of your own'
   ```

   In Windows PowerShell, make the key first and then set all three on one line:

   ```powershell
   $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); $jwt = ($b | ForEach-Object { $_.ToString('x2') }) -join ''
   fly secrets set --stage DATABASE_URL='postgresql://…?sslmode=require' JWT_SECRET=$jwt MANAGER_PASSWORD='a long password of your own'
   ```

5. Deploy: `fly deploy --ha=false`. The flag keeps it to one machine: by default Fly starts two,
   and both would try to set up the empty database at once. The app is then at
   `https://<app name>.fly.dev`, and `fly logs` shows `Seeded the demo data`. Run `fly deploy`
   again after each change; new migrations run on start.

The demo employee passwords are listed above, so anyone who finds the address can log in as an
employee. The manager password is yours alone. The machine sleeps when nobody uses it, and so does
Neon's free database, so the first visit after a while takes a few seconds.

## Development

You need Node.js 22.12 or newer, and the `.env` file from above. The backend and its tests read it.

```sh
docker compose up -d --build db api   # database and API, with demo data
cd frontend
npm install
npm run dev                           # http://localhost:5173, passes /api to the API
```

The `api` container does not reload on changes. To work on the backend, start only the database and
run the API yourself:

```sh
docker compose up -d db
cd backend
npm install
npm run dev
```

## Tests

The backend tests use a separate `scheduler_test` database in the same container.

```sh
docker compose up -d db
cd backend && npm install && npm test && npm run typecheck
cd ../frontend && npm install && npm test && npm run build
```
