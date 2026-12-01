---
title: "Bound Mapbox Directions spend on the routing endpoints"
type: "bugfix"
ticket: ""
created: "2026-11-30"
status: "built"
baseline_revision: "fc68f42c5dddf0db70ebd70402091b6e41988410"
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

**Problem:** One routing request spends one `mapboxRouting` token but can make up to 198 Directions calls on client-posted coordinates. Meanwhile, the Now Card's 60 s distance poll misses the route cache on almost every poll, because GPS jitter changes a 6-decimal origin: each miss costs one Directions call and adds one `route_cache` row holding a live position (epic 8 retro L2/L3; `deferred-work.md` "Bound Mapbox Directions spend…").

**Approach:** Round the distance endpoint's origin to 4 decimals (about 11 m) before the cache lookup and the provider call. Charge `mapboxRouting` once per uncached Directions call instead of once per request. When the budget runs out partway through, the remaining hops answer `unavailable`.

## Boundaries & Constraints

**Always:** Branch `fix/routing-mapbox-spend` from latest `feature/api-v1`; PR base `feature/api-v1`. Public contract unchanged: paths, body and response shapes, status codes. Cache hits, transit misses and a missing token cost nothing; a follower sharing an in-flight lookup costs nothing. Event-to-event hops keep 6-decimal precision. `docs/api-v1.md` states the per-lookup charge and the origin rounding. Tests first.

**Never:** No per-request cap on uncached lookups. No loading coordinates from the DB (would reverse `docs/decisions/adr-routing-reads-are-post-queries-without-idempotency.md`). No schema change or migration. No change to the `mapboxRouting` limit (120/min) or other buckets. No change to transit fallback (retro L1), logging (L5/L6) or the membership check (L9).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Jittered origin | Two distance polls with origins differing after the 4th decimal | One Directions call, one cache row; second poll is a cache hit | None |
| Cached day | Day summary whose hops are all fresh in cache | 200 summary; no budget spent | None |
| Uncached day | 5 located events, no cache | 4 Directions calls; 4 tokens spent | None |
| Budget runs out mid-day | 10 tokens left, 20 uncached hops | 10 hops routed, the rest `unavailable`; summary totals cover routed hops; conflicts skip unrouted hops | None (200) |
| Walk re-lookup | Drive hop under the walk threshold, both uncached | 2 tokens | None |
| Shared in-flight lookup | Two requests need the same uncached hop at once | One Directions call, one token (initiator) | None |
| Budget empty at start | User has no `mapboxRouting` token left; any routing endpoint | No membership query, no routing, no token spent | 429 `rate_limited` with `Retry-After` |
| Distance refused mid-check | Budget emptied between the start check and the lookup | 200 `{ status: "unavailable" }` | None |

**Decisions (2026-11-30, user):**

- 429 only when the `mapboxRouting` budget is already empty as the request starts, checked without spending a token, after `requireTripRole` and before the membership check. Running out partway through a request makes the remaining lookups `unavailable`.
- The distance route rounds `origin` to 4 decimals (about 11 m) before calling the routing engine; `destination` and event-to-event hops keep 6 decimals.

</frozen-after-approval>

## Code Map

- `src/lib/route.ts` -- `getRouteDistanceTime` (in-flight dedupe by quantized key, then `lookupRouteDistanceTime`: cache read → transit return → token check → `fetch`). Spend point is immediately before `fetch`. `resolveHopRoute`/`resolveDayHopRoutes` feed `getDayRouteSummary` and `getDayScheduleConflicts`. `quantizeCoord` uses `ROUTE_CACHE_COORD_PRECISION = 6`; reuse for hops.
- `src/lib/rate-limit.ts` -- `checkRateLimit` already counts one per call and returns `{ limited }` without throwing; `assertWithinRateLimit` throws `RateLimitError`. No weighted spend needed: one call per lookup. A non-counting peek does not exist yet.
- `src/app/api/v1/trips/[tripId]/routing/{day-summary,conflicts,distance}/route.ts` -- today call `assertWithinRateLimit("mapboxRouting", …)` after `requireTripRole`, before membership and routing. Only callers of the three `route.ts` functions.
- Route tests mock `@/lib/rate-limit` (`assertWithinRateLimit`) and `@/lib/route`; `src/lib/route.test.ts` mocks `@/db` and `fetch`.
- `docs/api-v1.md` -- rate-limit table row `mapboxRouting` (line ~75), Routing sections at ~850, ~866, ~882.
- E2E: `locations-routing.steps.ts` seeds and geolocates at `48.9356, 2.4437` (already 4 decimals), so rounding keeps its cache hit. Schedule-conflict seeds hops only. No step asserts 429.

## Tasks & Acceptance

**Execution (tests first in each pair):**

- [x] `src/lib/route.test.ts`, `src/lib/route.ts` -- optional lookup-budget callback on `getRouteDistanceTime`, `getDayRouteSummary`, `getDayScheduleConflicts`, consulted once per uncached provider lookup before `fetch`; refused → `unavailable`, no fetch, no Directions failure log. Export a live-origin rounding helper (4 decimals). Test every matrix row except the route-level ones.
- [x] `src/lib/rate-limit.test.ts`, `src/lib/rate-limit.ts` -- a non-counting check that throws `RateLimitError` when the bucket is spent (e.g. `assertRateLimitAvailable`), and a non-throwing one-token spend returning whether it was granted. Test: peek never counts; peek after a spent window throws with `retryAfterSeconds`; spend returns false at the limit.
- [x] `src/app/api/v1/trips/[tripId]/routing/*/route.test.ts`, `route.ts` -- replace `assertWithinRateLimit` with the start check (same position) and pass the one-token spend as the lookup budget; distance rounds the origin with the helper. Test: empty budget → 429 before membership and routing, with no token spent; the spend callback passed to the engine charges `mapboxRouting` for the actor; distance passes the rounded origin.
- [x] `docs/api-v1.md` -- rate-limit row and the three Routing sections.
- [ ] `_bmad-output/initiative-mobile-api/deferred-work.md` -- `completed:` line under the source entry.

