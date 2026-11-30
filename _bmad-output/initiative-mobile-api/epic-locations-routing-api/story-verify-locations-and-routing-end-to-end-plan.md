---
title: "Verify locations and routing end to end"
type: "chore"
ticket: "8"
created: "2026-11-29"
status: "built"
baseline_revision: "b30c167df5f7a38478237f711b77f769749a0077"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: ["{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Stories 8.1–8.7 are tested separately. Nothing proves location search, map covers, day summary, conflicts and event distance work together on the production build, some cross-story invariants lack a test, and some of the epic's E2E scenarios check what unit tests can check.

**Approach:** Add one combined browser scenario, prove every other invariant with unit tests, move the epic's unit-testable E2E scenarios down, and record a table naming the passing test for every invariant.

## Boundaries & Constraints

**Always:** E2E only where a unit test cannot prove the behavior. A removed E2E assertion has a named unit test, or the combined scenario, proving it first. Scenario-owned rows; routes seeded with `seedRouteCache`, so nothing depends on Mapbox. Await mutation responses before reload. Branch `story/8-8-verify-locations-routing` from latest `feature/api-v1`; PR base `feature/api-v1`.

**Never:** No change to runtime behavior, API contracts, schema, Mapbox stubs or rate limits. No new E2E for denial, rate limiting or stale responses. No sweep of E2E tests older than this epic. A runtime defect is reported to the user and recorded in `deferred-work.md`, not fixed without approval.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Combined flow (E2E) | Active trip, geolocation at a started located event that ends 5 minutes before an unlocated future one; cached 20 minute drive | Giving the second event a location by address search shows the day summary and one conflict; a map cover chosen by destination search renders; the dashboard shows the distance to the next event. All survive reload | No `/api/mapbox/` or `/api/routing/` request |
| Anonymous routing | Day summary, conflicts, distance without a session | 401 `unauthenticated`, nothing queried or routed | None |
| Event scoping | Event ids checked against a trip | Query is limited to that trip and those ids | Missing or foreign id rejected |
| Superseded cover location | Second location chosen before the first destination lookup or photo search settles | Only the second location's tile and photos apply | A late failure shows no toast or error state |
| Superseded conflicts | Events change, then the older conflicts request fails | Newer conflicts stay | None |

</frozen-after-approval>

## Code Map

- `tests/e2e/steps/linked-events.steps.ts` ~270-360 -- today-relative trip, geolocation grant and Now Card distance assertions; move into the new steps. The production build ignores the mock date. Give both events one `dayNumber` so a run near midnight keeps them together.
- `tests/e2e/steps/day-planning.steps.ts` ~603 -- reuse the address search step. Stub location is `lat 48.8534, lng 2.3488`; keep the origin several km away and unique to this scenario.
- `tests/e2e/steps/trip-cover-overflow.steps.ts` -- reuse the open picker, select Paris map and persists-after-reload steps.
- Sweep result, move: both "API scopes event IDs" scenarios (`api-routing.steps.ts`), "A reservation on the same day does not hide a schedule conflict", "Now Card shows the distance and duration", "searches Paris ... saves its map cover".
- Sweep result, keep: the `create-trip` reload step, the `day-route-strip` summary scenario, the `schedule-conflict` query assertions, and the `map-tab` held-summary navigation scenario.
- `src/lib/route-request.test.ts` -- mocks `and`, `eq`, `inArray` without asserting them, so trip scoping is unproven.
- `src/components/arrivo/use-schedule-conflicts.test.ts` "posts only the events with coordinates, a start and an end" -- already covers the reservation scenario.
- `tests/e2e/feature-map.mjs` ~486, ~778, ~970 -- `api-routing` and `route-cache.ts` references.

## Tasks & Acceptance

**Execution:**

- [x] `src/lib/route-request.test.ts` -- assert the where clause scopes by trip id and event ids -- replaces the two E2E scoping scenarios.
- [x] `src/app/api/v1/trips/[tripId]/routing/{day-summary,conflicts,distance}/route.test.ts` -- 401 cases -- unproven denial.
- [x] `src/components/arrivo/cover-image-picker-search-tab.test.tsx` -- superseded destination lookup and photo search, success and failure -- unproven stale drop.
- [x] `src/components/arrivo/use-schedule-conflicts.test.ts` -- late rejection after the events change -- unproven stale drop.
- [x] `tests/e2e/features/locations-routing.feature` (`@feat:locations-routing`) + `steps/locations-routing.steps.ts` -- the combined scenario only.
- [x] `tests/e2e/features/{day-route-strip,schedule-conflict,linked-events,trip-cover-overflow}.feature` and their steps -- remove the five moved scenarios, their unused hooks and steps, and `api-routing.steps.ts`.
- [x] `tests/e2e/feature-map.mjs` -- add the new entry covering the sources the moved scenarios selected (distance, map cover, location search, routing); drop stale references.
- [x] This plan -- fill the invariant table with exact test names and results.

**Acceptance Criteria:**

- Given the production build, when `locations-routing`, `map-tab`, `day-route-strip`, `schedule-conflict`, `trip-cover-overflow`, `linked-events`, `create-trip` and `day-planning` run, then all pass.
- Given the run is complete, when the plan is read, then provider failure, timeout, stale-response drop, navigation under concurrent route requests, anonymous denial, foreign-trip denial, rate limiting and each moved assertion name a passing test.

## Implementation Notes

- Story branch `story/8-8-verify-locations-routing`, from `b30c167d`; PR base `feature/api-v1`. No production file changed; no runtime defect found, so `deferred-work.md` is unchanged.
- The combined scenario reuses the first-day, address search, conflict query and map cover steps, so the `locations-routing` map entry also lists `day-planning`, `schedule-conflict` and `trip-cover-overflow` step files.
- The distance sources and `route-cache.ts` left the `linked-events` entry. `trip-cover-overflow` keeps `maps/**`: its search tab still loads the tile.
- Mutation checks (guard removed, new test failed, source restored): trip scoping in `route-request.ts`; the rejection guard in `use-schedule-conflicts.ts`; the post-lookup, post-search, catch and finally guards in `cover-image-picker-search-tab.tsx`. The finally guard needed a fifth cover test (second search still pending).
- Location search, cover search and the static map tile take no trip ID, so foreign-trip denial applies to the routing reads only.
- Added at the user's request after review, outside the story: cleared the seven lint warnings. Four `revocation-modal` steps now use regex patterns, because playwright-bdd rejects a step function with fewer arguments than its pattern captures.

## Plan Change Log

## Review Triage Log

Iteration 0. B = blind hunter, E = edge case hunter, V = verification gap (no findings), I = intent alignment.

| # | Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- | --- |
| B1 | Reservation scenario removal leaves nothing proving real linked entries carry no coordinates | medium | patch (G1) | The hook test hand-builds the linked entry; `linked-events.test.ts` matches with `objectContaining`. Coordinates on derived entries would get the whole query rejected unnoticed |
| B2 | `schedule-conflict` still maps `linked-events.ts` | low | patch (G2) | No remaining scenario in that feature seeds a reservation; `linked-events` still maps the file |
| B3 | `locations-routing` entry omits dialog host, entry panel, itinerary view, events API | low | reject | Each file is still selected by its owning features; no moved assertion lost a mapping |
| B4 | Distance assertion weaker: no body check, 14 km rounding, production formatter | low | patch (G3) | Old step compared the response body with the cached route; new step does not |
| B5 | Reused conflict step hardcodes 1200/300 | low | patch (G4) | Fixture matches those constants with nothing saying so |
| B6 | Fixture shape depends on time of day | false | reject | In both midnight windows the upcoming stop stays the next event in the trip window and on day 1; `openFirstDay` is expand-only; asserted paths do not change |
| B7 | New step duplicates the row conflict icon step | low | patch (G5) | Same locator and button check as `the {string} row shows a schedule conflict icon` |
| B8 | `cachedRoutes` assertion in new 401 tests cannot fail | low | patch (G6) | The routing functions that reach it are mocked in both files |
| B9 | Day summary denial test does not assert the routing budget is unspent | low | patch (G7) | Test now backs foreign-trip denial; a limit-before-access reorder would pass |
| B10 | Scoping test does not assert the queried table | low | patch (G8) | `mockFrom` is never asserted |
| B11 | New "does not return" test duplicates "rejects when any event is foreign" | low | patch (G9) | The mock ignores the where clause |
| B12 | `createDeferred` duplicated across component tests | low | reject | Local helpers are the existing convention; sharing is more than a direct correction |
| E1 | DST transition during a run changes the next event | low | reject | Needs the run to straddle the transition instant, minutes a year; fix adds a skip guard |
| I1 | Table and pass results live only in the plan | false | reject | The ticket asks for the table in the plan; targeted Vitest rerun passed 162 tests |
| I2 | Navigation and reservation rows rest partly on browser scenarios; navigation holds only summaries | low | reject | Intent keeps E2E where a unit test cannot prove behavior and forbids growing it; all three reads share one fetch transport |
| I3 | Scoping moved from the real surface to mocks | false | reject | Intent asks for this move; route tests assert the membership call and 404, unit test asserts the where clause |
| I4 | Anonymous tests start after authentication | low | reject | `auth.test.ts` proves the 401; only fix is a plan citation |
| I5 | Reservation composition split across tests | medium | patch (G1) | Same cause as B1 |
| I6 | Combined scenario uses cache only; response checks thinner | low | patch (G3) | Cache seeding is required by intent; the missing distance body check is real |
| I7 | No rows for queue clause, validation, cover URL rewriting, no-key | false | reject | The ticket and acceptance criteria define the invariant set; each has a row |
| I8 | Table abbreviates some test names | low | reject | Fix only edits this plan |
| I9 | Kept scenarios have no per-item reason | low | reject | Fix only edits this plan |

## Design Notes

Existing proof to cite, not repeat: provider failure and timeout in `locations.test.ts`, `mapbox.test.ts`, `cover-search.test.ts`, `route.test.ts` and the static map route test; foreign trip and 429 in the location, routing and static map route tests and `locations.test.ts`; anonymous denial for location and static map in their route tests; stale drops in the autocomplete, cover search, day summary and route-for-event tests; navigation in `map-tab.feature`.

## Verification

**Commands:**

- `npx vitest run route-request routing cover-image-picker-search-tab use-schedule-conflicts scripts/feature-map.test.mjs` -- expected: pass
- `node scripts/run-e2e.mjs --grep=<combined scenario>` -- expected: pass
- `build-validator` -- expected: lint, TypeScript, build, coverage and affected E2E pass

**Command results (2026-11-29):** the Vitest command passed (8 files, 162 tests); the combined scenario passed (`--grep="A searched event location, a map cover"`, 2 tests with auth setup). A verbose Vitest run over every unit file cited below passed (24 files, 555 tests). The eight acceptance features passed on a fresh production build (88 tests with auth setup). After the review patches and lint fixes, the coverage and affected E2E runs below passed; `map-tab`, `create-trip` and `day-planning` were not rerun, as neither change touched them.

**Invariant table:** every test named here passed in the runs above. Paths: `routing/*` is `src/app/api/v1/trips/[tripId]/routing/*/route.test.ts`; `cover tab` is `cover-image-picker-search-tab.test.tsx`; `combined` is "A searched event location, a map cover and the next event distance work together" in `locations-routing.feature`.

| Invariant | Passing test |
| --- | --- |
| Provider failure, location lookups | `locations.test.ts`: "%s wraps thrown errors and unknown values", "%s logs only the provider status" |
| Provider failure, cover search and destination center | `cover-search.test.ts`: "throws when fetch network request fails", "returns null for missing suggestions or geometry and upstream errors" |
| Provider failure, routing | `route.test.ts`: "returns unavailable when the API call errors", "returns unavailable when the response is not ok"; `routing/conflicts`: "returns 200 and no conflicts when the provider is unavailable for every hop"; `routing/distance`: "returns 200 unavailable when the provider is unavailable and no route is cached" |
| Provider failure, static map | `maps/static/route.test.ts`: "answers 502 for %s, logging only the outcome" |
| Timeout | `locations.test.ts`: "%s aborts Mapbox after ten seconds"; `mapbox.test.ts`: "aborts the request at ten seconds, reports the timeout once and rethrows"; `cover-search.test.ts`: "aborts Unsplash at ten seconds and clears its timer", "aborts Mapbox at ten seconds and resolves null"; `route.test.ts`: "returns unavailable when the API call times out"; `maps/static/route.test.ts`: "answers 502 when Mapbox sends no response headers within ten seconds" |
| Stale drop, autocomplete | `use-location-autocomplete.test.tsx`: "ignores a retrieve result that was cancelled by later typing and rotates the session token", "applies only the second pick when it resolves before the first", "keeps the second pick loading when the first %s" |
| Stale drop, cover location search | `cover-location-search.test.tsx`: "ignores a search result that arrives after the input changed", "ignores an in-flight search that answers after a pick left the input unchanged", "applies nothing after a later pick has settled" |
| Stale drop, cover destination lookup and photos | `cover tab`: "drops an earlier destination lookup that %s after a second location is chosen", "drops an earlier photo search that %s after a second location is chosen" (each succeeds and fails), "keeps loading when an earlier photo search settles while the second location is still pending" |
| Stale drop, day summary | `use-day-route-summary.test.ts`: "ignores a late resolution from a stale request after the key changes before it settles", "ignores a late rejection from a stale request after the key changes before it settles" |
| Stale drop, conflicts | `use-schedule-conflicts.test.ts`: "ignores a late response for events that have since changed", "ignores a late rejection for events that have since changed" |
| Stale drop, event distance | `use-route-for-event.test.ts`: "ignores a stale request after a newer refresh resolves", "ignores a stale rejection after a newer refresh resolves", "ignores a late response for the previous destination", "ignores a late rejection for the previous destination" |
| Navigation under concurrent route requests | `map-tab.feature`: "View in Itinerary is not undone by slow route lookups finishing afterwards" |
| Anonymous denial, routing | each `routing/*`: "rejects an anonymous read with 401 before any query or routing" |
| Anonymous denial, locations and covers | both `locations/*/route.test.ts`: "rejects unauthenticated, cross-origin, malformed and keyed reads before ..."; both `cover-images` route tests: "rejects unauthenticated, cross-origin, malformed and keyed reads before search" |
| Anonymous denial, static map | `maps/static/route.test.ts`: "answers %i %s without calling Mapbox" |
| Foreign-trip denial | `routing/day-summary`: "rejects denied trip access before event ownership or routing"; `routing/conflicts`: "rejects denied trip access before the rate limit, event ownership or routing"; `routing/distance`: "rejects an inaccessible or missing trip before the routing budget or routing"; `route-request.test.ts`: "limits the query to the requested trip and the requested event ids", "rejects when any event is foreign" |
| Rate limiting, routing | each `routing/*`: "provides retry guidance when the routing budget is exhausted" |
| Rate limiting, locations and covers | `locations.test.ts`: "%s spends the actor's search budget before calling Mapbox"; both `locations/*/route.test.ts`: "maps service validation and budget errors and hides provider failures"; `cover-search.test.ts`: "lets budget errors reach the transport", "searchCoverImages spends the Unsplash budget before calling Unsplash"; both `cover-images` route tests: "maps upstream budget errors with Retry-After and hides unexpected failures" |
| Rate limiting, static map | `maps/static/route.test.ts`: "answers 429 once the %s bucket is spent" |
| Moved: day summary API scopes event IDs | `route-request.test.ts`: "passes when every event belongs to the trip", "limits the query to the requested trip and the requested event ids", "rejects when any event is foreign"; `routing/day-summary`: "returns the viewer's uncached summary after authorization and event ownership checks", "maps foreign or missing events to a v1 404 without routing"; `route.test.ts`: "returns unavailable with exactly one located item", "returns unavailable without any located items" |
| Moved: conflicts API scopes event IDs | the same `route-request.test.ts` tests; `routing/conflicts`: "returns the viewer's uncached conflicts after authorization and event ownership checks", "returns 200 and no conflicts for %s", "maps foreign or missing events to a v1 404 without routing" |
| Moved: a same-day reservation does not hide a conflict | `use-schedule-conflicts.test.ts`: "posts only the events with coordinates, a start and an end"; badge and row icon: `schedule-conflict.feature` "Two adjacent timed Located Items with too little travel time show a conflict"; linked entry on the itinerary: `linked-events.feature` "Lodging reservation shows Check-in and Check-out on the Itinerary" |
| Moved: Now Card distance and duration, versioned query, no idempotency key, reload | `combined` |
| Moved: Paris search saves a map cover through the location GETs | `combined` (same steps) |
| Combined flow, no legacy `/api/mapbox/` or `/api/routing/` request | `combined` |

**Build-validator result (2026-11-29):** lint PASS (0 errors, 0 warnings); TypeScript PASS; production build PASS; coverage PASS (538 files, 8861 tests; lines 98.43%, functions 97.93%, branches 94.76%); affected E2E PASS (29 tests: `day-route-strip`, `linked-events`, `locations-routing`, `revocation-modal`, `schedule-conflict`, `trip-cover-overflow`, plus auth setup).
