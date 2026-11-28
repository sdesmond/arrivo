---
title: "Schedule conflicts through the API"
type: "feature"
ticket: "3"
created: "2026-11-28"
status: "built"
baseline_revision: "26fe18e96cbe76e851db2294ca10f538b7bf2da4"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Schedule conflicts use the legacy routing endpoint, so mobile clients have no versioned query, and a foreign event returns 500.

**Approach:** Add `POST /api/v1/trips/:tripId/routing/conflicts` with the same rules as the day summary and move the browser hook to the shared API client.

## Boundaries & Constraints

**Always:** Story branch `story/8-3-schedule-conflicts`, created from the latest `feature/api-v1`; PR base `feature/api-v1`. Keep the posted `events[]`, `transitMode`, `walkThresholdMeters` body, `MAX_ROUTE_EVENTS`, the shared `mapboxRouting` budget, route cache, in-flight dedupe and unavailable-not-error provider behavior. The query is read-only and rejects `Idempotency-Key`. Viewer role is enough.

**Never:** Delete or change the legacy handlers or `route-client.ts` (story 4). Change conflict detection in `src/lib/route.ts`, the 600 s buffer, or badge UI. Add migrations.

## I/O & Edge-Case Matrix

| Input | Result |
| --- | --- |
| Authorized viewer, valid body | 200 `ScheduleConflict[]`, `Cache-Control: no-store` |
| Empty events, or fewer than two timed located events | 200 `[]` |
| Provider unavailable for a hop | 200, no conflict for that hop; no badge when all hops fail |
| Foreign or missing event UUID, or inaccessible trip | 404 `not_found` envelope, no routing |
| Malformed JSON, invalid body field or event UUID, over 100 events, idempotency header | 400 `bad_request` |
| Malformed path `tripId` | 422 `validation_failed` |
| Routing budget exhausted | 429 `rate_limited` with `Retry-After` |
| Browser request fails | Hook returns no conflicts |

</frozen-after-approval>

## Code Map

- `src/lib/api/contract/routing.ts` -- has `dayRouteSummary`, `routingEvent`, inline params and strict body; share params and body between both endpoints.
- `src/app/api/v1/trips/[tripId]/routing/day-summary/route.ts` and `route.test.ts` -- pattern to mirror: body `.catch` to 400, `requireTripRole`, rate limit, `assertEventsBelongToTrip`, `RouteEventMembershipError` to `TripNotFoundError`. Leave unchanged.
- `src/lib/route.ts#getDayScheduleConflicts` -- signature `(events, tripId, transitMode, walkThresholdMeters)`; reuse as is.
- `src/app/api/trips/[tripId]/routing/conflicts/route.ts` -- legacy handler; stays.
- `src/components/arrivo/use-schedule-conflicts.ts` -- calls `route-client`; keep guards, key and stale-result protection.
- `src/components/arrivo/use-day-route-summary.ts` -- `api()` call example.
- `tests/e2e/steps/api-routing.steps.ts` -- existing day-summary membership scenario to reuse for fixtures.
- `tests/e2e/day-route-summary.ts` -- request matcher pattern.
- `tests/e2e/feature-map.mjs` -- `schedule-conflict` entry lacks the v1 routing glob, contract and `api-routing` step stem; `map-tab` and `day-route-strip` already cover v1 routing.
- `docs/api-v1.md` -- JSON-body exception (line 19), `mapboxRouting` row (line 73), `## Routing` section.

## Tasks & Acceptance

**Execution (tests first):**

- [x] `src/lib/api/contract/routing.test.ts` -- cover the conflicts method and path, and that it applies the same params and body rules (defaults, strict fields, limit).
- [x] `src/app/api/v1/trips/[tripId]/routing/conflicts/route.test.ts` -- new; every server row of the matrix, access before membership before routing, unrelated DB failure stays 500. For provider unavailable, run the real `@/lib/route` with an empty cache and no `MAPBOX_ACCESS_TOKEN` (mock `@/db`) and expect `[]`.
- [x] `src/components/arrivo/use-schedule-conflicts.test.ts`, `day-card-body.test.tsx`, `day-card.test.tsx` -- mock `api()` by contract in place of `route-client`; assert trip, events, mode, null threshold, no idempotency key; keep guard, rejection and refetch cases; add a late-response-ignored case.
- [x] `tests/e2e/features/schedule-conflict.feature`, `tests/e2e/steps/schedule-conflict.steps.ts` -- watch the v1 POST before opening the trip; assert 200 and no idempotency header; both scenarios with and without a conflict await the response, check its body (one conflict, or `[]`), then assert the badge.
- [x] `tests/e2e/features/schedule-conflict.feature`, `tests/e2e/steps/api-routing.steps.ts` -- production scenario: the conflicts API returns 200 for an owned event and 404 for a foreign and a missing event ID.
- [x] `src/lib/api/contract/routing.ts` -- add `dayScheduleConflicts` returning `ScheduleConflict[]` over the shared params and body.
- [x] `src/app/api/v1/trips/[tripId]/routing/conflicts/route.ts` -- new route mirroring the day summary, calling `getDayScheduleConflicts`.
- [x] `src/components/arrivo/use-schedule-conflicts.ts` -- call `api(dayScheduleConflicts, …)`.
- [x] `tests/e2e/feature-map.mjs` -- add `src/app/api/v1/trips/*/routing/**`, the contract and the `api-routing` step stem to `schedule-conflict`.
- [x] `docs/api-v1.md` -- document the route, body, response and errors; extend the rate-limit row and the unknown-field 400 exception.

