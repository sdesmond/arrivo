---
title: "Delete expired route_cache rows (epic 8 deferred D1)"
type: "bugfix"
ticket: ""
created: "2026-11-29"
status: "built"
baseline_revision: "da0794d9fff1110dbd6ffb2013d82c50afa4ad79"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
context: [_bmad-output/initiative-mobile-api/AGENTS.md]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `route_cache` keeps travelers' live origin coordinates indefinitely (deferred-work, story 8.4 entry "Prune or bound `route_cache`"). Rows past the 24 h reuse window are never served — the lookup refetches and upserts — so they are dead data holding location history.

**Approach:** The shared maintenance pass deletes `route_cache` rows whose `fetched_at` is older than the 24 h reuse window, in bounded batches like `purgeExpiredIdempotencyKeys`, backed by a new `fetched_at` index. **Decision (2026-11-29, user):** retention = the existing 24 h reuse window; one constant drives both reuse and deletion.

## Boundaries & Constraints

**Branch workflow:** Base branch: feature/api-v1. Build each story on its own branch created from the latest feature/api-v1; open its PR with feature/api-v1 as the base/target. Do not build or commit stories directly on feature/api-v1, and do not target main. After opening the PR, switch back to feature/api-v1; before creating the next story branch, pull the latest feature/api-v1. Story branch: `fix/epic-8-deferred-work` (created 2026-11-29 from `da0794d9fff1110dbd6ffb2013d82c50afa4ad79`); PR base `feature/api-v1`.

**Always:**
- Tests first for every runtime change.
- Ship a generated migration (`npm run db:generate`, review SQL, commit `drizzle/`); `npm run db:migrate:e2e` before E2E.
- The sweep never throws and logs only `[route-cache-retention] sweep failed (<ErrorName>)` — never coordinates or `error.message`.
- Register new `src/lib/**` and `.feature` files in `tests/e2e/feature-map.mjs`.
- Add a `completed:` line to the story 8.4 `route_cache` deferred-work entry.

**Never:**
- Change the 24 h reuse value, routing results, transit behavior, or any `/api/v1` contract.
- Touch D2–D7 (split out 2026-11-29 into new deferred-work entries) or D8.
- Edit `CHANGELOG.md`; auto-run the full E2E suite; commit/push without authorization.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Expired row | `fetched_at` 25 h before now | Deleted on next pass | — |
| Fresh / boundary row | `fetched_at` now, or exactly at cutoff | Kept | — |
| Large backlog | > 1000 expired rows | Batches loop until a short batch, max 20 per pass | — |
| Locked row | Row held `for update` by a writer | Skipped, later rows still deleted | — |
| DB failure | Statement error / timeout | Pass returns normally; file-cleanup drain still runs | Logs one safe line |

</frozen-after-approval>

## Code Map

- `src/lib/idempotency-retention.ts` -- template to mirror: batch 1000, max 20, `set_config('statement_timeout','2000ms', true)`, `with candidates as materialized (... for update skip locked)`, delete rechecks cutoff, catch logs error name. Do not modify.
- `src/lib/route.ts:24` -- local `CACHE_TTL_MS = 24h`, used at `:84` for cache reuse. Replace with the shared constant; no behavior change.
- `src/lib/activity-maintenance.ts:66-72` -- `after()` runs `cleanupActivity` → `purgeExpiredIdempotencyKeys` → `drainPendingFileDeletions`; comment above lists housekeeping.
- `src/db/schema.ts:186-203` -- `routeCache`, PK on (`origin_lat`,`origin_lng`,`destination_lat`,`destination_lng`,`transit_mode`), `fetched_at` not null, no index on it. Latest migration `drizzle/0015_*`.
- `tests/e2e/features/idempotency-retention.feature` + `tests/e2e/idempotency-retention-fixture.ts` + its steps -- model for the new feature (dynamic-page scenario + isolated-table outline). `ACTIVITY_MAINTENANCE_INTERVAL_HOURS=0` in E2E makes every dynamic request run the pass.
- `tests/e2e/route-cache.ts` -- seeds fresh rows for routing scenarios; unaffected (fresh rows survive).
- `tests/e2e/feature-map.mjs:364` -- `idempotency-retention` entry pattern; `src/lib/route.ts` is mapped at lines ~482, ~787, ~1001.

