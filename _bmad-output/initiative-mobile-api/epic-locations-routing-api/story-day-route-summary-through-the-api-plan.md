---
title: "Day route summary through the API"
type: "feature"
ticket: "2"
created: "2026-11-28"
status: "built"
baseline_revision: "2591c07d2f8ad1c4c05c840707e2c1203eabeda8"
route: "full"
route_source: "auto"
risk: "high"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Day route summaries use the legacy routing endpoint. Mobile and web clients need the same versioned query and predictable errors.

**Approach:** Add `POST /api/v1/trips/:tripId/routing/day-summary` and migrate the browser hook to the shared API client.

## Boundaries & Constraints

Story branch `story/8-2-day-route-summary`, PR base `feature/api-v1`. Keep the events array and existing transit options. This read-only query rejects idempotency keys. Preserve the legacy handlers and client through cleanup. Reuse the routing cache, in-flight deduplication and provider fallback.

## I/O & Edge-Case Matrix

| Input | Result |
| --- | --- |
| Authorized viewer, valid body | 200 with existing `DayRouteSummary` and no-store |
| Provider unavailable | 200 with `status: "unavailable"` |
| Foreign or missing event UUID | 404 with v1 error envelope |
| Malformed body, malformed event ID, invalid options, over 100 events or idempotency header | 400 with v1 error envelope |
| Routing rate budget exhausted | 429 with retry guidance |

</frozen-after-approval>

## Code Map

- `src/lib/api/route.ts` handles actor authentication, CSRF, API budget, replay rejection and responses. Zod errors ordinarily become 422. Adapt routing body parsing at this endpoint to preserve 400.
- `src/lib/services/trip-access.ts` provides `requireTripRole` and `TripNotFoundError`. `src/lib/route-request.ts` already performs a trip-scoped event membership query.
- `src/lib/route.ts#getDayRouteSummary` owns hop concurrency, route caching, deduplication and provider fallbacks.
- `src/components/arrivo/use-day-route-summary.ts` owns key-based fetch deduplication, stale-result protection and unavailable fallback.

## Tasks & Acceptance

- [x] Tests first. Add `src/lib/api/contract/routing.test.ts` for a full event payload, empty and maximum-sized arrays, over-limit arrays, UUIDs, transit modes and omitted/null/zero thresholds. Add `src/app/api/v1/trips/[tripId]/routing/day-summary/route.test.ts` for all matrix rows and denied trip access, asserting ownership before routing and unrelated DB failures stay 500. Update `src/lib/route-request.test.ts` for typed membership mismatch.
- [x] Add `src/lib/api/contract/routing.ts` with client-safe schema and `DayRouteSummary` result. Preserve full event objects, validate IDs before SQL and normalize omitted threshold to null. Add the v1 route with endpoint-local 400 mapping, viewer access and `mapboxRouting` budget. Type membership mismatch in `src/lib/route-request.ts`, preserving the legacy message, and translate only that error to v1 404.
- [x] Update mocks first in `src/components/arrivo/use-day-route-summary.test.ts`, `src/components/arrivo/day-card-body.test.tsx` and `src/components/arrivo/day-card.test.tsx`. Assert v1 contract, trip, events and threshold with no idempotency input. Keep existing stale response, reorder and coordinate checks. Migrate the hook to `api()` and retain its guards and lifecycle.
- [x] Update `tests/e2e/features/day-route-strip.feature` and `tests/e2e/steps/day-route-strip.steps.ts` to watch for the v1 POST before the located-events scenario first navigates to the itinerary. Check its response and the absence of an idempotency header. Run the existing slow POST scenario in `tests/e2e/features/map-tab.feature`. Register `src/app/api/v1/trips/*/routing/**`, the contract and the hook for both features in `tests/e2e/feature-map.mjs`.
- [x] Document the route, payload, response and errors in `docs/api-v1.md`. Add the `mapboxRouting` row at 120 requests/minute per user.

**Acceptance**

- Given an itinerary with located events, when the browser loads its route strip, then it fetches a route summary through the versioned endpoint and renders it on the production build.
- Given delayed route requests, when a user selects View in Itinerary from the map, then late responses leave the itinerary tab and focused event in the URL.

## Implementation Notes

- The endpoint reuses the routing engine. The provider has no public-transit Directions profile, so Transit mode can return unavailable even when every event has coordinates.
- Production tests verify the rendered response, exact event focus across a held v1 response, and membership checks against stored events.

## Plan Change Log

## Review Triage Log

| Lens | Finding | Verdict | Evidence and disposition |
| --- | --- | --- | --- |
| Blind | Visible strip can still be loading | medium | The visibility assertion also matches the loading state. Patch the scenario to compare the rendered result with the response. |
| Blind | Map delay can pass before a summary response | medium | The tracker waits for request release and checks any focus value. Patch the scenario to observe the v1 response and preserve the exact location. |
| Blind | Explicit null coordinates return 400 | low | The existing TripEvent contract models unlocated coordinates as absent. The legacy parser accepted arbitrary event properties, including null. Preserve the documented v1 TripEvent shape established by the plan. |
| Blind | Out-of-range coordinates pass validation | low | Both routing entry points pass finite coordinates to the same engine. Range validation would change the input policy for posted event snapshots. |
| Blind | Malformed trip ID returns undocumented 422 | low | The shared v1 request validation section documents 422 for schema failures. Clarify which validation applies to the routing path and which applies to its body. |
| Blind | Membership tests mock the database | medium | The targeted route tests inject the membership error and the helper tests supply matching IDs. Patch with a production HTTP scenario for an actual foreign event and a missing event ID. |
| Blind | Loading appears in the shared result type | low | The existing DayRouteSummary type includes loading for UI state. The engine only returns ready and unavailable. Keep the shared result type specified by the plan. |
| Edge cases | Out-of-range coordinates can reach the provider | low | The existing engine accepts finite coordinates and applies its normal unavailable fallback. A range policy is beyond this migration. |
| Edge cases | Route-strip scenario can pass on loading or wrong summary | medium | The visibility assertion does not inspect the rendered status or totals. Patch with an assertion tied to the observed response. |
| Verification gaps | Stored-event membership predicate unverified | medium | The unit tests stub the database result or membership error. Patch with a real cross-trip HTTP request. |
| Verification gaps | Map navigation unverified after v1 response | medium | The original tracker waits for route.continue and can finish before the response. Patch with explicit response synchronization and exact focus checks. |
| Intent alignment | V1 request parsing is tighter than the legacy parser | low | The shared contract validates the required TripEvent fields before the query. Legacy validation is preserved for its own handler. The plan requires UUID and typed routing options at the v1 boundary. |
| Intent alignment | No mobile call-site or bearer integration changes | false | The story creates the versioned endpoint for mobile clients and expressly migrates the browser hook. Existing v1 authentication is reused. |
## Verification

- Targeted Vitest passed 228 tests. The API reference and feature-map rerun after review passed 26 tests.
- Scoped production E2E passed all 18 day-route-strip and map-tab tests after review.
- **Build-validator result:** Lint, TypeScript and production build passed. Coverage passed with 8,620 tests, 98.43% lines, 97.85% functions and 94.59% branches. Affected E2E passed all 893 tests.
