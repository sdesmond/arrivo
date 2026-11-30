---
title: "Safe provider failure logs and cover search fixes (epic 8 deferred D2–D6)"
type: "bugfix"
ticket: ""
created: "2026-11-30"
status: "built"
baseline_revision: "9aad5a9ae51bb170172249fdb2189cd132665730"
route: "full"
route_source: "auto"
risk: "low"
review: "thorough"
review_source: "auto"
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
context: [_bmad-output/initiative-mobile-api/AGENTS.md]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Three Mapbox and cover failure paths log too little or too much. Directions lookups (D2) fail silently. The static tile route (D3) logs only the bare error name for a missing token. Trip cover generation (D4) logs the whole error, and a fetch error can carry the tokenized URL. The cover location search also leaves the previous text's suggestions open when the input returns to the active location's query (D5), and its input is under the 44px target (D6). All five come from the story 8.7 deferred-work entries, grouped by the 2026-11-29 split.

**Approach:** Each provider path logs one prefixed line with a short, fixed cause: `not configured`, `HTTP <status>`, `timed out`, `unexpected response` or `request failed`. It never logs a URL, token, coordinate or `error.message`. The search clears its suggestions when an edit lands on the active query, and the input gets a 44px minimum height.

## Boundaries & Constraints

**Branch workflow:** Base branch: feature/api-v1. Build each story on its own branch created from the latest feature/api-v1; open its PR with feature/api-v1 as the base/target. Do not build or commit stories directly on feature/api-v1, and do not target main. After opening the PR, switch back to feature/api-v1; before creating the next story branch, pull the latest feature/api-v1. Story branch: `fix/epic-8-logging-cover-search`, created from the latest `feature/api-v1` before the first code change; PR base `feature/api-v1`.

**Always:**
- Tests first for every runtime change; colocated tests only.
- Return values, HTTP status codes and response bodies stay exactly as they are; only log lines change.
- Add a `completed:` line to each of the five story 8.7 entries and to the D2–D6 split entry in `deferred-work.md`.

**Never:**
- Log a URL, access token, coordinate, destination name or `error.message`/`cause`.
- Touch D7, the API-only maintenance entry, routing results, cache behaviour or any `/api/v1` contract.
- Add log-capture E2E harness; edit `CHANGELOG.md`; auto-run the full E2E suite; commit/push without authorization.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Directions, no token | Uncached walk/drive hop, `MAPBOX_ACCESS_TOKEN` unset | `unavailable` | `[maps] Directions lookup failed: not configured`, at most once per process |
| Directions, provider fails | Non-OK status / timeout / no routes or bad JSON / other throw | `unavailable` | One line each: `HTTP <status>` / `timed out` / `unexpected response` / `request failed` |
| Directions, transit miss | Uncached transit hop | `unavailable` | No log (expected, not a failure) |
| Static tile, no token | Authenticated GET, token unset | 500 `server_error` as today, no fetch | `[maps] Map tile request failed: not configured` before the existing `[api]` line |
| Trip cover, map type | Tile fetch non-OK / timeout / token unset / storage or DB throw | Returns `null` as today | `[covers] Trip cover failed:` with `HTTP <status>` / `timed out` / `not configured` / `request failed`; no fetch when no token |
| Cover search, return to active query | Active "Paris", type "Pari" (list opens), type "Paris" | List closes, no search request | — |
| Cover search input | Rendered | Input box ≥ 44px tall | — |

</frozen-after-approval>

## Code Map

