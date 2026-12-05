---
title: "Read activity and set retention through the API"
type: "feature"
ticket: "4"
created: "2026-12-04"
status: "built"
baseline_revision: "56378546d729b3d9a8a522ada51510121e6875c8"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent">

## Intent

Move Activity filtering, paging, and refresh to `GET /api/v1/admin/activity` and retention settings to `GET /api/v1/admin/activity/retention` and `PUT /api/v1/admin/activity/retention` so web and mobile callers can use the same API.

## Boundaries & Constraints

- Branch `story/11-4-admin-activity`, PR base `feature/api-v1`. Verify target before opening a PR.
- Preserve server-rendered first load, page-level concealment, existing UI and accessibility, browser deep links, and privacy-safe summaries. Keep scheduled maintenance on retention save. API-only maintenance and schema changes are outside this story.

## I/O & Edge-Case Matrix

| Request or state | Expected result |
| --- | --- |
| Activity GET with optional `actorId`, `type`, ISO `from`/`to`, and cursor | Existing `ActivityPage` fields, inclusive overlap, newest first, 20 rows, opaque next cursor and up to 200 actor options |
| Malformed filter or cursor | 422 `validation_failed`; valid instants forming an inverted range retain the empty page with `invalidRange` |
| Retention GET | `days`, `expired`, `checkedAt` |
| Retention PUT with `days` and `expectedDays` | JSON with both values in 30, 90, 180, 365; 200 with committed `days`; invalid input 422 |
| Signed-out, non-admin, or revoked store authority | 401 when signed out, 403 `forbidden` for role denial |
| Stale retention PUT or failed store operation | 409 `conflict` with `stale: true` for a mismatch; 503 `activity_unavailable` on store failure |
| Successful retention PUT | Schedule maintenance even on a no-op; record one safe change event only after a changed commit; best-effort path revalidation |

</frozen-after-approval>

## Code Map

- `src/lib/activity-queries.ts` owns safe projections, range behavior, and keyset order. Reuse cursor decode/encode in the server service to reject malformed or noncanonical cursors while preserving SSR behavior.
- `src/lib/activity-retention.ts` owns retention values and locked compare-and-save. Follow `src/lib/services/admin-security.ts` for translating store outcomes and isolating revalidation failures.
- `src/lib/api/contract/admin.ts` uses the endpoint body schema for GET query fields. Route handlers use `apiRoute` with `admin: true` and require JSON for PUT. Keep expected-value concurrency and existing security-policy replay conventions.
- `src/components/arrivo/app-activity-viewer.tsx` keeps its request ordering, retry, focus, and `actor` URL key. `activity-retention-settings.tsx` keeps its stale refresh and selection, warnings, and confirmation behavior.

## Tasks & Acceptance

**Execution**

- [x] Tests first. Update `src/lib/api/contract/admin.test.ts` for query and retention input validation. Add `src/lib/services/admin-activity.test.ts` and `src/app/api/v1/admin/activity/route.test.ts` and `activity/retention/route.test.ts` for the matrix, including paging passthrough, store denial, and maintenance on changed and unchanged success only.
- [x] Update colocated `app-activity-viewer.test.tsx` and `activity-retention-settings.test.tsx` for API calls, failure handling, refresh, and existing UI regressions.
- [x] Read installed Next.js 16 route-handler and revalidation guides. Add `src/lib/services/admin-activity.ts`, contracts in `src/lib/api/contract/admin.ts`, and matching `route.ts` files. Move read/save behavior and retire `src/app/(app)/admin/activity/actions.ts` and its test after switching both components to `api()`.
- [x] Update `tests/e2e/steps/app-activity.steps.ts` and `activity-retention.steps.ts` to match exact API methods and paths for waits and failure intercepts, including a GET 403 for demotion. Keep unrelated action waits. Extend `tests/e2e/features/api-admin.feature` and `tests/e2e/steps/api-admin.steps.ts` with a filtered read that follows a returned cursor, retention save/stale, and member denial, using scenario-owned fixtures.
- [x] Register new service and endpoints for `app-activity`, `activity-retention`, and `api-admin` in `tests/e2e/feature-map.mjs`. Document all three methods in `docs/api-v1.md`, including inputs, failures, and replay behavior.

