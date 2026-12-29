# serve. — backend

Express + Postgres API for scheduling church volunteers.

## Run locally

```bash
brew install postgresql@17 && brew services start postgresql@17
createdb serve
npm install
npm run db:reset   # build the schema from migrations + seed demo data
npm run dev        # http://localhost:3001
```

## Run with Docker

No local Postgres or Node needed, only Docker:

```bash
docker compose up --build   # Postgres + migrations + demo data + API on http://localhost:3001
```

- Each `up` re-applies migrations and **re-seeds the demo data** (wipes rows). Use `SEED=false docker compose up` to keep your data.
- `docker compose down -v` stops everything and deletes the database volume.
- The image ([`Dockerfile`](Dockerfile)) is multi-stage, installs production packages only, runs as the non-root `node` user and has a `/health` health check. It is the same image that production runs.
- CI ([`.github/workflows/docker.yml`](.github/workflows/docker.yml)) builds it on every pull request, starts the stack and signs in as the seeded admin.

## Database migrations

The schema lives in [`migrations/`](migrations) (node-pg-migrate). Never edit an applied migration; add a new one.

| Command | What it does |
|---|---|
| `npm run migrate` | Apply pending migrations (safe on production; Render can run it on deploy) |
| `npm run migrate:down` | Roll back the most recent migration |
| `npm run migrate:create -- add-thing` | Create a new migration file |
| `npm run db:reset` | **Dev only:** roll back everything, re-apply, re-seed (wipes data; refuses when `NODE_ENV=production`) |
| `node migrate.js baseline` | One-time, for a database created before migrations existed: marks the baseline as applied without touching data |

Seeded logins (password is `password` for all):
- admin: `admin@serve.test`
- volunteers: `<first>.<last>@serve.test`, e.g. `sarah.mitchell@serve.test`

For a live database, never run `seed.js`: it wipes every table and creates those known logins. Load [`seeds/sample-data.sql`](seeds/sample-data.sql) instead, for example in the Neon SQL Editor. It adds the same ministries, roles, templates and schedule with no users, and refuses to run if that data already exists.

Config comes from env vars (see `.env.example`): `DATABASE_URL`, `SECRET_KEY`, `PORT`, `NODE_ENV`, `SITE_URL` (for links in emails), and in Azure `EMAIL_ENDPOINT`, `EMAIL_SENDER` and `AZURE_CLIENT_ID` (set by `infra/`).

Locally, "Forgot password" prints the email with its link to the API's console instead of sending it.

## Tests

```bash
npm test   # permission tests for every route in docs/permissions.md
```

The tests need the local Postgres running (see Run locally). The first run creates a `serve_test` database and applies the migrations; every test then rebuilds its own rows there, so your `serve` database is never touched. Test files run one at a time because they share that database.

- `__tests__/permissions.test.js` runs against `serve_test`: each route is called signed out, as a volunteer and as an admin, with expired, forged and old-format tokens, and as a demoted admin whose token still says admin. Refused calls are also checked to write nothing.
- `__tests__/passwordReset.test.js` covers "Forgot password" against `serve_test` with only the sending mocked, and `__tests__/mailer.test.js` covers the sending with Azure's client mocked.
- `__tests__/scheduledUsers.permissions.test.js` mocks the database and covers the `/scheduled-users` routes in more detail.

## Permissions

Who may call each endpoint, and which endpoints are not yet enforced: [docs/permissions.md](docs/permissions.md).