**Acceptance Criteria:**

- Given a seeded day with too little travel time, when the trip page loads on the production build, then the conflict badge and row icon come from the v1 response.
- Given a seeded day with enough travel time, when the v1 response arrives, then no badge or row icon shows.

## Implementation Notes

- Branch `story/8-3-schedule-conflicts` at the same commit as `feature/api-v1` (26fe18e9). PR base: `feature/api-v1`. Nothing committed.
- The `schedule-conflict.feature` Background now only signs in, so a scenario can start watching requests before it opens the trip.
- Observed, not changed (from code reading): the hook posts every day event, including reservation-linked ones whose IDs are `linked-<uuid>`. A day with a linked event therefore gets 400 and no conflicts. The legacy handler also failed on these IDs (non-UUID in the membership query).

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| VG: numeric walk threshold from the hook is untested | medium | patch | Pre-verified by the lens: every hook and component assertion expects `null`. |
| VG: `linked-<uuid>` events give 400 and hide all conflicts | medium | defer (A) | `linked-events.ts` IDs fail the UUID rule; legacy failed too, in the `uuid` membership query. |
| BH: same linked-event rejection | medium | defer (A) | Same evidence. |
| BH: hook guards on located not timed events; unrouted events spend budget, count to the cap and can 404 | low | defer (A) | Hook posts all `conflictEvents`; legacy checked cap, budget and membership the same way. |
| EC: linked events | medium | defer (A) | Same as above. |
| EC: over 100 events including unlocated ones gives 400 | low | defer (A) | Same root cause; legacy `parseDayRouteBody` had the same cap. |
| IA-c: conflicts fail on linked-event days where the summary works | medium | defer (A) | Summary hook posts located events only. |
| BH: refetch on a new events reference can wipe valid conflicts | low | reject | Dependencies and catch unchanged by this diff; needs a failed refetch, and the fix adds a ref pattern. |
| BH: rejection test passes without the catch branch | low | patch | Initial state is already `[]`. |
| BH: `startAt`/`endAt` not validated | low | reject | Real, but the browser sends mapper ISO strings; fix adds rules beyond the shared day-summary body. |
| EC: same, unparseable time reports no conflict | low | reject | Same evidence. |
| IA-d: same, and docs do not say times are unchecked | low | patch | Docs half only; validation rejected above. |
| BH: docs give no type or format for `startAt`/`endAt` | low | patch | Day-summary field table omits both. |
| BH: docs do not say to omit `linked-` entries | false | reject | `deriveLinkedEvents` is used only by `queries.ts`, so no v1 response exposes them; docs require UUID IDs. |
| BH: walk-threshold sentence inaccurate | low | patch | `resolveHopRoute` also requires routed distance under the threshold. |
| BH: "timeline order" does not say `position` | low | patch | `getDayScheduleConflicts` sorts by `position`. |
| BH: route duplicates the day-summary handler | low | reject | Two short handlers mirrored per plan; fix adds an abstraction. |
| BH: E2E reads only the first response; absent badge also passes before render | low | reject | Body is asserted equal to `[]`; unit tests cover rendering; fix adds waiting logic. |
| BH: freeform scenario has no Landmark icon assertion | low | reject | Assertions unchanged by this diff; the scenario's purpose, no freeform icon, is asserted. |
| BH: `useRealRouting` named like a hook | low | patch | Plain helper in the new test. |
| EC: duplicate event IDs can conflict with themselves | low | reject | The app never posts duplicates; fix adds a refinement. |
| EC: `route-client` conflicts function and legacy route now unused | false | reject | Intentional: the frozen Never list leaves both for story 4. |
| IA-a: mobile clients cannot call v1 yet | false | reject | Documented: bearer auth arrives in a later phase. |
| IA-b: legacy route still returns 500 for a foreign event | false | reject | Intent excludes changing legacy handlers; the browser no longer calls it. |
| IA-e: no per-route 401 or origin tests | low | reject | Shared `apiRoute` wrapper owns both. |
| IA-f: no single test for provider failure to no badge | low | reject | Real-routing route test returns `[]`; component tests cover the empty result. |
| IA-g: legacy client function not retired | false | reject | Story 4 scope. |

## Verification

**Commands:**

- `npx vitest run src/lib/api src/app/api/v1/trips src/components/arrivo/use-schedule-conflicts.test.ts src/components/arrivo/day-card-body.test.tsx src/components/arrivo/day-card.test.tsx scripts/feature-map.test.mjs` -- expected: pass
- `npm run test:e2e:affected` -- expected: pass, including `schedule-conflict.feature`
- After review patches (tests, docs, one rename): plan Vitest command PASS (55 files, 652 tests); lint PASS (0 errors, 7 warnings); TypeScript PASS; affected E2E not rerun, held until the user asks because of the low-memory stop below.
- **Build-validator result:** Not passed; no pass marker recorded. Results below are from before the review patches.
  - Lint: PASS (0 errors, 7 warnings)
  - TypeScript: PASS
  - Production build: PASS
  - Coverage: PASS (8654 tests; lines 98.43%, functions 97.85%, branches 94.6%)
  - Affected E2E: blocked. First complete run: 893 passed, 1 failed (`reservations.feature`, "A lodging reservation and its budget survive reload until the lodging is deleted", timeout waiting for the Currency button); all `schedule-conflict` scenarios passed, and the failed scenario passed when run alone. The confirmation rerun was stopped by Claude Code for low system memory (678 passed, 216 failed with browser and worker crashes) and was not restarted.
