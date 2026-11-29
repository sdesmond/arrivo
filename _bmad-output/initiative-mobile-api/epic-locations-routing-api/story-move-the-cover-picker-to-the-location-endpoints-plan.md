---
title: "Move the cover picker to the location endpoints"
type: "refactor"
ticket: 5
created: "2026-11-29"
status: "built"
baseline_revision: "928f26a49227e67891ef0ecad2da22a3b426bb50"
route: "full"
route_source: "auto"
risk: "low"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Cover search still calls the last three location server actions after story 8.1 shipped versioned endpoints.

**Approach:** Use the existing location GET endpoints, colocate their three response types in the locations contract, and delete the retired actions and their feature mappings.

## Boundaries & Constraints

**Always:** Preserve debounce, keyboard selection, session token behavior, search failure toast, and photo fallback when retrieve fails. Story branch `story/8-5-cover-picker`, PR base `feature/api-v1`.

**Never:** Change endpoint schemas, service behavior, map proxy, cover save behavior, or UI layout.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Destination picked | Search Paris then choose its option | Both GETs share a session token. Retrieved center enables map tile. Next search uses a fresh token. | Existing search toast and retrieve fallback |
| Search changes mid-request | Earlier response arrives after input changes | Stale search response is ignored | Existing effect cleanup |

</frozen-after-approval>

## Code Map

- `src/components/arrivo/cover-location-search.tsx` owns the combobox and both legacy calls. `cover-image-picker-search-tab.tsx` consumes its selected location. Follow the typed `api(endpoint, { body })` calls in `use-location-autocomplete.ts`.
- `src/lib/api/contract/locations.ts` defines both GETs. `src/lib/services/locations.ts` provides their existing behavior and Paris stub. `src/data/types.ts` currently holds the location response types.
- `src/app/(app)/trips/actions.ts` contains only the obsolete wrappers. Existing location route and service tests cover the surviving implementation.

## Tasks & Acceptance

**Execution:**

- [x] First update `src/components/arrivo/cover-location-search.test.tsx` and `cover-image-picker-search-tab.test.tsx` to use API response envelopes. Assert destination mode, shared token on retrieve, rotation, stale search, failures, and map tile selection with retrieved center.
- [x] Add a scenario to `tests/e2e/features/trip-cover-overflow.feature` and steps in `tests/e2e/steps/trip-cover-overflow.steps.ts`. Use a scenario-owned trip without Paris coordinates. Arm GET waiters before typing and selecting the option. Intercept only the existing static image route with the PNG fixture. Choose the named Paris map tile, await cover PUT, reload, and check the cover URL for longitude 2.3488 and latitude 48.8534.
- [x] In `cover-location-search.tsx`, consume the search and retrieve envelopes from the existing client. Narrow destination suggestions using `placeName`. Preserve current UI state and handlers.
- [x] Move `LocationSuggestion`, `LocationLookupSuggestion`, and `RetrievedLocation` from `src/data/types.ts` into `src/lib/api/contract/locations.ts` as API response types. Repoint type imports in `src/lib/services/locations.ts` and the Arrivo modules `use-location-autocomplete.ts`, `location-lookup-input.tsx`, `new-trip-dialog.tsx`, `trip-edit-destination.tsx`, `reservation-details-fields.tsx`, `reservation-field-dialog.tsx`, and `cover-location-search.tsx`. Update matching colocated tests for the endpoint response, typed fixtures, or typed callback assertions, including `src/lib/api/contract/locations.test.ts` and `src/lib/services/locations.test.ts`.
- [x] Delete `src/app/(app)/trips/actions.ts` and `actions.test.ts`. Remove dead entries in `tests/e2e/feature-map.mjs` and verify cover picker and location endpoint mappings still select the cover feature.

**Acceptance Criteria:**

- Given an existing trip, when a user searches Paris and applies its map tile, then both location GETs succeed and the Paris map cover persists after reload.
- Given the retired wrappers, when the server-action modules under `src` are inspected, then none calls Mapbox search or retrieve.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Lens | Finding | Verdict | Route and evidence |
| --- | --- | --- | --- |
| Blind Hunter | Auth redirects lost | medium | Patched. Both API catches preserve sign-in and MFA enrollment redirects with four regression tests. |
| Blind Hunter | Selected label can trigger another suggest | low | Deferred. Both versions update the input before retrieve settles. |
| Blind Hunter | An earlier retrieve can replace a later selection | medium | Deferred. Neither transport guards a pending selection against later selections. |
| Blind Hunter | Token rotates only after successful retrieve | low | Deferred. Both versions rotate after retrieve succeeds. |
| Blind Hunter | Verification results still pending in plan | low | Review rejected the plan edit as a code finding. Results are recorded during completion. |
| Edge Case Hunter | Blank provider label appears as a selectable suggestion | low | Deferred. The service already returns this shape and the old picker also exposed it. |
| Edge Case Hunter | Earlier retrieve can overwrite a later selection | medium | Deferred with the matching Blind Hunter finding. |
| Intent Alignment | Removed explicit empty provider response assertion | low | Patched. Existing service tests now assert the empty response. |

Verification Gap Reviewer found no gaps. Intent Alignment found no material divergence.

## Verification

- Run targeted Vitest for the named components and hook, locations contract/service/routes, and `scripts/feature-map.test.mjs`.
- Run targeted Playwright for `@feat:trip-cover-overflow` before broad validation.
- Targeted results — 254 Vitest tests passed before review and 85 updated tests passed after review. All 8 cover-overflow Playwright scenarios passed, including the Paris map cover reload.
- **Build-validator result:** Lint, TypeScript, and production build passed. Coverage passed with 8,719 tests, 98.4% lines, 97.86% functions, and 94.66% branches. Affected E2E selected the full suite after a shared map entry was removed. 1,367 passed and the packing-template reuse scenario timed out waiting for the checklist. Its isolated retry passed. No validator pass marker was recorded.
