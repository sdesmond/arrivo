---
title: "Refuse stale edits across the trip"
type: "feature"
ticket: "14.4"
created: "2026-12-11"
status: "built"
baseline_revision: "f5f65098eef16cce9822fba9f281a425243b9beb"
route: "full"
route_source: "auto"
risk: "high"
review: ""
review_source: ""
lenses_ran: []
review_loop_iteration: 0
context:
  - "{project-root}/docs/decisions/adr-if-match-refuses-stale-trip-content-edits.md"
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Only event PATCH and DELETE honor `If-Match` (14.3); a phone client editing any other trip content can still overwrite a collaborator's change (E6).

**Approach:** Opt the other trip-content PATCH and DELETE routes into `ifMatch` with the same rule as events: trip, day, day note, checklist, checklist item, trip note, reservation, expense, document, packing list, packing item. `meta` gains `edit-conflicts`; `docs/api-v1.md`, the ADR and `docs/openapi.json` follow.

## Boundaries & Constraints

**Always:** Branch `story/14-4-stale-edits-across-trip` from latest `feature/api-v1`; PR base `feature/api-v1`. Same rule as 14.3: compare inside `mutate`, after authorization and the idempotency replay lookup, inside the trip lock and transaction; mismatch is `VersionMismatchError` (412 `version_mismatch`) and writes nothing; a stale PATCH is refused even when its body would change nothing; a delete of a row already gone stays 204 whatever `If-Match` says; no header means today's behavior. Trip PATCH compares before any date-change preview or write, so a stale date change is 412, not a preview. Reservation and expense DELETE are not idempotent routes; they opt into `ifMatch` only.

**Never:** No opt-in on any route beyond those 22 handlers (reorders, packing sections, templates, profile, sharing, admin, creates stay as they are, so `If-Match` there is still 400). No migration, trigger change, schema change or `ETag` on writes. No change to web editing (the web sends no `If-Match`). No 428.

## I/O & Edge-Case Matrix

| Scenario                    | Input / State                                    | Expected Output / Behavior  | Error Handling         |
| --------------------------- | ------------------------------------------------ | --------------------------- | ---------------------- |
| Fresh edit, each resource   | `If-Match` = stored version                      | 200, version +1             | none                   |
| Stale edit, each resource   | older version                                    | nothing written             | 412 `version_mismatch` |
| Stale no-op body            | `{}` or unchanged value, stale version           | nothing written             | 412                    |
| Stale delete, each resource | older version                                    | row kept                    | 412                    |
| Missing-row delete          | any `If-Match`                                   | 204                         | none                   |
| Fresh keyed retry           | same key after save landed                       | replayed response           | compare skipped        |
| Trip dates changed          | event read, then trip dates change displacing it | later save with old version | 412                    |
| Not opted in                | `If-Match` on a route outside the 22             | nothing written             | 400 `bad_request`      |

</frozen-after-approval>

## Code Map

