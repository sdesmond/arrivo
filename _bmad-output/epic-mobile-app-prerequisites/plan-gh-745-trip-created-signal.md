---
title: "Signal trip creation on the creator’s live stream"
type: bugfix
ticket: ""
created: "2026-12-28"
status: built
baseline_revision: "7d508b94e8566cb93a2651b955f4e1e3c5784aaf"
route: full
route_source: auto
risk: medium
review: thorough
review_source: auto
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
context: [AGENTS.md, docs/api-v1.md]
---

<frozen-after-approval>

## Intent

**Problem:** [Arrivo #745](https://github.com/sdesmond/arrivo/issues/745) reports that an app listening on `GET /api/users/me/events` discovers trips created elsewhere only on its next refresh.

**Approach:** Signal the creator’s initial manager membership through the existing personal channel once a new trip commits. Connected clients can then refresh their trip lists.

**Success signal:** An app already listening when the same user creates a trip in a browser receives the new ID on its open stream without reconnecting.

## Boundaries & Constraints

**Always:** Scope delivery to the authenticated creator. Preserve POST response, idempotency, cover handling, cache invalidation and existing stream authentication.

**Never:** Broadcast creation on a trip topic, include trip details, change client behavior or introduce durable delivery.

## I/O & Edge-Case Matrix

| ID | Input or state | Expected publication | Request outcome |
| --- | --- | --- | --- |
| C1 | New trip, with or without cover | One personal `{"type":"membership-changed","tripId":"<canonical UUID>"}` for creator | 200, existing trip response shape |
| C2 | Same idempotency key and payload replayed | Zero additional events | Stored response |
| C3 | Matching trip ID and creation data without key | Zero additional events | Current trip |
| C4 | Existing ID with conflicting data | Silent | 409 |
| C5 | Commit fails after mutation runs | Silent | Original error propagates |
| C6 | Creator has no subscribers | Publish once to empty topic | 200 |

</frozen-after-approval>

## Code Map

- `src/app/api/v1/trips/route.ts` delegates POST to `createTrip`. In `src/lib/membership-writes.ts`, `createTripInTransaction` inserts creator as manager in the trip transaction.
- `src/lib/services/sharing.ts` publishes personal membership changes on invitation acceptance. `src/data/types.ts` defines `LiveSyncEventType.MembershipChanged`. `src/lib/use-dashboard-live-refresh.ts` already refreshes on receipt.
- `src/lib/trip-events.ts` handles per-user fan-out and subscriber errors. `src/app/api/users/me/events/route.ts` subscribes by authenticated user ID.

## Tasks & Acceptance

**Execution:**

- [x] Start in `src/lib/services/trips.test.ts`. Extend `stubCreate` cases for C1–C5. Assert exact recipient, payload and call count with uppercase input ID (use a UUID containing letters), both cover outcomes, and zero trip broadcasts. Simulate commit rejection after running transaction callback as in deletion tests. Assert silence on both retry paths and conflict. Check publisher runs after revalidation. Confirm fresh-create assertion fails first.
- [x] Extend `tests/e2e/features/api-live-updates.feature` and `tests/e2e/steps/api-live-updates.steps.ts`. Use scenario-owned browser login from Background. Wait for bearer user stream heartbeat. From same user’s cookie session, POST a fresh UUID and scenario-unique name via `page.request` using web headers from `tests/e2e/steps/api-create-trip.steps.ts`. Assert 200, register trip cleanup, and retain returned ID apart from seeded trip. Within existing stream timeout, parse complete SSE frames through blank-line boundaries and assert type and returned ID together in one JSON object. Re-read `GET /api/v1/trips` with bearer credentials and verify `trips[].trip.id` includes new ID. Reuse abort and disposal hooks.
- [x] In `tests/e2e/feature-map.mjs`, include `src/lib/services/trips.ts` in `api-live-updates` so service edits select this scenario.
- [x] In `src/lib/services/trips.ts`, call `publishUserEvent(actor.userId, { type: LiveSyncEventType.MembershipChanged, tripId: body.id })` immediately after `revalidatePath("/trips")` inside `if (created && !replayed)`. Reuse existing imports and post-commit guard.
- [x] In `docs/api-v1.md`, document creation as personal membership change and trip-list refresh cue. Check `docs/hoppscotch.md` coverage note. Stream sits outside generated v1 OpenAPI.

**Acceptance Criteria:**

- When another session creates a trip, the creator’s connected bearer session shall receive its ID on the existing user stream.
- While another account is listening, its personal stream shall receive no creation signal for that trip.
- When a connected creator re-reads the trip list after the signal, the list shall include the committed trip.

## Implementation Notes

Both fresh-create tests observed zero publications before the service change. The existing post-commit guard now sends the canonical ID after cover handling and cache invalidation. Hoppscotch excludes streams from its v1 import.

## Plan Change Log

## Review Triage Log

| Lens | Verdict | Evidence and disposition |
| --- | --- | --- |
| Blind hunter, second user | medium | Patch broker isolation coverage. Existing test published to an empty recipient topic, so it could miss fan-out when both topics have subscribers. |
| Blind hunter, premature read | false | C5 runs the mutation and rejects commit, asserting zero publications. C1 checks revalidation before publication. The bearer list read exercises the specified post-response refresh. |
| Blind hunter, cover outcomes | low | Patch service tests for failed cover persistence and concurrent cover selection. Both return a committed trip. |
| Blind hunter, timers | low | Reject. Existing helper races reads against bounded timers. Clearing them adds handling for a short-lived test-only timer with no observed failure. |
| Blind hunter, delivery guarantees | false | Documentation specifies the recipient channel. It makes no promise to queue missed events or replay after disconnect. |
| Blind hunter, client guide | false | Confirmed docs/hoppscotch.md exists and explicitly excludes event streams. |
| Edge cases, deletion during cover generation | false | A later deletion supersedes the committed creation. The signal tells clients to read current access, and the list correctly excludes a deleted trip. Suppressing publication would violate C1. |
| Verification, two active users | medium | Patch the broker test to subscribe both users and check recipient delivery and bystander silence together. Service test checks the sole target and E2E checks authenticated delivery. |
| Verification, fresh key | low | Patch the successful service case to pass an idempotency key and assert one signal before replay. |
| Intent, account isolation | medium | Patch the populated-topic coverage gap identified above. |
| Intent, empty topic | false | Existing unsubscribe test publishes to an empty user topic and the fresh service test asserts exactly one call. |
| Intent, duplicate delivery | false | Service test requires exactly one publication and the broker test checks recipient callback count. The stream scenario checks receipt. |
| Intent, visibility | false | Commit rejection and revalidation order assertions cover publication timing. The bearer GET verifies visibility after receipt. |

## Design Notes

Owner gains access during creation. Reusing the existing access event lets current dashboard listeners refresh. Publishing after cover processing and cache invalidation lets clients read the completed result. The service guard distinguishes actual insertion from a successful retry. The broker already tolerates an empty subscriber set.

## Verification

- Run `npm test -- run src/lib/services/trips.test.ts src/lib/trip-events.test.ts src/lib/use-dashboard-live-refresh.test.ts src/lib/api/api-reference.test.ts src/lib/api/openapi.test.ts`. Expect all green, including subscriber isolation and C6.
- Run `npx vitest run scripts/feature-map.test.mjs`. Confirm affected E2E includes `@feat:api-live-updates` through `build-validator`.
- **Build-validator result:** PASS. ESLint passed. TypeScript passed after the concurrent production build regenerated route types. Next.js production build generated 57/57 pages. Coverage passed with 10,592 tests, 98.64% lines, 98.04% functions and 95.09% branches. Affected Playwright passed 980/980 including @feat:api-live-updates. Review added unit assertions and one broker test during Playwright. Final targeted rerun passed 239 service, broker, client and API tests plus 31 feature-map tests. Lint and TypeScript passed again.
