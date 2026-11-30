---
title: "Location and routing refactor sweep"
type: "refactor"
ticket: "7"
created: "2026-11-29"
status: "built"
baseline_revision: "ddd57a3f60616248ceffcd79643f38874bb7d20f"
route: "full"
route_source: "auto"
risk: "low"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: ["{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Stories 8.1–8.6 left deferred review findings (cover search races, undersized cover suggestion rows, silent provider failures, an unbounded tile fetch, a validation mismatch, a transit call that always fails) and duplicated Mapbox and auth-redirect code.

**Approach:** Fix the contained findings, remove the duplication, and record a disposition for every deferred finding from the epic.

## Boundaries & Constraints

**Always:** Public API contracts unchanged: paths, request and response shapes, status and error codes. Logs never carry tokens, request URLs, error messages from a fetch, or user queries. Branch `story/8-7-refactor-sweep` from latest `feature/api-v1`; PR base `feature/api-v1`. Tests first.

**Never:** No schema migration. No change to `errorResponse` logging. No merge of `CoverLocationSearch` into `useLocationAutocomplete`. No rework of findings that earlier triage rejected. No `route_cache` pruning (decided 2026-11-29: deferred, needs its own retention decision). No transit estimate from another profile. No edits to earlier plans or `tickets.toml`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Pick pending | Suggestion picked, retrieve takes over 300 ms | No search for the picked name | None |
| Superseded pick | Second pick, or typing, before the first retrieve settles | Earlier retrieve applies nothing, success or failure | Auth redirect only from the latest request |
| Token rotation | Pick, retrieve succeeds or fails | Retrieve uses the search's token; the next search uses a new one | Failed retrieve still reports the query without a center |
| Short input | Input drops below 2 characters | Suggestions close | None |
| Blank label | Suggestion with an empty `placeName` | Not listed | None |
| Suggestion row size | Cover search suggestions listed | Each option is at least 44px tall | None |
| Stalled tile | Mapbox sends no response headers within 10 s | 502 `upstream_error` | Logs "timed out" only |
| Tile client gone | Request signal aborts | Upstream fetch aborted | Same 502 path |
| Blank tile coordinate | Cover write with `lat=%20` or `lng=%20` | Refused like an empty coordinate | Existing 422 |
| Uncached transit | No fresh cached transit row | `unavailable`, no Mapbox request; a fresh cached row is still returned (decided 2026-11-29) | None |
| Provider failure | Location or cover search fails: missing key, timeout, provider status | Same response as today | One log line naming service and cause category or HTTP status |

</frozen-after-approval>

## Code Map

- `src/components/arrivo/cover-location-search.tsx` -- search effect and `handleSuggestionSelect`. Copy the request-id and rotate-at-pick pattern from `use-location-autocomplete.ts`. Suppress by remembering the picked name (a boolean sticks when the value does not change). Parent `cover-image-picker-search-tab.tsx` owns `value` and `activeLocation`.
- `cover-location-search.tsx` option `<li>` -- inline `padding: "8px 10px"` leaves rows about 36px; use `min-h-11` and center the label.
- `src/components/arrivo/use-location-autocomplete.ts`, `src/lib/api/use-api-mutation.ts` (about line 160) -- the other copies of the 401/403 redirect mapping.
- `src/lib/services/locations.ts` -- `callMapbox`, administrative types, `mapboxCoordinates`, 10 s abort.
- `src/lib/services/cover-search.ts` -- same three duplicated in `resolveDestinationCenter` (returns null on failure, keep, but log the cause); `searchCoverImages` wraps Unsplash errors.
- `src/app/api/v1/maps/static/route.ts` -- `fetchTile` passes no signal and swallows the fetch error on purpose. The deadline covers response headers; the client signal covers the whole stream.
- `src/lib/url-policy.ts` -- `isMapTileCover` checks `!== ""`; `contract/maps.ts` `coordinate` trims.
- `src/lib/route.ts` -- `MAPBOX_PROFILE` and `lookupRouteDistanceTime`; return for transit after the cache read, before the fetch.
- `MapboxError.statusCode` (`@mapbox/search-js-core`) -- safe status to log.
- `docs/api-v1.md` line ~843 -- says the tile fetch has no time limit.
- `tests/e2e/feature-map.mjs` -- location entries near lines 585, 620, 880, 1040; new lib modules must be classified.

## Tasks & Acceptance

**Execution:** each source task starts with its colocated test.

- [x] `src/lib/services/mapbox.ts` (+ test) -- new: shared administrative types, coordinate schema, timeout wrapper, safe failure description -- one definition.
- [x] `src/lib/services/locations.ts`, `cover-search.ts` (+ tests) -- use the shared module; log safe failure causes.
- [x] `src/app/api/v1/maps/static/route.ts` (+ test) -- header timeout and client abort.
- [x] `src/lib/url-policy.ts` (+ test) -- refuse blank coordinates.
- [x] `src/lib/route.ts` (+ test) -- no provider call for transit; replace the "maps transit mode to the mapbox/transit profile" test with uncached (no fetch) and fresh-cache cases.
- [x] `src/lib/api/auth-redirect.ts` (+ test), `use-api-mutation.ts`, `use-location-autocomplete.ts`, `cover-location-search.tsx` (+ tests) -- one redirect mapping.
- [x] `src/components/arrivo/cover-location-search.tsx` (+ test) -- the six cover search matrix rows, including the row height.
- [x] `docs/api-v1.md` -- state the tile time limit.
- [x] `tests/e2e/feature-map.mjs` -- register both new modules under the features that reach them.
- [x] `_bmad-output/initiative-mobile-api/deferred-work.md` -- append `completed:` or `disposition:` under every epic 8 entry.

**Acceptance Criteria:**

- Given the production build, when `trip-cover-overflow`, `create-trip` and `day-planning` scenarios run, then they pass without step changes.
- Given the sweep is complete, when `deferred-work.md` is read, then every finding sourced from stories 8.1–8.6 has a dated completion or disposition with evidence.

## Implementation Notes

- `mapbox.ts` exports the shared types as `ADMINISTRATIVE_LOCATION_TYPES`; `describeProviderFailure` also names Unsplash causes, and `ProviderResponseError` marks the failures this code detects itself.
- Failure log lines: `[mapbox] Location search failed:`, `[mapbox] Location retrieve failed:`, `[mapbox] Destination lookup failed:`, `[unsplash] Cover search failed:`, each with one cause. A route that answers 500 still also logs the unchanged `errorResponse` line.
- A destination lookup whose retrieve returns unusable coordinates now logs `unexpected response`; it still resolves null. No suggestions logs nothing.
- A client abort of a tile request before the headers arrive takes the existing 502 path and logs `client disconnected`.
- `use-api-mutation.test.tsx` and `use-location-autocomplete.test.tsx` needed no edit: their existing redirect cases cover the shared mapping.
- The Design Notes call the `app-activity` drawer flake unreproduced. It occurred in this story's runs and was fixed after review at the user's request: the step loads the Reservations tab afresh, because the page can reload after a tab click that follows an expense save.

## Plan Change Log

## Review Triage Log

| Finding | Claim | Verdict | Route | Evidence |
| --- | --- | --- | --- | --- |
| blind-1 | auth-redirect mapping demotes it from the full suite | false | reject | It already matches FEATURE_MAP through `src/lib/api/**` entries; it resolves to 11 tags, a superset of the 9 for `use-api-mutation.ts`. |
| blind-2 | Fresh cached transit row is unreachable in production | low | reject | Only the Directions success path writes the cache, but the frozen matrix decides that a fresh cached row is still returned. |
| blind-3 | Routing docs do not say uncached transit is unavailable | low | patch | `docs/api-v1.md` says unavailable when the provider cannot supply a route, without saying it never can for transit. |
| blind-4a | Routing provider failures are still silent | medium | defer D1 | `src/lib/route.ts` returns `unavailable` with no log; predates this change and the matrix scopes logging to location and cover search. |
| blind-4b | Tile route missing token logs only the error name | low | defer D2 | The plain `Error` reaches `errorResponse`, which logs the name only; predates this change. |
| blind-5 | Trip creation logs a failed cover search twice, with the full error | low | defer D3 | `trip-cover-generation.ts` already logged the whole error before this change. |
| blind-6 | Non-JSON error body loses the HTTP status | low | reject | The SDK parses JSON before building `MapboxError`; the log still names a cause category, and a fix needs a fetch wrapper. |
| blind-7 | Malformed success body logs `request failed` | low | reject | Needs a provider contract break; a fix adds shape guards. |
| blind-8 | Client disconnect logged as `network error` | low | patch | The new client signal rejects the fetch and takes that label. |
| blind-9 | Stalled tile body is unbounded while the client stays | low | reject | The matrix bounds response headers only, and `docs/api-v1.md` states the body has no limit. |
| blind-10 | Any edit, including a trailing space, discards a pending pick and its redirect | low | reject | The matrix says typing supersedes a pick and only the latest request redirects. |
| blind-11 | Editing back to the active query leaves stale suggestions | low | defer D4 | The effect's `activeLocation` early return predates this change. |
| blind-12 | Escape does not cancel a pending search | low | reject | Predates this change, needs a narrow timing window, and a fix adds state. |
| blind-13a | Cover search input is under 44px | low | defer D5 | 8px vertical padding on 0.875rem text, unchanged by this diff. |
| blind-13b | Row height test checks classes only | low | reject | `min-h-11` is a fixed 2.75rem; a layout assertion needs a new E2E. |
| blind-14 | Consolidation is partial and `mapbox.ts` serves Unsplash | low | reject | The Unsplash timeout is another provider's; moving the shared error type has no named harm today. |
| blind-15 | Keyless setups now log `not configured` per call | false | reject | The frozen matrix requires one line for a missing key. |
| blind-16 | No feature file change for picker behavior | low | reject | Race fixes leave the flow unchanged and are covered by component tests. |
| gap-1 | No test for a failing search superseded by a pick | low | patch | Pre-verified: reverting the catch guard fails no test. |
| gap-2 | Non-JSON error body loses the HTTP status | low | reject | Same as blind-6. |
| gap-3 | Client disconnect logged as `network error` | low | patch | Same defect as blind-8. |
| edge-1 | Stale suggestions after editing back to the active query | low | defer D4 | Same as blind-11. |
| edge-2 | Unmounted picker still applies a late retrieve | false | reject | A state update on an unmounted component does nothing, and a redirect after a lost session is correct. |
| edge-3 | Non-JSON error body loses the HTTP status | low | reject | Same as blind-6. |
| edge-4 | Missing arrays in a 2xx body log `request failed` | low | reject | Same as blind-7. |
| edge-5 | Suggestion without `mapbox_id` resolves null unlogged | low | reject | Needs a provider contract break; a fix adds a branch. |
| edge-6 | Client cancellation logged as a network error | low | patch | Same defect as blind-8. |
| edge-7 | Wrapped suggestion labels lost vertical padding | low | patch | The inline padding was removed and only `px-2.5` replaced it. |
| intent-1 | Typing also supersedes a pending retrieve | false | reject | The matrix requires it. |
| intent-2 | Only one test isolates pick order | low | reject | That one test does cover pick order. |
| intent-3 | Row height asserted by class | low | reject | Same as blind-13b. |
| intent-4 | No ledger record for undersized rows | false | reject | The acceptance criterion covers ledger findings; this one has no entry and is fixed here. |
| intent-5 | Routing failures unlogged | medium | defer D1 | Same as blind-4a. |
| intent-6 | Tile body unbounded | low | reject | Same as blind-9. |
| intent-7 | No test that the server aborts `request.signal` on disconnect | maybe-false | reject | Settled by disconnecting a real client; if false the stream behaves as before, which is low. |
| intent-8 | Disconnect logged at error level | low | patch | Same defect as blind-8; the level stays, the label changes. |
| intent-9 | No cover write test for a blank coordinate | low | reject | The write path calls the tested predicate. |
| intent-10 | Transit entry marked completed though still unavailable | false | reject | The intent forbids another profile, and the note limits completion to the wasted call. |
| intent-11 | Trip cover generation builds its own tile URL | low | reject | Not a ledger finding; sharing it adds a new export for a different timeout. |
| intent-12 | App activity drawer fix left unapplied | medium | defer D6 | Observed once in this story's run; the step predates this change. |
| intent-13 | Who deferred `route_cache` pruning is not shown | false | reject | The frozen boundaries record the 2026-11-29 decision. |
| intent-14 | Run results cannot be verified from the diff | false | reject | The plan's Build-validator result records the runs, and no PASS is claimed. |
| intent-15 | Observable behavior changes despite unchanged contracts | false | reject | Both changes are matrix rows and keep paths, shapes and codes. |

## Design Notes

Planned dispositions without code: `route_cache` pruning is deferred by decision; the transit entry is closed for the wasted call only, with transit routing still unavailable; the 8.1 "guard the cover typeahead" entry is covered by the four 8.5 entries; query cap and linked-event conflicts are already completed; the `app-activity` drawer and `template-reuse` E2E flakes are retained as unreproduced test-only findings.

## Verification

**Commands:**

- `npx vitest run` on the touched test files -- expected: pass
- `build-validator` -- expected: lint, TypeScript, build, coverage and affected E2E pass

**Build-validator result:** No PASS marker recorded (2026-11-29). Lint, TypeScript, build and coverage were rerun one at a time after the review patches. Affected E2E was not rerun after them: the last run was stopped for low memory and a restart awaits the user.

- Lint: PASS (0 errors, 7 warnings).
- TypeScript: PASS. An earlier run concurrent with the build failed with four TS6053 errors on `.next-validate/types` files the build was rewriting.
- Production build: PASS.
- Coverage: PASS, 8,851 tests; lines 98.43%, functions 97.93%, branches 94.71%.
- Affected E2E (before the review patches): FAIL, 926 passed and 1 failed (`app-activity` "Budget and reservation edits share one private Activity summary", the deferred drawer-reset finding); it passed alone. `trip-cover-overflow`, `create-trip` and `day-planning` passed in that run without step changes. A second affected run, started to get a clean result, is invalid: after 416 passes, Chromium targets and Playwright workers crashed (exit code 3221225794), 511 scenarios failed from that point, and the system reported the command stopped for low memory.
- After the `app-activity` step fix: `@feat:app-activity` passed six times in a row (32/32 each), with the same step plus temporary logging. The complete affected run has not been repeated.
- Affected E2E on the committed code (2026-11-29, `1d9fe51e`): PASS, 927 passed, 0 failed, 4 workers. Scope was computed from the whole story diff since `ddd57a3f` (15 features). This supersedes the earlier E2E results above. No validator fingerprint marker was recorded.
