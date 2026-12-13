---
title: "Keep retries safe for 30 days"
type: "feature"
ticket: "14.6"
created: "2026-12-13"
status: "built"
baseline_revision: "e495135addba9f3c1b4b9499219aa53113e39a08"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context:
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** API replay records, deletion records and invitation intents all expire after 24 hours (`IDEMPOTENCY_RETENTION_MS`), but an offline app can replay a queued write days later (E5, E3, E11). The sweep also only runs from web layouts, so an instance used only by phones never deletes expired rows.

**Approach:** Raise the one retention constant to 30 days; every consumer follows it. `apiRoute` schedules the existing maintenance pass for authenticated requests. `meta` reports the window as `idempotencyRetentionHours`. Docs and both ADRs follow.

## Boundaries & Constraints

**Always:** Branch `story/14-6-keep-retries-safe-for-30-days` from latest `feature/api-v1`; PR base `feature/api-v1`. One source for the window: replay default and cap, sweep cutoff, `wasRecentlyDeleted`, invitation intent lookup. No migration (`created_at` already drives it). Scheduling keeps its 12-hour per-process throttle and never delays or fails a response. `docs/api-v1.md` and `docs/openapi.json` change in the same commit as the contract/schema.

**Never:** Per-route longer expiry. A stored `expires_at` column. Changing `ROUTE_CACHE_TTL_MS` (route cache stays 24 hours). Editing an applied migration.

## I/O & Edge-Case Matrix

| Scenario            | Input / State                             | Expected Output / Behavior                       | Error Handling      |
| ------------------- | ----------------------------------------- | ------------------------------------------------ | ------------------- |
| Replay at 29 days   | Stored keyed record, same key and body    | Stored response, no write                        | None                |
| Replay at 31 days   | Same, record older than 30 days           | Request runs again, record replaced              | None                |
| Create after delete | Id deleted 29 days ago                    | 409 `conflict`                                   | Client mints new id |
| App-only traffic    | Bearer request, no web page ever rendered | Maintenance pass scheduled, expired rows deleted | Failure logged only |
| Meta                | `GET /api/v1/meta`                        | `idempotencyRetentionHours: 720`                 | None                |

</frozen-after-approval>

## Code Map