**Acceptance Criteria**

- Given existing Activity history, when an admin filters, pages, refreshes, or reloads, then the viewer keeps results, links, focus, and recovery behavior covered by `app-activity.feature`.
- Given an admin changes retention, when saving succeeds or loses a concurrency race, then reload shows committed policy and the client handles stale data as covered by unit/API tests and `activity-retention.feature`.

## Implementation Notes

- Initial Activity load uses the existing server reader. Filter changes, paging and refresh use the API. The server normalizes parseable timestamps and previously tolerated cursors for browser reads.
- Retention uses the existing locked compare-and-save and request deadline guard. A changed commit records one safe event, and each successful store save schedules maintenance.
- The routes use the existing same-origin session guard. Native bearer authentication is part of the unified sessions milestone.

## Plan Change Log

## Review Triage Log

- Blind, deadline — high / patch. The browser client times out before an unguarded retention lock wait necessarily ends, allowing a later commit and cleanup.
- Blind, deep links — medium / patch. The server reader tolerates malformed cursors and parseable legacy dates that the HTTP contract rejects on refresh.
- Blind, generic 403 — low / rejected. Requests made by this same-origin viewer include the required metadata. Concealing cached Activity when MFA enrollment blocks access is appropriate.
- Blind, follow-up read latency — false. The removed action path already refreshed after a thrown save, and an in-flight write can leave the client unsure of the committed policy.
- Blind, session version under lock — medium / defer. This role-only store check predates the HTTP migration. The request guard checks current session validity before the transaction.
- Blind, route composition — low / patch. Mocked service tests exercise mappings and route tests exercise transport separately. Assert the failure responses through the real route and service.
- Blind, cumulative date filtering — medium / patch. Exercise both date bounds against stored events through GET.
- Blind, private event fields — medium / patch. Verify the HTTP response excludes stored target IDs.
- Blind, affected feature dependencies — low / patch. The feature map needs the newly reused contract and fixtures.
- Blind, contract reference detail — low / patch. State the event summary fields and supported event types.
- Verification, upper date bound — medium / patch. API paging previously had no range filter and the browser boundary scenario landed directly on SSR.
- Verification, malformed cursor — medium / patch. Refresh resent the raw token provided by the server.
- Edge, malformed deep-link inputs — medium / patch. Normalize tolerated inputs for browser reads. Invalid actor and unreadable date filters remain invalid by contract.
- Edge, deadline — high / patch. Use the existing transaction request guard.
- Edge, fractional instants — medium / patch. Bound wire precision to milliseconds to match query comparisons.
- Edge, duplicate query keys — low / patch. Record the common 400 rejection separately from schema validation.
- Intent, initial load — false as a gap. The accepted intent preserves server-side rendering and moves subsequent reads to HTTP.
- Intent, native authentication — deferred by API initiative. This story reuses existing session and request guards and supplies the endpoint contracts for future native callers.
- Intent, malformed cursor — medium / patch. Normalize tolerated tokens and exercise SSR followed by refresh.

## Verification

- Run targeted Vitest for the six colocated test files, `src/lib/api/api-reference.test.ts`, and `scripts/feature-map.test.mjs`.
- Run affected Playwright checks on the production build, including `app-activity.feature`, `activity-retention.feature`, and `api-admin.feature`.
- **Build-validator result** PASS. ESLint, TypeScript, and production build passed. Vitest passed 9,200 tests with 98.52% line, 98.03% function, and 94.98% branch coverage. Affected Playwright passed 996 tests, including Activity, Activity retention, and Admin API.