## Tasks & Acceptance

**Execution:**

- [x] `src/lib/route-cache-retention.test.ts` (new) -- deletes rows older than cutoff, keeps rows at/after it; loops until a short batch; stops at max batches; swallows and logs `[route-cache-retention] sweep failed (<ErrorName>)` -- mirrors `idempotency-retention.test.ts`.
- [x] `src/lib/activity-maintenance.test.ts` -- pass calls `purgeExpiredRouteCache` after `purgeExpiredIdempotencyKeys`; drain still runs when a sweep resolves after logging.
- [x] `src/db/schema.test.ts` -- `route_cache_fetched_at_idx` on `fetched_at`, same shape as the existing `idempotency_keys_created_at_idx` test.
- [x] `src/lib/route.test.ts` -- cache reuse boundary still 24 h via `ROUTE_CACHE_TTL_MS`.
- [x] `tests/e2e/features/route-cache-retention.feature` (new, `@feat:route-cache-retention`) -- "Dynamic requests delete expired route rows and keep fresh ones" (coordinates unique to this feature) + outline "Isolated PostgreSQL route cache sweep": `cutoff`, `more than one batch`, `row held by a writer`, `statement failure isolation`. Steps `tests/e2e/steps/route-cache-retention.steps.ts`, fixture `tests/e2e/route-cache-retention-fixture.ts`.
- [x] `src/lib/route-cache-retention.ts` (new) -- export `ROUTE_CACHE_TTL_MS`, `ROUTE_CACHE_SWEEP_BATCH`, `ROUTE_CACHE_SWEEP_MAX_BATCHES`, `purgeExpiredRouteCache(database = db, now = new Date())`; CTE selects PK columns `where fetched_at < cutoff`.
- [x] `src/lib/route.ts` -- import `ROUTE_CACHE_TTL_MS`, drop local constant.
- [x] `src/lib/activity-maintenance.ts` -- call `purgeExpiredRouteCache()` after `purgeExpiredIdempotencyKeys()`; update comment.
- [x] `src/db/schema.ts` + `drizzle/0016_*` -- `index("route_cache_fetched_at_idx").on(table.fetchedAt)`; generated migration reviewed.
- [x] `tests/e2e/feature-map.mjs` -- new `route-cache-retention` entry (lib module, `activity-maintenance.ts`, fixture); add `src/lib/route-cache-retention.ts` beside each `src/lib/route.ts` mapping.
- [x] `_bmad-output/initiative-mobile-api/deferred-work.md` -- `completed:` line on the story 8.4 `route_cache` entry.

**Acceptance Criteria:**

- Given a `route_cache` row fetched 25 h ago and one fetched now, when a dynamic page request runs maintenance, then the old row is gone and the fresh row remains.
- Given a fresh cached route, when the itinerary loads a day summary, then the cached distance/time is reused exactly as before (no new provider call).
- Given a sweep statement failure, when maintenance runs, then the request succeeds and the server log holds one `[route-cache-retention] sweep failed (...)` line with no coordinates.

## Implementation Notes

## Plan Change Log

- 2026-11-29 checkpoint split: user chose to split the original D1–D7 plan; D2–D6 and D7 appended to `deferred-work.md` with this plan as `source_plan`. Retention confirmed as 24 h.

## Review Triage Log