- `src/lib/route.ts:58-145` -- `getRouteDistanceTime`. Silent `unavailable` returns at `:98` (no token), `:106` (non-OK), `:112` (no routes) and the `catch` at `:142` (timeout is a `DOMException` named `TimeoutError` from `AbortSignal.timeout`; DB errors land here too → `request failed`). The transit return at `:93` stays silent.
- `src/lib/services/mapbox.ts:19,35` -- `PROVIDER_TIMED_OUT` and `describeProviderFailure` define the cause vocabulary. Reuse the `PROVIDER_TIMED_OUT` constant. `describeProviderFailure` needs its own controller signal, so use it only where it fits naturally. Do not modify it.
- `src/app/api/v1/maps/static/route.ts:60-61` -- throws a plain `Error` when no token is set, and `errorResponse` (`src/lib/api/errors.ts:60-62`) logs only its name. `fetchTile`'s `[maps] Map tile request failed:` line at `:37` is the prefix to reuse.
- `src/lib/services/trip-cover-generation.ts:56-76` -- map branch builds the tile URL even with an empty token (`:58`), throws `Error("Mapbox tile fetch failed: <status>")` at `:61`, and the catch at `:75` logs the whole error. Photo branch failures already log a safe `[unsplash]` line inside `searchCoverImages`; the new catch line still names a cause, `request failed`.
- `src/lib/services/trips.ts:279` -- `Cover image save failed:` logs a DB error from the row update. Out of scope; do not change.
- `src/components/arrivo/cover-location-search.tsx:54-88,119-127,190-200` -- the effect returns early at `:57` for the active query and leaves `suggestions` set. Clear them in `handleInputChange`, as is already done for short input, so the effect needs no setState. Input styles are at `:190`.
- Tests to extend: `src/lib/route.test.ts:231-270`, `src/app/api/v1/maps/static/route.test.ts:152`, `src/lib/services/trip-cover-generation.test.ts:128-134` (currently asserts `expect.any(Error)`), `src/components/arrivo/cover-location-search.test.tsx:126,506`.
- `tests/e2e/feature-map.mjs:812,1103` -- `cover-*.tsx` is already mapped; `route.ts` and `trip-cover-generation.ts` are mapped. No map change needed.

## Tasks & Acceptance

**Execution:**

- [x] `src/lib/route.test.ts` -- for no token (once across two calls), non-OK (`HTTP 401`), timeout, no routes, `SyntaxError` json, thrown error: assert the exact `[maps] Directions lookup failed:` line and that no argument contains the token or a coordinate. Assert a transit miss and a cache hit log nothing.
- [x] `src/lib/route.ts` -- log the cause at each silent `unavailable` return except transit. Log "not configured" through a module-level once-flag, with a test-only reset export if the test needs one.
- [x] `src/app/api/v1/maps/static/route.test.ts` -- the no-token case asserts the `[maps] Map tile request failed: not configured` line and still returns 500 with no fetch.
- [x] `src/app/api/v1/maps/static/route.ts` -- log that line before the existing throw.
- [x] `src/lib/services/trip-cover-generation.test.ts` -- replace the `expect.any(Error)` assertion. Add cases: map tile non-OK, timeout, no token (no fetch, `not configured`), storage `put` throw, and photo search throw. Each asserts one `[covers] Trip cover failed:` line, with the token absent from every argument.
- [x] `src/lib/services/trip-cover-generation.ts` -- skip the fetch when there is no token, and carry the status out of the tile failure (e.g. `ProviderResponseError`). Map the catch to the fixed causes.
- [x] `src/components/arrivo/cover-location-search.test.tsx` -- new case "closes the suggestions when the input returns to the active location's query" (the matrix row). Extend the 44px test to assert the input's min height.
- [x] `src/components/arrivo/cover-location-search.tsx` -- clear suggestions and the highlight in `handleInputChange` when the trimmed value equals `activeLocation.query`. Add `min-h-11` to the input.
- [x] `_bmad-output/initiative-mobile-api/deferred-work.md` -- `completed:` lines as listed in Always.

**Acceptance Criteria:**

- Given a self-hosted instance without a Mapbox token, when an itinerary with uncached walk hops loads repeatedly, then the server log shows `[maps] Directions lookup failed: not configured` once, not once per hop.
- Given any Mapbox failure in these three paths, when the log is read, then no line holds the access token, a URL, or coordinates.
- Given the trip cover picker's search tab, when the user edits the query back to the active location, then no stale suggestion list is selectable.

## Implementation Notes

## Plan Change Log

## Review Triage Log

