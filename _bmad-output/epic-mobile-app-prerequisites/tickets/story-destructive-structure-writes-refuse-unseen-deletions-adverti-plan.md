---
title: "Destructive structure writes refuse unseen deletions; advertise offline-structure-writes"
type: feature
ticket: "4"
created: "2026-12-18"
status: built
baseline_revision: "64403c66ad16166388bd3a539a2b7ddea4ca1212"
route: full
route_source: auto
risk: high
review: thorough
review_source: auto
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
context: ["docs/api-v1.md", "docs/decisions/adr-client-uuids-are-locked-before-the-trip-lock.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E3

**Problem:** An offline client can send `day.remove` or a trip date change from a stale view and delete content it never saw. Cover upload cannot be retried safely. `offline-structure-writes` is not advertised, so the app cannot turn the offline structural ops on (AD-19).

**Approach:** `DELETE /days/:dayId` takes `seenItemIds`; `PATCH /trips/:tripId` takes `days` and `expectRemoved`. Each refuses with 409 `conflict` when the server would delete a day, event, note, checklist or reservation the client did not list. Cover upload takes an optional client `id`, so a retry stores nothing. `meta` then lists `offline-structure-writes`.

## Boundaries & Constraints

**Always:** Requests without the new fields behave as today (web client unchanged). The deletion set is day, event, note, checklist and reservation ids; documents, expenses and checklist items cascade from those and need no ids. `keep-as-unscheduled` events are not deletions. Client day ids are locked in the `day:<id>` namespace before the trip lock.

**Never:** No move-event-between-days (out of scope, #720). No change to the `confirmation` echo path the web client uses. No `Idempotency-Key` on cover upload. No re-dating of surviving days: the date-sync algorithm stays. Entries 5, 6, 9, 10, 11 are separate stories.

## I/O & Edge-Case Matrix

| ID  | Scenario                    | Input / State                                                                                          | Expected Output / Behavior                         | Error Handling                |
| --- | --------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | ----------------------------- |
| E3  | Day remove, all seen        | `seenItemIds` lists every event, note, checklist on the day, `confirmDestructive: true`                | day removed                                        | none                          |
| E3  | Day remove, unseen item     | day holds an item not in `seenItemIds`                                                                 | nothing written                                    | 409 `conflict`                |
| E3  | Day remove, listed gone     | `seenItemIds` names an id no longer on the day                                                         | day removed                                        | none                          |
| E3  | Dates, list matches         | `days` equals the server's resulting `{id,date}` list (added days carry client ids); deletions within `expectRemoved` | dates applied, `days` rows as listed     | none                          |
| E3  | Dates, unseen deletion      | the change would delete a day, event, note, checklist or reservation not in `expectRemoved`            | nothing written                                    | 409 `conflict`                |
| E3  | Dates, list mismatch        | a survivor's id or any date differs from the server's result, or list length differs                   | nothing written                                    | 409 `conflict`                |
| E3  | Dates, id taken             | an added day id belongs to another trip or was deleted within 30 days                                  | nothing written                                    | invisible trip 404; else 409  |
| E3  | Dates, half the pair        | `days` without `expectRemoved`, or the reverse                                                         | nothing written                                    | 422 `validation_failed`       |
| E3  | Dates, no confirmation echo | `days` + `expectRemoved` + `resolution`, no `confirmation`                                             | applied                                            | none                          |
| E3  | Cover upload with id        | multipart `id` and `file`                                                                              | cover replaced                                     | none                          |
| E3  | Cover upload replay         | same `id` and trip                                                                                     | 204, nothing stored                                | none                          |
| E3  | Cover upload id reuse       | same `id`, other trip                                                                                  | nothing stored                                     | 409 `conflict`                |
| E3  | Trip delete replay          | trip already gone                                                                                      | 204 (unchanged)                                    | none                          |
| E3  | Meta                        | `GET /api/v1/meta`                                                                                     | lists `offline-structure-writes`                   | none                          |

</frozen-after-approval>

## Code Map

- `src/data/types.ts:741` -- `ApiCapability`; add `OfflineStructureWrites`. `src/lib/api/contract/meta.ts` `API_META` list; `src/lib/api/response/meta.ts` uses `z.enum(ApiCapability)`, so it needs no edit.
- `src/lib/api/contract/days.ts:58` -- `deleteDay` body; add `seenItemIds: z.array(uuidLower).max(500).optional()`.
- `src/lib/services/days.ts:257` -- `deleteDay`: after collecting `dayEvents`/`dayNotes`/`dayChecklists`, refuse `ConflictError` when any id is not in `seenItemIds`. Do this before the `ConfirmationRequiredError` check.
- `src/lib/api/contract/trips.ts:40` -- `updateTrip` body; add `days: [{id, date}]` (max 45) and `expectRemoved` (max 5000), paired. `src/lib/services/trips.ts:62` -- 422 pairing check; relax the "resolution needs confirmation" rule when `days` is present; lock added ids (`lockClientIds`, `refuseRecentlyDeleted(..., "day", id)`).
- `src/lib/services/trip-date-change.ts:231` -- `applyTripDateChange`: take `days`/`expectRemoved`; compare list to `desiredDayRows`/survivors, build removed set from `removedDays` + `summarizeRemovedDayContent` (events only under `delete-events`, reservations likewise, notes, checklists); insert added rows with client ids. Skip the `stableStringify` confirmation compare when `days` is present.
- `src/lib/api/contract/covers.ts:28` + `src/lib/services/covers.ts:119` -- `uploadTripCoverImage`: optional multipart `id`; reuse `recordCreation`/`matchesRecordedCreation` (`src/lib/services/creation-records.ts`, extend `CreationRecordResource` with `"trip-cover"`); mirror the document upload `id` replay in `src/lib/services/documents*.ts`. No schema change: records live in `idempotency_keys`.
- `src/lib/services/trips.ts:362` -- `deleteTrip` already returns 204 for a missing trip; no code change, add a test.
- `docs/api-v1.md` (meta list ~294, DELETE day 788, cover image 1213, PATCH trips 1526), `docs/openapi.json` via `npm run api:openapi`.
- `tests/e2e/steps/api-session.steps.ts:43` -- expected capability list. `tests/e2e/feature-map.mjs` -- all touched sources already mapped; confirm with `scripts/feature-map.test.mjs`.

## Tasks & Acceptance

**Execution:**

- [x] `src/lib/api/contract/days.test.ts`, `trips.test.ts`, `covers.test.ts`, `meta.test.ts`, `src/app/api/v1/meta/route.test.ts` -- failing cases first: new field shapes, pairing, `id` format, capability list.
- [x] `src/lib/services/days.test.ts` -- remove rows: all seen, unseen item, listed-gone, no `seenItemIds` unchanged.
- [x] `src/lib/services/trip-date-change.test.ts` -- list match, unseen day/event/note/checklist/reservation refused, list mismatch, both resolutions, dateless→dated, no echo.
- [x] `src/lib/services/trips.test.ts` -- pairing 422, added id taken or recently deleted, `days` without echo reaches `applyTripDateChange`, trip-delete replay of a missing trip.
- [x] `src/lib/services/covers.test.ts`, `creation-records.test.ts` -- cover rows (id, replay, id on another trip); `trip-cover` record kind.
- [x] `src/data/types.ts`, `meta.ts`, contracts, services above -- implement.
- [x] `src/app/api/v1/**/route.test.ts` for days, trips, cover image -- body reaches the service; strict body still rejects unknown keys.
- [x] `tests/e2e/features/api-days-events.feature`, `api-trips.feature`, `api-documents-covers.feature`, steps `api-days.steps.ts`, `api-trip-dates.steps.ts`, `api-covers.steps.ts`, `api-session.steps.ts` -- API scenarios for refusal, success, cover replay, meta.
- [x] `docs/api-v1.md`, `docs/openapi.json` -- document all four changes and the capability; regenerate.

**Acceptance Criteria:**

- E3: WHEN a day remove or date change would delete an item the client did not list, the system shall answer 409 `conflict` and write nothing.
- E3: WHEN every deletion is listed, the system shall apply the change.
- E3: WHEN a cover upload is replayed with the same `id`, the system shall store no second file.
- E3: WHEN `GET /api/v1/meta` is read, the system shall list `offline-structure-writes`.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| deleteDay unseen note/checklist untested (verification-gap) | medium | patch | Dropping notes/checklists from the spread kept every test green; added it.each + all-listed case in `days.test.ts`. |
| `assertResult` untested on dated→dateless and dateless→dateless (verification-gap) | medium | patch | Added mismatch and match cases in `trip-date-change.test.ts`. |
| 404-vs-409 for taken id only mock-asserted (verification-gap) | medium | patch | Added `requireTripRole` rejection case: error propagates, no insert. |
| Cover id upload discard-on-failure untested (verification-gap) | medium | patch | Added update/record failure and after-commit cases in `covers.test.ts`. |
| Cover tests use `tripId` as the upload id (blind) | low | patch | Direct test fix: distinct `coverId`. |
| Same id, different file replays 204 (blind, edge) | false | rejected | Intent matrix: "same `id` and trip → 204, nothing stored"; content is not part of the contract. |
| Storage `put` inside the transaction (blind, edge) | low | rejected | Required so a replay stores nothing; moving it adds a store-then-discard path. |
| 500/5000 caps can make a request impossible (blind) | low | rejected | Caps set by plan; a day with 500+ items is not a realistic case. |
| Documents, expenses, checklist items not in `expectRemoved` (blind, edge) | false | rejected | Intent Always: they cascade from listed ids and need none. |
| `days` makes `confirmation` ignored (blind, edge) | low | rejected | Intent and plan: skip the confirmation compare when `days` is present. |
| Unseen event without `resolution` answers `confirmation_required` (edge) | false | rejected | Nothing is written and the client is told to choose; no unseen deletion occurs. |
| Cover id reused by another user not refused (edge) | false | rejected | Records are per user like every creation record; matrix covers other trip only. |
| Trip-delete replay test missing (edge) | false | rejected | `trips.test.ts` already has "answers a delete of a trip that is already gone". |
| Same-trip added-id collision message misleading (edge) | low | rejected | Still 409; fix adds a branch. |
| Capability coarse, docs gaps, trip-date-change duplication (blind) | low | rejected | No named harm / style only. |
| Intent audit: `days` forces the date-change path; keep-as-unscheduled reservations | false | rejected | Reservations are only deleted under `delete-events` (line 386); forced path is how the list is validated. |

## Design Notes

`days` is a guard like `date` on append: the server's date-sync still decides survivors, and a disagreeing list is a 409 so the phone refreshes. Added days take client ids from the list in date order. `expectRemoved` is checked against the deletion set the server computed under lock, after `resolution` is applied, so `keep-as-unscheduled` lists only days. Cover replay returns 204 on a matching record before storing a file; the record is written in the cover transaction so it commits with the row.

## Verification

**Commands:**

- `npx vitest run src/lib/api/contract src/lib/services/days.test.ts src/lib/services/trips.test.ts src/lib/services/trip-date-change.test.ts src/lib/services/covers.test.ts src/lib/services/creation-records.test.ts src/app/api/v1` -- expected: pass
- `npm run api:openapi` then `npx vitest run src/lib/api scripts/feature-map.test.mjs` -- expected: pass, no drift
- `npm run test:e2e:affected` via `build-validator` -- expected: pass

**Build-validator result:** lint PASS, tsc PASS, build PASS, coverage PASS (641 files, 10459 tests; lines 98.61%, branches 95.11%), affected E2E PASS (1552 scenarios).