- 2026-11-29 plan-reviewer (narrowed D1 plan): 0 BLOCKING, 1 WARNING. Scope WARNING — export constant names over-specified: kept, they mirror `idempotency-retention.ts`. Architecture, component, accessibility, test coverage: pass.
- 2026-11-29 code review (thorough; blind-hunter, edge-case-hunter, verification-gap, intent-alignment). Verification-gap: no gaps.
  - low → patch: `ROUTE_CACHE_TTL_MS` comment and deferred-work `completed:` line say one value bounds storage time; deletion actually waits for the next maintenance pass (12 h throttle, web renders, 20k rows/pass). Reworded.
  - low → patch: delete join's `origin_lng`/`destination_*`/`transit_mode` conditions untested — all fixture rows differ only by `origin_lat`. Cutoff case extended with rows sharing an origin.
  - medium → defer: `scheduleActivityMaintenance` is called only from `src/app/(app)/layout.tsx` and admin activity actions, so an API-only or idle instance never sweeps. Pre-existing for activity and idempotency sweeps too; intent fixed the shared pass as the vehicle.
  - low → PR note: `CREATE INDEX` without `CONCURRENTLY` locks `route_cache` writes while building; matches `0015` and every prior index migration. Upgrade note mentions it and the 20k-rows-per-pass backlog drain.
  - false: reuse/sweep exact-boundary instant — frozen matrix row "exactly at cutoff → Kept" specifies it.
  - false: "expired deleted" poll vacuous — the next step asserts `toEqual([fresh])`, which fails if the filter or insert breaks.
  - false: activity-maintenance test "drain after logging" claim — sweep contract never rejects (unit-tested), so a resolving mock is the logged-failure path.
  - low → reject: AC3 not checked end to end (log + request) — unit test pins log text, E2E pins resolve-and-survive; mirrors idempotency-retention; adding log capture is new harness.
  - low → reject: `< 1000` ms skip-locked timing assertion may flake — same assertion in `activity-retention-fixture.ts` and `idempotency-retention-fixture.ts`.
  - low → reject: two sequential sweeps can delay file drain ~40 s worst case; fix needs a time budget (new branch) for a rare timeout cascade.
  - low → reject: pool acquire stall could hang `after()` — same exposure as existing sweeps; needs a deadline wrapper.
  - low → reject: no `docs/` page on route retention — idempotency retention has none for self-hosters either; PR note covers the update.
  - reject: plan status / validator gate open — fix edits this plan; validator re-runs after patches.

## Verification

**Commands:**

- `npx vitest run src/lib/route-cache-retention.test.ts src/lib/activity-maintenance.test.ts src/lib/route.test.ts src/db/schema.test.ts scripts/feature-map.test.mjs` -- expected: pass.
- `npm run db:generate` -- expected: one `0016_*` migration creating only `route_cache_fetched_at_idx`.
- `npm run db:migrate:e2e`, then `npm run test:e2e:affected` -- expected: `@feat:route-cache-retention` and routing features pass.
- PR description: new migration `route_cache_fetched_at_idx`; self-hosted instances now delete route rows older than 24 h; no action beyond normal migration on update.
- Build-validator result (2026-11-29): lint PASS; TypeScript PASS (first run hit TS6053 on `.next-validate/types` while the concurrent build regenerated them, clean on re-run); build PASS; coverage PASS (539 files, 8869 tests; lines 98.43%, functions 97.87%, branches 94.74%); affected E2E (scope `full`, because `src/db/**` is shared) 1368 passed, 1 failed — `template-reuse` "Then a checklist titled \"Reuse Kit\" should appear in day 1" timed out; it passed when re-run alone (2 passed). Packing code is untouched by this change, so this is treated as a load flake. Validator marker cleared, so the next run re-validates.
- Build-validator re-run after review patches (2026-11-29): lint PASS; TypeScript PASS; build PASS; coverage PASS (539 files, 8869 tests; lines 98.4%, functions 97.93%, branches 94.75%); targeted `@feat:route-cache-retention` E2E PASS (6 passed, implementer run). Affected E2E (scope `full`) BLOCKED — Claude Code killed the run for low system memory around scenario 405; the 0 ms failures after that point come from the killed servers, not from test results. Marker cleared; re-run needed.
- Affected E2E re-run by user (2026-11-30, scope `full`): FAIL — 1 failed, the same known `template-reuse` timeout ("Then a checklist titled \"Reuse Kit\" should appear in day 1", day 1 still 0 stops after the create POST). Already deferred from stories 8.5/8.6; this change touches no packing, checklist or itinerary code. Every other scenario passed, including `@feat:route-cache-retention`. Validator marker not recorded.