- `src/lib/idempotency-retention.ts` -- `IDEMPOTENCY_RETENTION_MS = 24h`; sweep cutoff reads it. Imports `db`, so `contract/meta.ts` must not import it.
- `src/lib/idempotency-window.ts` (new) -- db-free `IDEMPOTENCY_RETENTION_HOURS = 720` and `IDEMPOTENCY_RETENTION_MS`; `idempotency-retention.ts` re-exports so existing imports stay.
- `src/lib/api/idempotency.ts:16,130-133` -- default expiry and cap; error text says "24 hours".
- `src/lib/services/deletion-records.ts:94-107` -- `wasRecentlyDeleted` cutoff; comment says 24-hour.
- `src/lib/services/sharing.ts:150-160` -- invitation intent claim lookup uses the constant.
- `src/lib/account-deletion-core.ts:107` -- comment names the 24-hour sweep.
- `src/lib/activity-maintenance.ts` -- `scheduleActivityMaintenance()` (12h throttle, `after()`), runs `purgeExpiredIdempotencyKeys`. Called today only from `(app)/layout.tsx` and `admin-activity.ts`.
- `src/lib/api/route.ts:~160` -- after `requireApiUser`, add the schedule call. Test mocks `./auth` and rate limit only; mock `@/lib/activity-maintenance` there.
- `src/data/types.ts:732` `ApiMeta`, `src/lib/api/contract/meta.ts` `API_META`, `src/lib/api/response/meta.ts` -- add `idempotencyRetentionHours`.
- `src/data/types.ts:1553` -- "defaults to 24 hours" comment.
- `docs/api-v1.md:105-120,276-300,496,508,516,530,709,1027,1053,1059,1427` -- every 24-hour mention tied to replay/deletion records; leave route-cache (1297) and failed sign-ins alone.
- `docs/decisions/adr-api-contracts.md:14,17`, `docs/decisions/adr-client-uuids-are-locked-before-the-trip-lock.md:25-28` -- name 24 hours.
- `tests/e2e/idempotency-retention-fixture.ts`, `tests/e2e/steps/idempotency-retention.steps.ts`, `tests/e2e/features/idempotency-retention.feature`, `tests/e2e/feature-map.mjs` -- E2E home; E2E server sets `ACTIVITY_MAINTENANCE_INTERVAL_HOURS=0`.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/idempotency-window.ts` + `.test.ts` -- new constants (720 h, ms derived) -- db-free source for contract and sweep
- [ ] `src/lib/idempotency-retention.ts` + `.test.ts` -- re-export from window; "keeps replay records for 30 days" -- single source
- [ ] `src/lib/api/idempotency.ts`, `idempotency.test.ts`, `idempotency-expiry-cap.test.ts` -- cap message "30 days"; default/cap tests follow constant
- [ ] `src/lib/services/deletion-records.ts`, `sharing.ts`, `account-deletion-core.ts` + tests -- comments; cutoff tests at 29/31 days
- [ ] `src/lib/api/route.ts` + `route.test.ts` -- schedule maintenance after auth for session routes; test called once per authenticated request, not for public routes, and a throwing scheduler never fails the response
- [ ] `src/data/types.ts`, `contract/meta.ts`, `response/meta.ts`, `meta.test.ts`, `meta/route.test.ts` -- `idempotencyRetentionHours`
- [ ] `docs/api-v1.md`, both ADRs, `npm run api:openapi` -- 30 days / 720 hours wording; regenerate `docs/openapi.json`
- [ ] `tests/e2e/**` + `feature-map.mjs` -- scenarios: record aged 29 days replays without writing, 31 days runs again; id deleted 29 days ago refused; bearer-only request deletes an expired row. Map `idempotency-window.ts` and `api/route.ts` to the feature (and `API_CORE`); if `api.feature` asserts the meta body, add `idempotencyRetentionHours`

**Acceptance Criteria:**

- Given a keyed write stored 29 days ago, when the same request is retried, then the stored response returns and nothing is written.
- Given a record older than 30 days, when the same request is retried, then it runs again.
- Given an id deleted 29 days ago, when a create reuses it, then 409 `conflict`.
- Given only bearer-token API traffic, when a request is authenticated, then the sweep runs and removes rows older than 30 days.
- Given `GET /api/v1/meta`, then `idempotencyRetentionHours` is 720.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| Pre-deploy envelopes keep `expiresAt = created+24h` (`idempotency.ts:148`) | low | rejected | Real but transient: only rows written before deploy, each lapses within 24h; fix (read expiry from `createdAt`) adds logic. |
| Sweep capped at 20k rows per 12h pass vs ~30x more live rows | low | rejected | Cap predates change; backlog needs >40k keyed writes/day on one instance; fix adds batching/time-budget logic. |
| Scheduling runs before CSRF/body validation (`route.ts:176`) | low | rejected | Only authenticated actors, 12h per-process throttle, swallowed errors; no harm shown. |
| ADR says packing "30-day window untouched"; `idempotency-retention.ts` comment names packing | low | rejected | No packing consumer of the constant exists in `src`; wording was already stale, packing keys go through the same retention. |
| E2E app-only sweep scenario may be throttled | false | rejected | `scripts/e2e-server.mjs:14` sets `ACTIVITY_MAINTENANCE_INTERVAL_HOURS=0`. |
| `sql-state.ts`, `route.ts`, `idempotency.ts` added to feature-map | false | rejected | `feature-map.test.mjs` required them once `idempotency.ts` was mapped (implementer report). |
| Retention boundary has no margin (replay vs sweep both 30d) | low | rejected | Replay expiry equals sweep cutoff by design; E2E covers 29/31 days; an exact-boundary retry is negligible. |
| Invitation intents lack own 29/31-day boundary test | low | rejected | Shares the one constant; `api-sharing.steps.ts` ages rows to 30/31 days. |
| Magic numbers 720/31 days in tests; generic E2E step names; E2E cleanup/leak nits; meta docs wording | low | rejected | Test-hygiene or wording only; suite passes, no collision reported. |

## Design Notes

`meta` carries hours (not ms) so a client can show or compare a window without unit guessing. Scheduling sits in `apiRoute` after auth, not the proxy: only authenticated traffic pays for it and the throttle makes repeat calls free.

## Verification

**Commands:**

- `npx vitest run src/lib/idempotency-window.test.ts src/lib/idempotency-retention.test.ts src/lib/api src/lib/services/deletion-records.test.ts src/lib/services/sharing.test.ts src/app/api/v1/meta` -- expected: pass
- `npm run api:openapi` -- expected: `docs/openapi.json` updated, `openapi.test.ts` passes
- `npm run test:e2e:affected` -- expected: pass

**Build-validator result:** lint PASS, tsc PASS, build PASS, coverage PASS (9933 tests; 97.79% lines, 95.09% branches), affected E2E PASS (1041 scenarios).