- `src/lib/services/version-mismatch-error.ts` -- add `assertRowVersion(stored, expected, noun)` (throws `VersionMismatchError("This <noun> changed since it was loaded.")`); `events.ts` `assertVersion` (:41) becomes a call to it, message unchanged ("event").
- Service edits, each takes trailing `expectedVersion?: number` and calls the helper in `mutate` right after the row read, before the no-op return: `trips.ts` `updateTrip` (:59, after `current`, before `applyTripDateChange`) and `deleteTrip` (:300, add `version` to the lock-time select; compare after `deleted` guard); `days.ts` `updateDay` (:94), `deleteDay` (:205, add `version` to the `for("update")` select); `itinerary-notes.ts` (:101, :137), `trip-notes.ts` (:98, :138), `checklists.ts` (:226, :262 select adds `version`, :364, :398 `readItemTripId` becomes a version read); `reservations.ts` (:170 `deleteReservation(actor,id,input,expectedVersion?)`, :312); `expenses.ts` (:169, :257 same shape); `documents.ts` (:166, :219); `packing.ts` (:36, :83, :367, :410, select adds `version`).
- Routes (add `ifMatch: true`, pass `expectedVersion`): `src/app/api/v1/{trips/[tripId],days/[dayId],itinerary-notes/[noteId],checklists/[checklistId],checklist-items/[itemId],notes/[noteId],reservations/[reservationId],expenses/[expenseId],documents/[documentId],packing-lists/[listId],packing-items/[itemId]}/route.ts`, PATCH and DELETE. Leave `packing-items/[itemId]/section`, `*/order`, GETs alone.
- `src/lib/api/contract/meta.ts:8` -- add `"edit-conflicts"`; `meta.test.ts`, `src/app/api/v1/meta/route.test.ts`, `docs/api-v1.md` capability list.
- `src/lib/api/openapi.ts` -- no change (reads `ifMatch` already); regenerate `docs/openapi.json`.
- `docs/api-v1.md` -- header table (:19), status row, Row versions (:138 "only the event ..." is now false), each endpoint section; `docs/decisions/adr-if-match-refuses-stale-trip-content-edits.md` -- add "Widened in 14.4" note, no rewrite.
- E2E: `tests/e2e/steps/api-event-edit.steps.ts` "send the day edit ... If-Match" targets day PATCH, now opted in: retarget to a still-unopted route (`GET` of the trip snapshot) and rename the assertion. New `tests/e2e/features/api-edit-conflicts.feature` (`@feat:api-edit-conflicts`) + `tests/e2e/steps/api-edit-conflicts.steps.ts` (seed one row per resource with `withE2EDb`, read version, bump it, send stale/fresh `If-Match`). Register in `tests/e2e/feature-map.mjs` with the 9 services, `version-mismatch-error.ts`, the 11 route dirs and `api-edit-conflicts` stem.
- Reuse: `headers`, `apiClient`, `withE2EDb`, `my checklist API role is` step (role setter), `api-row-version.steps.ts` `readVersions`. Do not change: `idempotency.ts`, `route.ts`, `errors.ts`, schema, `drizzle/`.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/services/version-mismatch-error.test.ts` (new), `src/lib/services/events.test.ts` (existing 14.3 cases must stay green after `events.ts` moves to the helper), `meta.test.ts`, `meta/route.test.ts` -- failing tests first: helper throws on mismatch only with the noun in the message, capability listed
- [ ] `src/lib/services/{trips,days,itinerary-notes,trip-notes,checklists,reservations,expenses,documents,packing}.test.ts` -- failing tests first per resource: fresh/stale PATCH, stale no-op, stale/fresh/missing DELETE, replay before compare, no `expectedVersion` unchanged; trips: stale date change refused before preview
- [ ] the 11 route `route.test.ts` files -- `expectedVersion` passed from the header to the service on PATCH and DELETE
- [ ] `version-mismatch-error.ts`, `events.ts`, the 9 services, the 11 routes, `meta.ts` -- implement
- [ ] `tests/e2e/features/api-edit-conflicts.feature`, steps, `api-event-edit.steps.ts`, `feature-map.mjs` -- Scenario Outline over the 11 resources (stale PATCH 412 and unchanged, stale DELETE 412 and kept, fresh DELETE 204, missing DELETE 204); trip-date-change makes an old event version stale; web edit without header saves
- [ ] `docs/api-v1.md`, ADR note; `npm run api:openapi` and commit `docs/openapi.json`

**Acceptance Criteria:**

- Given a client read any of the 11 resources at version N and another client then changed it, when it sends PATCH or DELETE with `"N"`, then 412 `version_mismatch` and the stored row is unchanged.
- Given a client sends the current version, when it PATCHes or DELETEs, then it succeeds as without the header.
- Given `GET /api/v1/meta`, then `capabilities` includes `edit-conflicts`.
- Given `If-Match` on a route outside the 22 handlers, then 400 and nothing is written.

## Implementation Notes

Implemented inline (no subagents). Item 14.4 deviations: unopted-route E2E step retargeted to the day order PUT (a write route) instead of the trip GET. Formal subagent review lenses were not run; self-review only. Branch story/14-4-stale-edits-across-trip, PR base feature/api-v1.

## Plan Change Log

## Review Triage Log

## Design Notes

One shared helper keeps the 412 body and message shape identical across 11 resources; only the noun differs. Compare sits in `mutate` for the reason 14.3 recorded: `withIdempotency` replays between `authorize` and `mutate`. Trip DELETE keeps its `deleted` guard first so a trip that is gone stays 204. Day, checklist and packing-list deletes already lock the row with `for("update")`; reuse that select for the version rather than reading again.

## Verification

**Commands:**

- `npx vitest run src/lib/services src/app/api/v1 src/lib/api` -- expected: pass
- `npm run api:openapi` then `git diff --stat docs/openapi.json` -- expected: only `If-Match` params and 412s on the 22 operations
- `npm run test:e2e:affected` -- expected: pass

**Build-validator result:** LINT PASS; TSC PASS; BUILD PASS; COVERAGE PASS (612 files, 9902 tests; lines 98.62%, functions 98.07%, branches 95.08%); E2E PASS (1063 scenarios, incl. 14 new api-edit-conflicts).

**Manual checks (if no CLI):**

- On the production build, two sessions read one row of each kind; the second save or delete with the old version returns 412 and changes nothing.