**Acceptance Criteria:**

- Given the production build, when `locations-routing`, `schedule-conflict`, `day-route-strip` and `map-tab` run, then they pass without step changes.
- Given a user who has spent the routing budget, when the itinerary loads, then the page renders and routing shows as unavailable rather than an error (existing rejection cases in `use-day-route-summary.test.ts`, `use-schedule-conflicts.test.ts`, `use-route-for-event.test.ts` prove a rejected `api()` maps to unavailable or no conflicts).

## Design Notes

The callback is an inline `() => boolean` parameter, not a new exported type. It keeps `route.ts` free of auth: routes pass `() => !checkRateLimit("mapboxRouting", userId, RATE_LIMITS.mapboxRouting).limited`. A follower of an in-flight lookup shares the initiator's outcome. If the initiator's budget was refused, a follower from another user also gets `unavailable` for that hop: rare, and accepted.

## Verification

**Commands:**

- `npx vitest run src/lib/route src/lib/rate-limit "src/app/api/v1/trips/[tripId]/routing"` -- expected: pass
- `build-validator` -- expected: lint, TypeScript, build, coverage and affected E2E pass. `src/lib/rate-limit.ts` is in `SHARED_GLOBS`, so affected E2E selects the full suite (`template-reuse` remains `@fixme`).

**Build-validator result:** PASS (2026-12-01), on `feature/api-v1` at `ed641996` plus this change. Lint PASS. TypeScript PASS. Production build PASS. Coverage PASS (8914 passed, 0 failed; lines 98.43%, functions 97.87%, branches 94.75%). Affected E2E (full suite) PASS: 1368 passed, 0 failed.

An earlier run (2026-11-30) failed 9 date-dependent E2E scenarios unrelated to this change; PR #611 fixed them. `baseline_revision` predates that merge, so a diff from it also lists its three test files.

**Open:** the `deferred-work.md` source entry is not on this branch (only in commit `79bfef6f`, branch `docs/epic-8-retrospective`), so its `completed:` line is not added.

## Review Triage Log

Lenses: BH blind hunter, EC edge-case hunter, VG verification gap, IA intent alignment.

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| BH1 follower inherits another user's refusal | low | reject | Real (`getRouteDistanceTime` shares the promise); needs a concurrent identical hop from an exhausted user, and the fix adds a retry branch. Test half: see VG1. |
| BH2 walk re-lookups starve under a short budget | low | reject | Real: first-mode lookups spend first. Drive results are cached, so a later load converges; needs an exhausted budget; fix adds token reservation or a fallback that changes the documented walk rule. |
| BH3 web client does not retry partial or exhausted states | low | reject | Hooks refetch only on key change; day cards fetch only when open (today by default), so draining 120 lookups is unlikely. Fix adds retry logic. 429 on empty budget and the 120 limit are frozen decisions. |
| BH4 unchecked hops look like no conflicts | low | reject | Real under exhaustion only; a completeness signal needs a response-shape change the intent excludes. Documented. |
| BH5 rounding comment and docs overstate jitter handling | low | patch | Grid rounding splits fixes across a cell edge; reworded. Range matching and coarser keys excluded by the 4-decimal decision. |
| BH6 `mapboxRouting` no longer bounds server work | low | reject | Real: cached requests are bounded by `api` only. The intent requires cache hits to cost nothing and forbids bucket changes. |
| BH7 `spendLookup` optional, fails open | low | reject | All three callers pass it; no unbudgeted caller exists; requiring it changes signatures and many tests. |
| BH8 per-endpoint docs contradict the Routing intro | low | patch | "Uncached lookup costs one token" was false for transit and no token; reworded. |
| BH9a peek duplicates window key and expiry test | low | reject | Same file, covered by tests; fix is a refactor. |
| BH9b header comment omits the per-call unit | low | patch | Comment added. |
| EC1 jitter straddles a rounding boundary | low | patch | Same defect as BH5. |
| EC2 follower refused despite budget | low | reject | Same as BH1. |
| EC3 partial 200 indistinguishable from complete | low | reject | Same as BH4; `hopCount` already marks partial distance with `~`. |
| EC4 per-request cap removed | low | reject | Same as BH6. |
| VG1 refused shared lookup untested | low | patch | Test added in `route.test.ts`. |
| VG2 another user's refusal stays on screen | low | reject | Same as BH1. |
| IA-a rounding narrower than described | low | patch | Same as BH5. The plan matrix wording is not edited. |
| IA-b cache hit tested by composing helper and engine | false | reject | Route test pins the rounded origin into the engine; engine test pins equal cache query and one row. Rounding every distance origin is the frozen decision. |
| IA-c partial results unmarked in day responses and strip | low | reject | Response shapes are frozen; strip already marks partial distance; exhaustion unlikely. |
| IA-d follower refusal untested and inherited | low | patch | Test half same as VG1; behaviour as BH1. |
| IA-e cached request gets 429 when budget empty; membership bounded by `api` | low | reject | First half is the frozen 429 decision; second is BH6. |
| IA-f limiter and engine tested apart | low | reject | Each side and the callback wiring are tested; an integrated test adds harness for no shown fault. |
| IA-g `completed:` line missing and validator failed | medium | defer | Source entry absent on this branch (open item above); E2E date failures logged in `deferred-work.md`. |
