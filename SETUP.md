# Local Development Setup

> For Docker / self-hosting setup, see the **Self-hosting** section in [README.md](./README.md).
>
> For how schema changes and migrations work, see [docs/drizzle-workflow.md](./docs/drizzle-workflow.md).

## Prerequisites

- Node.js 20+
- npm
- One of:
  - Docker with `docker compose`
  - PostgreSQL 15+ with `psql`

---

## 1. Bootstrap the repo

```bash
npm run setup:dev
```

The script:

- installs npm dependencies
- installs the Playwright Chromium browser used by E2E
- creates or updates `.env`
- configures `.claude/skills`, `.claude/agents`, and `.claude/memory` to point at `.agents/*`
- prepares the main and E2E databases
- runs `npm run db:migrate`
- runs `npm run db:seed`
- runs `npm run db:migrate:e2e`

By default the script auto-detects the database backend:

- prefers Docker when `docker compose` is available
- otherwise uses local PostgreSQL when `psql` is available

You can force the mode explicitly:

```bash
npm run setup:dev -- --db=docker
npm run setup:dev -- --db=local
```

Native wrappers:

```bash
./setup-dev.sh docker
./setup-dev.sh local
```

```powershell
.\setup-dev.ps1 -Db docker
.\setup-dev.ps1 -Db local
```

---

## 2. Start the dev server

```bash
npm run dev
```