- 2026-11-30 plan-reviewer: 0 BLOCKING, 2 WARNING. Scope WARNING — once-flag reset export and `ProviderResponseError` named as examples: kept, they make "logged once" testable. Component WARNING — `cover-location-search.tsx` at 248 lines, +~3: kept, JSX is ~90 lines. Architecture, accessibility, test coverage: pass.
- 2026-11-30 build review (blind-hunter, edge-case-hunter, verification-gap, intent-alignment). Verification-gap: no gaps.
  - **low → patch** — `route.ts:136` JSON `null` body: `data.routes` throws TypeError, logged `request failed` not `unexpected response`. Direct correction `data?.routes?.[0]` + test.
  - **low, rejected** — HTTP 401/403/429 logs on every uncached hop with no once-guard. Real, but Design Notes settled per-failure lines; a bad token is operator-visible on purpose and a fix adds module state.
  - **low, rejected** — static tile route logs `not configured` per request. Matrix row mandates it; the `[api]` line already logged per request before this change.
  - **false** — static tile route emits two lines (`[maps]` then `[api]`). Frozen matrix says "before the existing `[api]` line".
  - **low, rejected** — route with missing `distance`/`duration` logs `request failed`. Unlikely; fix adds guards.
  - **low, rejected** — `describeCoverError` maps status-less `ProviderResponseError`/`SyntaxError` to `request failed`, unlike `describeProviderFailure`. Only reached via Unsplash unexpected body, which already logs `[unsplash] … unexpected response` first; fix adds a branch.
  - **low, rejected** — photo path with no Unsplash key logs `[covers] … request failed`. `cover-search.ts:150` logs `[unsplash] … not configured` just before.
  - **low, rejected** — `[covers]` line does not name the provider stage. Preceding `[unsplash]` line identifies photo failures; map is the only other stage.
  - **false** — storage/DB failures logged as `request failed`. Frozen matrix row "storage or DB throw → request failed".
  - **false** — `route.ts` importing server-only `mapbox.ts`. `route.ts` already imports `@/db`; only importers are three `/api/v1` routes; Code Map directs reusing the constant.
  - **false** — case/whitespace variants leave stale suggestions. The effect at `:57` uses the same exact comparison, so a variant searches and gets fresh suggestions, not stale ones.
  - **false** — `activeLocation` changes to equal input while suggestions open. It only changes via `onLocationSelected` after a pick, which already cleared suggestions; edits bump `retrieveRequestRef`, discarding stale retrieves.
  - **low, rejected** — `min-h-11` asserted by class only. jsdom has no layout; styling-only.
  - **low, rejected** — operator-visible log changes undocumented. Goes in the PR description, not code.
  - **low, rejected** — no test for status-less `ProviderResponseError` / non-timeout `DOMException` in `describeCoverError`. Coverage gate passed; falls to the tested `request failed` default.
  - **low, rejected** — `fetchTile` still logs `network error`/`client disconnected`. Pre-existing, already safe (no URL/token), outside matrix.
  - **low, rejected** — photo failure produces `[unsplash]` + `[covers]` lines. Code Map anticipated it; cosmetic.

## Design Notes

"Not configured" is logged once per process because, unlike the other paths, `getRouteDistanceTime` runs for every hop of every itinerary render. Logging it each time would flood a token-less self-hosted log. Provider failures are rare and stay one line each. The `[covers]` prefix matches the existing `[unsplash]`/`[mapbox]`/`[maps]` style.

## Verification

**Commands:**

- `npx vitest run src/lib/route.test.ts src/app/api/v1/maps/static/route.test.ts src/lib/services/trip-cover-generation.test.ts src/components/arrivo/cover-location-search.test.tsx` -- expected: all pass.
- `build-validator` -- expected: lint, TypeScript, build, coverage and affected E2E pass.

**Build-validator result:** 2026-11-30, after the review patch — lint PASS; TypeScript PASS; production build PASS; coverage PASS (539 files, 8883 tests; lines 98.43%, functions 97.87%, branches 94.75%); affected E2E PASS (728 passed; scope `@feat:api`, `create-trip`, `day-route-strip`, `locations-routing`, `schedule-conflict`, `trip-cover-overflow`). Targeted Vitest run of the four test files: 153 passed.
