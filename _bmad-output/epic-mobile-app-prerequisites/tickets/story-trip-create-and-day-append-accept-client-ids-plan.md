---
title: "Trip create and day append accept client ids"
type: feature
ticket: "3"
created: "2026-12-17"
status: built
baseline_revision: "e36f3ccea280cb72d652c89efb37fdef516c84fd"
route: full
route_source: auto
risk: medium
review: self
review_source: auto (no subagents authorized; diff reviewed inline, no findings)
lenses_ran: []
review_loop_iteration: 0
context: ["docs/api-v1.md", "docs/decisions/adr-client-uuids-are-locked-before-the-trip-lock.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E3

**Problem:** `POST /trips` takes a client trip id but mints the day ids, so an offline client cannot name the days it shows before the server answers. `POST /trips/:tripId/days` takes a client id but not the date, so two offline appends can silently land on other dates than the client displayed.

**Approach:** `POST /trips` also accepts `dayIds`, one per day it creates. `POST /trips/:tripId/days` also accepts `date` and refuses with `conflict` unless it is the next date. Both stay idempotent on replay. Neither advertises a capability: `offline-structure-writes` is entry 4.

## Boundaries & Constraints

**Always:** Client ids are locked in the `day:<id>` namespace before any trip lock, as today. A day id held by a trip the caller cannot see is `not_found`; held by a visible trip, or deleted within 30 days, is `conflict`. Requests without `dayIds` or `date` behave as today.

**Never:** No `offline-structure-writes` capability, no `confirmDestructive`/unseen-deletion checks, no day-remove, trip-dates, trip-delete or cover changes (entry 4). No change to the web client's calls.

## I/O & Edge-Case Matrix

| ID  | Scenario                  | Input / State                                                                         | Expected Output / Behavior            | Error Handling                                      |
| --- | ------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------- | --------------------------------------------------- |
| E3  | Create with day ids       | `dayIds` has one id per day the dates produce (one for a dateless trip), in day order | trip created; day N has `dayIds[N-1]` | none                                                |
| E3  | Create replay             | same trip `id`, same body incl. `dayIds`                                              | stored trip returned, no write        | none                                                |
| E3  | Create replay, other ids  | same trip `id`, different `dayIds`                                                    | none                                  | 409 `conflict`                                      |
| E3  | Wrong count               | `dayIds` length differs from the day count, or repeats an id                          | nothing written                       | 422 `validation_failed`                             |
| E3  | Day id taken              | an id already used by another trip, or deleted within 30 days                         | nothing written                       | invisible trip 404 `not_found`; else 409 `conflict` |
| E3  | Append with date          | `date` equals the next date                                                           | day appended, trip end follows        | none                                                |
| E3  | Append wrong date         | `date` is not the next date, or the trip has no dates                                 | nothing written                       | 409 `conflict`                                      |
| E3  | Append replay             | same day `id` and `Idempotency-Key`, or same `id` and `date`                          | stored day returned, no write         | none                                                |
| E3  | Append replay, other date | existing day `id`, `date` differs from its date                                       | none                                  | 409 `conflict`                                      |

</frozen-after-approval>

## Code Map

- `src/lib/api/contract/trips.ts:76` -- `createTrip` body; add `dayIds: z.array(uuidLower).max(45).optional()`, unique.
- `src/lib/api/contract/days.ts:41` -- `addDay` body; add `date` (export `isoDate` from `src/lib/validation-schemas.ts:32` and reuse).
- `src/lib/services/trips.ts:208` -- `createTrip`: `authorize` locks `trip:<id>`; add `day:<id>` locks, day-collision check and `refuseRecentlyDeleted(..., "day", id)` in `mutate`. `isSameTrip` fallback (rows without a creation record) must also compare stored day ids when `dayIds` is sent. `recordCreation` already fingerprints the whole body.
- `src/lib/create-trip-days.ts` -- `buildDayRows`/`buildDatelessDayRow`; keep as is, assign ids at the call site in `trips.ts:263`.
- `src/lib/services/days.ts:151` -- `addDay`: replay branch (existing id) and the `date` check beside `nextCalendarDate`. Reuse `ConflictError`.
- `src/lib/services/client-ids.ts`, `deletion-records.ts` -- `lockClientIds`, `refuseRecentlyDeleted`; do not change.
- `docs/api-v1.md:648,760` -- both sections; `docs/openapi.json` via `npm run api:openapi`.
- `tests/e2e/feature-map.mjs` -- `trips.ts`, `days.ts`, `create-trip-days.ts` already mapped; no entry needed.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/api/contract/trips.test.ts`, `days.test.ts` -- failing cases first: `dayIds` shape (non-UUID, duplicates, over 45), `date` format. `src/lib/validation-schemas.test.ts` needs no new case: `isoDate` is only exported, and its behavior is covered through the schemas.
- [ ] `src/lib/services/trips.test.ts` -- every create matrix row (ids applied in order, replay, other ids 409, wrong count 422, taken/deleted ids, legacy fallback).
- [ ] `src/lib/services/days.test.ts` -- every append matrix row.
- [ ] `src/lib/api/contract/trips.ts`, `days.ts`, `src/lib/validation-schemas.ts` -- add fields; export `isoDate`.
- [ ] `src/lib/services/trips.ts`, `days.ts` -- implement per the matrix.
- [ ] `src/app/api/v1/trips/route.test.ts`, `trips/[tripId]/days/route.test.ts` -- body reaches the service; strict body still rejects unknown keys.
- [ ] `tests/e2e/features/api-trips.feature`, `api-days-events.feature`, `steps/api-create-trip.steps.ts`, `api-days.steps.ts` -- API E2E scenarios for both, replay with same ids and `Idempotency-Key`.
- [ ] `docs/api-v1.md`, `docs/openapi.json` -- document `dayIds` and `date`, the new 409/422 cases; regenerate.

**Acceptance Criteria:**

- E3: WHEN `POST /trips` is replayed with the same ids and `Idempotency-Key`, the system shall leave one trip and the same day ids.
- E3: WHEN `POST /trips/:tripId/days` is replayed with the same id and `Idempotency-Key`, the system shall leave one new day.
- E3: WHEN the appended `date` is not the next date, the system shall answer 409 `conflict` and write nothing.
- E3: WHEN `dayIds` is sent, the created days shall carry those ids in day order.

## Implementation Notes

## Plan Change Log

## Review Triage Log

## Design Notes

`dayIds[N-1]` is day N, so the client derives the list from the dates it already shows. Count mismatch is 422 rather than silently padding, because a short list would give the client days it cannot name. The create replay needs no new record type: the stored fingerprint already covers the body, so other `dayIds` conflict through the existing path. `date` on append is a guard, not a value: the server still computes the date, and refuses when the client's view disagrees.

## Verification

**Commands:**

- `npx vitest run src/lib/api/contract src/lib/services/trips.test.ts src/lib/services/days.test.ts src/app/api/v1/trips` -- expected: pass
- `npm run api:openapi` then `npx vitest run src/lib/api` -- expected: pass, no openapi drift
- `npm run test:e2e:affected` via `build-validator` -- expected: pass

**Build-validator result:** lint PASS; tsc PASS; build PASS; coverage PASS (10419 tests; lines 97.78%, branches 95.09%, functions 97.98%); affected E2E PASS (1056 scenarios, 0 failed).