Visit [http://localhost:3000](http://localhost:3000) and sign in with the demo credentials.

Creates five accounts with six trips between them — an active trip, a past trip, a dateless "someday" trip,
an upcoming trip owned by a second account and shared back to the first, another second-account past trip,
and a second dateless trip — plus a cross-account share and a pending + a declined invitation, so the app has
realistic data to explore out of the box. Full breakdown, including exactly what each trip contains and why:
**[docs/dev-seed-data.md](./docs/dev-seed-data.md)**.

**Demo credentials** (all five accounts use the same password):

```
Username: demo
Password: demo1234
```

Four more accounts exist: `alex`, `sam`, `jordan` for exercising sharing and a second profile, and `admin` (app administrator) —
see the doc above.

`db:seed` wipes and reseeds just these five seed accounts on every run — safe to run repeatedly, and it never
touches any other account in the database.

---

## 3. Environment variables

`npm run setup:dev` creates `.env` from `.env.example`, preserves existing non-empty values, generates `NEXTAUTH_SECRET` and `DATA_ENCRYPTION_KEY` when needed, and sets database URLs for the selected backend.

| Variable                 | Description                                                          | Example default                                      |
| ------------------------ | -------------------------------------------------------------------- | ---------------------------------------------------- |
| `DATABASE_URL`           | PostgreSQL connection string                                         | `postgres://arrivo:arrivo@localhost:5432/arrivo`     |
| `E2E_DATABASE_URL`       | Dedicated PostgreSQL connection string for E2E                       | `postgres://arrivo:arrivo@localhost:5432/arrivo_e2e` |
| `NEXTAUTH_URL`           | URL users open, using the public reverse-proxy address if applicable | `http://localhost:3000`                              |
| `NEXTAUTH_SECRET`        | Random secret ≥ 32 bytes for signing two-factor sign-in tickets      | generated automatically                              |
| `DATA_ENCRYPTION_KEY`    | Encrypts passport numbers and 2FA secrets                            | generated automatically; never change it once set    |
| `E2E_USERNAME`           | E2E login username                                                   | `e2e`                                                |
| `E2E_PASSWORD`           | E2E login password                                                   | `e2e1234`                                            |
| `HIDE_OVERLAY`           | Hides the Next.js dev overlay indicator                              | `true`                                               |
| `STORAGE_PROVIDER`       | Active file-storage adapter                                          | `local`                                              |
| `STORAGE_LOCAL_ROOT_DIR` | Local adapter root directory                                         | `./.dev-storage`                                     |
| `UPDATE_CHECK`           | `false` stops the new-release check against GitHub                   | `true`                                               |

If set, `AUTH_SECRET` takes priority over `NEXTAUTH_SECRET` when signing two-factor sign-in tickets
and fingerprinting account-deletion previews.

Set `NEXTAUTH_URL` (fallback `AUTH_URL`) to the address users open in their browser, including `http://` or `https://` and any
nonstandard port. If Arrivo is behind a reverse proxy, tunnel, or similar gateway, use its public address
(for example, `https://arrivo.example.com`), not the app's internal host or container address. This address is
used for account setup and password reset links as well as sign-in redirects. Restart the dev server after
changing `.env`; for Docker, recreate the app container or redeploy the stack. Generate fresh account links
afterward, since previously copied links keep their old address.

A `.env` created before `DATA_ENCRYPTION_KEY` existed has no key, and the dev server prints a warning at startup;
saving a passport number or setting up two-factor won't work until it's set. Add one (and keep it) with:

```bash
node -e "console.log('DATA_ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('base64'))" >> .env
```

Local uploads are written under `STORAGE_LOCAL_ROOT_DIR` and served through `/api/storage/...`. See the **[Storage](./README.md#storage)** section in README.md for how the adapter, providers, and Docker storage mount work.

The table shows the local PostgreSQL defaults (port `5432`). With `--db=docker`, `setup:dev` writes port `5433` instead.

### Which database am I using?

The port in `DATABASE_URL` tells you:

| Port   | Database                                                           |
| ------ | ------------------------------------------------------------------ |
| `5433` | Docker container `arrivo-dev-db-1` (from `docker-compose.dev.yml`) |
| `5432` | PostgreSQL installed on your machine                               |

Check it without printing the password:

```powershell
(Select-String .env -Pattern '^DATABASE_URL=').Line -replace ':[^:@/]*@',':***@'
```

The Docker container publishes `5433` on purpose. A host PostgreSQL normally owns `5432`, and both can listen on it at once on Windows, so `localhost:5432` may silently reach the host database instead of the container.

- **The container must be running.** Check with `docker ps`. If it's stopped (after a reboot, for example), start it with `docker compose -f docker-compose.dev.yml up -d db`. The app does not fall back to the host database.
- **The E2E database is created for you.** `--db=docker` creates `arrivo_e2e` in the container if it's missing, because the compose file only provisions `arrivo`.
- **Switching databases means signing in again.** Each database has its own user IDs, so a session from one database shows "trip not found" against the other. Sign out and back in, or clear the `localhost:3000` cookies.
- **Re-running `setup:dev` rewrites the URLs** to match the mode you pass (`--db=docker` or `--db=local`). With `--db=auto`, Docker is used when the daemon is reachable.

---

## 4. Manual fallback

If you prefer to run the steps yourself instead of using the bootstrap script:

```bash
npm install
cp .env.example .env
```

If using local PostgreSQL and the default connection string:

```bash
psql -d postgres -c "CREATE ROLE arrivo LOGIN PASSWORD 'arrivo';"
psql -d postgres -c "CREATE DATABASE arrivo OWNER arrivo;"
psql -d postgres -c "CREATE DATABASE arrivo_e2e OWNER arrivo;"
```

If using Docker (PostgreSQL 17 on `localhost:5433`, data in a named volume; `npm run setup:dev -- --db=docker` writes the matching `DATABASE_URL`/`E2E_DATABASE_URL` to `.env`, otherwise set them to port `5433` yourself):

```bash
docker compose -f docker-compose.dev.yml up -d db
docker compose -f docker-compose.dev.yml exec -T db psql -U arrivo -d postgres -c "CREATE DATABASE arrivo_e2e OWNER arrivo;"
```

`docker-compose.dev.yml` is the dev database only. `docker-compose.yml` is the self-hosting stack and doesn't expose the database to the host.

Then finish with:

```bash
npm run db:migrate
npm run db:seed
npm run db:migrate:e2e
```

Schema changes are tracked as committed SQL migrations in `drizzle/`; see [docs/drizzle-workflow.md](./docs/drizzle-workflow.md).

---

## Database scripts

| Script                | What it does                                                                                  |
| --------------------- | --------------------------------------------------------------------------------------------- |
| `npm run db:migrate`  | Apply the committed `drizzle/` migrations to the DB                                           |
| `npm run db:generate` | Generate a migration from `src/db/schema.ts` changes (commit the result)                      |
| `npm run db:push`     | Sync schema straight from `src/db/schema.ts`, no migration. Throwaway local DBs only          |
| `npm run db:seed`     | Wipe + reseed the five dev seed accounts and their trips ([details](./docs/dev-seed-data.md)) |
| `npm run db:studio`   | Open Drizzle Studio GUI at port 4983                                                          |

---

## Schema overview

Defined in `src/db/schema.ts`.

**Sign-in tables** include `users`, `trusted_devices`, and `user_sessions`. Web and app sign-in use the
[auth endpoints](./docs/api-v1.md#sign-in), which store sessions in PostgreSQL.

**App tables**: `trips`, `days`, `events`, `documents`, `collaborators`, `packing_items`

All child tables cascade-delete from `trips`.

---

## Resetting to a clean state

Stop the dev server first. These commands **delete all data in `arrivo`**, then
recreate it and restore the demo data. The E2E database is unchanged.

Choose the commands for your database backend (see **Which database am I using?** above).

### Docker PostgreSQL (port 5433)

Run from the repository root:

```bash
docker compose -f docker-compose.dev.yml up -d db
docker compose -f docker-compose.dev.yml exec -T db psql -U arrivo -d postgres -c "DROP DATABASE arrivo WITH (FORCE);"
docker compose -f docker-compose.dev.yml exec -T db psql -U arrivo -d postgres -c "CREATE DATABASE arrivo OWNER arrivo;"
npm run db:migrate
npm run db:seed
```

These commands connect inside the container as `arrivo`, so no host PostgreSQL
password is needed. `WITH (FORCE)` disconnects any remaining connections to `arrivo`.

### Local PostgreSQL (port 5432)

Use your PostgreSQL administrator role (replace `postgres` if yours differs) and
enter its database password when prompted:

```bash
psql -h localhost -p 5432 -U postgres -d postgres -c "DROP DATABASE arrivo WITH (FORCE);"
psql -h localhost -p 5432 -U postgres -d postgres -c "CREATE DATABASE arrivo OWNER arrivo;"
npm run db:migrate
npm run db:seed
```

Without `-U`, `psql` defaults to your operating-system username. A password prompt
for that username does not mean you need to reset its password: specify the
intended PostgreSQL role instead. Bare `psql` commands also do not read the app's
`.env`; use the Docker commands above when the app connects on port `5433`.
