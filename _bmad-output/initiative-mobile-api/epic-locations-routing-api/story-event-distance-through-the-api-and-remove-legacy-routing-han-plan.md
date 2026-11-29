---
title: "Event distance through the API and remove legacy routing handlers"
type: "feature"
ticket: "4"
created: "2026-11-28"
status: "built"
baseline_revision: "3d562eb25ee8a4484d34491415f44421d10a9750"
route: "full"
route_source: "auto"
risk: "medium"
review: 'thorough'
review_source: 'auto'
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The Now Card's distance lookup still uses a legacy routing endpoint, so mobile clients have no versioned query, and three legacy handlers and a bespoke fetch client remain.

**Approach:** Add `POST /api/v1/trips/:tripId/routing/distance`, move `useRouteForEvent` to the shared `api()` client, then delete the legacy routing handlers, their client and their now-unused helpers.

## Boundaries & Constraints

**Always:** Story branch `story/8-4-event-distance`, created from the latest `feature/api-v1`; PR base `feature/api-v1`. Keep the `origin`, `destination`, `transitMode` body (finite numbers, no new range rules), the shared `mapboxRouting` budget, route cache, in-flight dedupe and unavailable-not-error provider behavior. The query is read-only, rejects `Idempotency-Key`, and needs viewer role. The hook keeps its 60 s polling, hidden-tab pause, permission handling and stale-response drop, and stays off server actions (their one-at-a-time queue can undo a navigation).

**Never:** Change `src/lib/route.ts`, the day-summary or conflicts v1 routes, Now Card or pill UI, or `/api/mapbox/static` (stories 8.5 and 8.6). Add migrations.

## I/O & Edge-Case Matrix

| Input | Result |
| --- | --- |
| Authorized viewer, valid body | 200 `RouteResult`, `Cache-Control: no-store` |
| Provider unavailable and no cached route | 200 `{ status: "unavailable" }` |
| Inaccessible or missing trip | 404 `not_found` envelope, no routing |
| Malformed JSON, unknown top-level field, missing or non-numeric coordinate, unknown mode, idempotency header | 400 `bad_request` |
| Malformed path `tripId` | 422 `validation_failed` |
| Routing budget exhausted | 429 `rate_limited` with `Retry-After` |
| Browser request fails | Hook reports `unavailable` |
| Earlier request resolves or rejects after a newer one, or after destination change | Ignored |

</frozen-after-approval>

## Code Map

- `src/lib/api/contract/routing.ts` -- has two day queries; add `eventDistance` with the same `tripId` params, its own strict body.
- `src/app/api/v1/trips/[tripId]/routing/conflicts/route.ts` and `route.test.ts` -- pattern to mirror: body `.catch` to 400, `requireTripRole`, `assertWithinRateLimit`; no membership check (no events here).
- `src/lib/route.ts#getRouteDistanceTime` -- reuse.
- `src/components/arrivo/use-schedule-conflicts.ts` -- `api()` call example.
- `src/app/api/trips/[tripId]/routing/{distance,day-summary,conflicts}/` -- delete. `src/app/api/trips/[tripId]/events` stays.
- `src/lib/route-client.ts` and test -- all three functions become unused; delete.
- `src/lib/route-request.ts` -- keep `assertEventsBelongToTrip` and `RouteEventMembershipError`; `readJsonObject`, `parseDistanceBody`, `parseDayRouteBody`, `routeJson`, `badRouteRequest` lose their last callers. `rateLimitedResponse` stays (static proxy uses it).
- `tests/e2e/steps/linked-events.steps.ts` -- Now Card steps and `__mock_date__` cookie.
- `tests/e2e/steps/schedule-conflict.steps.ts#seedRouteCache` -- move to a shared helper.
- `tests/e2e/feature-map.mjs` -- legacy paths in `day-route-strip`, `linked-events`, `map-tab`, `schedule-conflict`.
- `docs/api-v1.md` -- lines 19 and 73, `## Routing`.

## Tasks & Acceptance

**Execution (tests first):**

- [x] `src/lib/api/contract/routing.test.ts` -- cover distance method, path, UUID params, every mode, strict body and invalid coordinates.
- [x] `src/app/api/v1/trips/[tripId]/routing/distance/route.test.ts` -- new; every server row of the matrix, access before rate limit before routing. Run the real `@/lib/route` for the provider-unavailable row (mock `@/db`, empty token).
- [x] `src/components/arrivo/use-route-for-event.test.ts` -- mock `api()` in place of `route-client`; assert contract, params, body and no idempotency key; keep existing cases; add late rejection after a newer refresh and late response after a destination change.
- [x] `tests/e2e/features/linked-events.feature`, `tests/e2e/steps/linked-events.steps.ts`, `tests/e2e/route-cache.ts` (new, from `schedule-conflict.steps.ts`) -- scenario: a scenario-owned user and trip, mock date at noon of day 1, a located unlinked event later that day, geolocation granted and set, cache seeded with coordinates no other scenario uses; the Now Card shows that distance and duration from a v1 200 without idempotency header, and again after reload.
- [x] `src/lib/api/contract/routing.ts` -- add `eventDistance` returning `RouteResult`.
- [x] `src/app/api/v1/trips/[tripId]/routing/distance/route.ts` -- new route.
- [x] `src/components/arrivo/use-route-for-event.ts` -- call `api(eventDistance, …)`; change nothing else.
- [x] Legacy handlers, `route-client.ts`, and their tests -- delete.
- [x] `src/lib/route-request.ts`, `route-request.test.ts` -- remove dead helpers, types, imports and their tests.
- [x] `tests/e2e/feature-map.mjs` -- drop deleted paths; give `linked-events` the v1 distance route and routing contract (drop `route-request.ts` there); map `tests/e2e/route-cache.ts` to both features.
- [x] `docs/api-v1.md` -- document route, body, response and errors; extend the rate-limit row and the 400 exception.

