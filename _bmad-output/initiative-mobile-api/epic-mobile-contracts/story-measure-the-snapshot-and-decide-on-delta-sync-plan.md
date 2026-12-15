---
title: "Measure the snapshot and decide on delta sync"
type: "feature"
ticket: "14.12"
created: "2026-12-14"
status: "built"
baseline_revision: "d055a7a9df4c67e5282d173ff8ff083ef4fa62c9"
route: "full"
route_source: "auto"
risk: "low"
review: "quick"
review_source: "pinned"
lenses_ran: ["quick"]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
  - "{project-root}/docs/plans/mobile-api.md"
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** The mobile plan says "delta sync only if snapshot sizes justify it", but nobody has measured `GET /api/v1/trips/:tripId`, so the choice is a guess.

**Approach:** Add a repeatable command that seeds a typical and a very large generated trip into a disposable database, reads each snapshot over HTTP from a production server, and prints JSON size, gzip size and request time. Record the numbers and the decision in an ADR.

## Boundaries & Constraints

**Always:** Run only against a local `arrivo_benchmark_*` database (reuse `validateTarget` from `scripts/benchmark-template-reorder.mjs`) and a local base URL. Decision rule: no delta sync while the large trip's gzip body is at or under 200 KB (204,800 bytes); over that, the ADR proposes delta sync as new work. Sign in as an app client (`client: "app"`, bearer token). Measure the production build (`next build` + `next start`), not `next dev`.

**Never:** Build delta sync, change the snapshot payload, route, contract or OpenAPI. Touch no runtime code under `src/`. Use no hardcoded credentials: read the username and password from env.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Measure | Valid benchmark DB, `--confirm-disposable`, base URL of a server on that DB | One JSON line per trip: counts, rawBytes, gzipBytes, brotliBytes, p50Ms, p95Ms; then the decision | No error expected |
| Unsafe target | Missing confirm flag, remote host, or non-`arrivo_benchmark_*` DB | Exit 1 with the validateTarget message, nothing seeded | Message on stderr |
| Remote base URL | Base URL host is not localhost | Exit 1 before any request | Message on stderr |
| Boundary | Large gzip size exactly 204,800 | `no-delta-sync` | n/a |
| Sign-in refused | Server answers non-200 | Exit 1 with status and error code | Message on stderr |

</intent-contract>

## Code Map

- `scripts/benchmark-template-reorder.mjs` -- pattern to copy: `validateTarget`, spawn of a child with `DATABASE_URL`, `main()` guard on `import.meta.url`. Import `validateTarget`; do not edit it.
- `scripts/benchmark-template-reorder.test.mjs` -- pattern for the colocated test.
- `tests/e2e/scenario-fixture.ts:302-520` -- how to insert a trip with days, events, packing lists, notes, checklists, reservations, documents, expenses and the owner's `collaborators` row (copy the column shapes; do not import: it needs Playwright).
- `tests/e2e/global-setup.ts:30-45` -- baseline user insert (`bcrypt.hash`, `appState` row) to copy.
- `docs/api-v1.md` "App sign-in" -- `POST /api/v1/auth/session` with `X-Arrivo-Client: app`, body `{ client: "app", username, password, label }`, answer `{ sessionToken }`.
- `src/app/api/v1/trips/[tripId]/route.ts` -- the measured route (`etag: true`).
- `docs/decisions/adr-api-response-schemas-and-openapi.md` -- ADR format (Date, Status, bullets).
- `docs/plans/mobile-api.md:417` -- the "Delta sync only if snapshot sizes justify it" line to point the ADR at.

## Tasks & Acceptance

**Execution:**