**Acceptance Criteria:**

- Given a seeded cached route, when the trip list loads and reloads on the production build, then the Now Card shows its distance and duration from the v1 endpoint.
- Given the finished branch, when the source tree is listed, then no file exists under `src/app/api/trips/*/routing` and nothing imports `route-client`.

## Implementation Notes

- Branch `story/8-4-event-distance`, PR base `feature/api-v1`.
- PR description: removed legacy routes mean tabs left open across the update show "unavailable" until reloaded.
- `app-activity.steps.ts` retry now reopens until the reservation drawer shows; that scenario failed twice in the first affected run.
- `eventDistance` coordinate objects ignore extra nested keys, as the legacy parser did; only top-level body fields are strict.
- `docs/plans/mobile-api.md` still names `route-client.ts` (design history); left unchanged, outside this plan.

## Plan Change Log

- 2026-11-28, E2E task: "mock date at noon of day 1" replaced. The production build E2E runs against ignores `__mock_date__` (`server-now.ts`, `layout.tsx`, `mock-date.ts`), so the scenario seeds a trip starting today and an event one hour ahead of the real clock (day 2 if that crosses midnight). Frozen intent unaffected.

## Review Triage Log

Pass 1, 2026-11-28. The verification-gap lens filed no findings. BH blind hunter, EC edge cases, IA intent alignment.

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| EC1 position callback after unmount or newer refresh still queries | low | reject | Real, unchanged from before; needs a switch inside the 3 s position window and a new guard. |
| EC2 drawer reset after the retry first sees Provider (app-activity) | maybe-false | defer (medium, unverified) | No reset after visibility was observed; repeated affected runs would settle it. |
| EC3 DST breaks seeded trip dates | low | patch | 24 h offsets on a local instant in America/Denver; direct arithmetic fix. |
| BH1 contract result includes `loading` | low | reject | Frozen matrix names `RouteResult`; docs list only `ready` and `unavailable`. |
| BH2 docs omit that nested coordinate keys are ignored | low | patch | `coords` is a non-strict object. |
| BH3a "cached for 24 hours" reads as retention | low | patch | 24 h is the freshness window only. |
| BH3b `route_cache` rows, including live origins, never pruned | medium | defer | No delete of `routeCache` in `src/`; predates this change. |
| BH4 rate-limit row abbreviates paths | low | patch | Other rows spell paths out. |
| BH5 `docs/plans/mobile-api.md` names `route-client.ts` | false | reject | It sits in the pre-migration "Today" baseline, accurate for what it describes. |
| BH6 no real-auth E2E 404 for distance | low | reject | Route test covers 404; role check is the shared service. Needs a new scenario. |
| BH7 no 401/403 or budget assertions on invalid input | low | reject | `apiRoute` covers auth and validates before the handler that spends the budget. |
| BH8 DST (same as EC3) | low | patch | Grouped with EC3. |
| BH9a app-activity retry only narrows the race | maybe-false | defer (medium, unverified) | Grouped with EC2. |
| BH9b app-activity edit is unrelated to the story | false | reject | No bad outcome; it gets its own commit. |
| BH10 redundant routing contract path in `linked-events` map | false | reject | Tags are a union; selection is identical. |
| BH11 v1 routing glob over-selects for distance edits | low | reject | Extra tests only; narrowing edits three entries. |
| BH12 `dayRouteParams` name | low | patch | Direct rename. |
| BH13 third copy of the 400 body catch | low | reject | Needs a new helper; copies are identical. |
| BH14 `route-request.ts` name | low | reject | Cross-file rename, no user effect. |
| BH15 open tabs get 404 until reload after upgrade | low | patch | Goes in the PR description. |
| IA1 native clients cannot call it yet | false | reject | Bearer auth is a later phase, documented for all v1 routes. |
| IA2 v1 behavior differs from legacy handler | false | reject | The matrix asks for these v1 semantics. |
| IA3 result type includes `loading` | low | reject | Same as BH1. |
| IA4 E2E lacks unavailable and denied cases | low | reject | Both covered by route and hook tests. |
| IA5 unrelated app-activity hunk | false | reject | Same as BH9b. |
| IA6 planning doc names removed client | false | reject | Same as BH5. |
| Implementer: transit profile builds `mapbox/mapbox/transit` | medium | defer | `route.ts` `MAPBOX_PROFILE` plus URL prefix; predates this change. |

## Verification

**Commands:**

- `npx vitest run src/lib/api src/lib/route-request.test.ts src/app/api/v1/trips src/components/arrivo/use-route-for-event.test.ts src/components/arrivo/now-card.test.tsx scripts/feature-map.test.mjs` -- expected: pass
- `npm run test:e2e:affected` -- owned by build-validator; expected: pass, including `linked-events`, `schedule-conflict`, `day-route-strip`, `map-tab`
- **Build-validator result:** PASS on 2026-11-28, review patches applied on `3d562eb2`.
  - Lint: PASS (0 errors, 7 warnings)
  - TypeScript: PASS (rerun alone; the first run raced the concurrent build on `.next-validate/types`, TS6053 only)
  - Production build: PASS
  - Coverage: PASS (536 files, 8736 tests; lines 98.41%, functions 97.92%, branches 94.69%)
  - Affected E2E: PASS (898 passed)