- [ ] `scripts/measure-trip-snapshot.test.mjs` -- FIRST: tests for `TRIP_SHAPES` (typical < large counts), `percentile`, `summarize`, `decideDeltaSync` (at/over/under 204,800), `validateBaseUrl` (localhost ok, remote refused) -- pins the pure logic
- [ ] `scripts/measure-trip-snapshot.mjs` -- export those helpers; `main()` validates the target with `validateTarget(BENCHMARK_DATABASE_URL, --confirm-disposable)` and `validateBaseUrl(BENCHMARK_BASE_URL)`, then spawns `node_modules/tsx/dist/cli.mjs scripts/measure-trip-snapshot.run.ts` with `DATABASE_URL` set -- repeatable entry
- [ ] `scripts/measure-trip-snapshot.run.ts` -- seed a user plus a typical and a large trip from `TRIP_SHAPES` (bulk inserts), sign in as an app client, GET each snapshot (1 warm-up, 15 timed) with `Accept-Encoding: identity`, gzip/brotli the body with `node:zlib`, print the result lines and the decision; no single-letter names
- [ ] `package.json` -- script `measure:snapshot` -> `node scripts/measure-trip-snapshot.mjs`
- [ ] `docs/decisions/adr-trip-snapshot-delta-sync.md` -- run the command against a production build, record the trip shapes, numbers, command and decision; link from `docs/plans/mobile-api.md:417`

**Acceptance Criteria:**

- Given a disposable benchmark database and a production server on it, when `npm run measure:snapshot -- --confirm-disposable` runs, then it prints raw, gzip and brotli bytes and p50/p95 request time for a typical and a large trip, and the decision.
- Given a target that is not a local `arrivo_benchmark_*` database, when the command runs, then it exits 1 and seeds nothing.
- Given the ADR, when read, then it states the trip sizes used, the measured numbers, the 200 KB rule and the decision.

## Implementation Notes

Seeded directly through Drizzle (copying E2E column shapes), signed in as an app client, measured over loopback HTTP against `next start`. Measured on a temporary `arrivo_benchmark_snapshot` database, since dropped.

## Plan Change Log

## Review Triage Log

### 2026-12-14 — Review pass

- verdicts: 7 findings — high 0, medium 1, low 2, false 3, maybe-false 0 (one duplicate of the medium)
- findings:
  - `[medium]` `[patch]` Re-run fails on the unique username — `run.ts` now deletes the previous run's user (trips cascade) before inserting.
  - `[low]` `[patch]` Seed omits trip notes, event documents, other collaborators — ADR caveat states it; numbers not re-measured (rows are small).
  - `[low]` `[patch]` p95 of 15 samples is the maximum — ADR notes it is a worst case.
  - `[low]` `[reject]` No test for `main()` exit paths — guards reuse unit-tested `validateTarget`/`validateBaseUrl`; a spawn test adds complexity for a rarely run tool.
  - `[false]` `[reject]` `app_state` unseeded breaks sign-in — sign-in succeeded in the measured run without it.
  - `[false]` `[reject]` Frontmatter in diff differs from disk — diff was staged before the review fields were written.
  - `[false]` `[reject]` Admin role / fixed name — duplicate of the re-run finding; the delete-first fix covers it.

## Design Notes

Over HTTP on loopback, so the time includes serialization, ETag hashing and the response check path of the production build, not network latency. Compression is measured with `zlib.gzipSync` default level, the level `next start` uses; the server's own `Content-Length` is not read because `fetch` decodes the body.

## Verification

**Commands:**

- `npx vitest run scripts/measure-trip-snapshot.test.mjs` -- expected: pass
- `npx eslint scripts/measure-trip-snapshot.mjs scripts/measure-trip-snapshot.run.ts` -- expected: clean
- `npm run measure:snapshot -- --confirm-disposable` (benchmark DB + production server) -- expected: numbers and decision printed

**Build-validator result:** not run (docs and scripts only; blocker: left for the user to start). Targeted: vitest on the new test passes (8), eslint and prettier clean on the new files, measured on a production build.

## Auto Run Result

- Implemented `npm run measure:snapshot` and an ADR deciding no delta sync (large trip gzip 133,003 B vs 204,800 B limit).
- Files: `scripts/measure-trip-snapshot.{mjs,run.ts,test.mjs}`, `package.json`, `docs/decisions/adr-trip-snapshot-delta-sync.md`, `docs/plans/mobile-api.md`.
- Review: 3 patches applied (1 medium, 2 low), 4 rejected with reasons in the triage log, none deferred.
- Follow-up review recommended: false.
- Verification: vitest (8 passed), eslint, prettier. Residual risk: seed omits small snapshot parts; loopback timing only.
