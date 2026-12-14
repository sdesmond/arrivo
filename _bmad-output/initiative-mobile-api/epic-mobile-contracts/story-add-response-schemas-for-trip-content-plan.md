---
title: "Add response schemas for trip content"
type: "feature"
ticket: "9"
created: "2026-12-14"
status: "built"
baseline_revision: "7f37e97a2f7d62a46dbea3ef919109604e63e174"
route: "full"
route_source: "auto"
risk: "medium"
review: "quick"
review_source: "pinned"
lenses_ran: ["quick"]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - "{project-root}/AGENTS.md"
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
warnings: ["oversized"]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Thirty-five trip-content endpoints (trips, days, events, day notes, checklists, trip notes, documents, reservations, expenses, packing) send bodies that nothing checks and OpenAPI describes only as untyped JSON; they sit on `PENDING_RESPONSE_SCHEMAS`.

**Approach:** Add a response schema per result type with `defineResponse`, wire it into each route's `apiRoute` options, delete the endpoints from the pending list, regenerate `docs/openapi.json`. Schemas are tested against rows passed through `db-mappers`, and E2E checks every real response on the production build.

## Boundaries & Constraints

**Always:**

- Follow `response/events.ts` and `response/expenses.ts`: `defineResponse<Type>()`, every type field covered or `OMIT`, strict objects, `server-only`. Reuse a schema for a type sent by several endpoints (one `Expense`, `Document`, `TripEvent`, `Checklist`, ...) and export it for reuse.
- Describe what the server sends, found by reading the mapper and service, not the type: a field the mapper never fills is `OMIT`; a nullable column the mapper omits when null is `.optional()`, not `.nullable()`.
- `GET /api/v1/trips/:tripId` (the full snapshot) covers every nested part: days with events, notes and checklists, unscheduled events, docs, collaborators, packing items and lists, reservations, expenses, trip notes, `accessRole`.
- Only list-removal of the endpoints in this story: delete exactly those lines from `pending.ts`; the test requires the list to equal reality.
- Multipart document uploads and `ETag` GET (`trips/:tripId`) keep their behavior.

**Never:** Change any body, status, header or error; add schemas for sharing, packing-template, location, routing, map, cover-image or profile endpoints (entry 10); touch the 204 endpoints (deletes, trip cover set/remove/upload); import a response module from client code or a contract.

## I/O & Edge-Case Matrix

| Scenario        | Input / State                                     | Expected Output / Behavior                              | Error Handling                      |
| --------------- | ------------------------------------------------- | ------------------------------------------------------- | ----------------------------------- |
| Full row        | Mapped row with every optional column filled      | Schema accepts the serialized body                      | None                                |
| Sparse row      | Mapped row, nullable columns null                 | Schema accepts; null columns absent, not `null`         | None                                |
| Extra field     | Body gains an unlisted field                      | Check fails, 500 `server_error` in test/E2E             | Path logged, never values           |
| Snapshot        | Trip with days, events, notes, checklists, docs   | Accepted at every nesting level                         | None                                |
| Empty lists     | Trip with no days, expenses or reservations       | Empty arrays accepted                                   | None                                |
| Pending list    | An endpoint has a schema but is still listed      | `openapi.test.ts` fails naming it                       | Remove the line                     |
| Conversion flag | Expense create/update when conversion fails       | `conversionError: true` accepted                        | None                                |

</intent-contract>

## Code Map

- `src/lib/api/response/{events,expenses,define-response}.ts` -- pattern; export `expense` and `trip` from `expenses.ts` for reuse (they are file-local now). `POST /days/:dayId/events` reuses `eventResponse`.
- `src/lib/api/response/pending.ts` -- remove the 35 lines; `openapi.test.ts` enforces equality.
- `src/lib/api/route.ts:239` -- `checkResponse` runs when `NODE_ENV=test` or `E2E_MODE=true`.
- `src/lib/db-mappers.ts` -- source of truth for which fields are filled; tests build rows and pass them through mappers.
- `src/lib/services/{trips,days,itinerary-notes,trip-notes,checklists,documents,reservations,expenses,packing}.ts` -- return types: `Trip`, `{trips: TripListEntry[]}`, `TripDetailPayload`, `DayRecord`, `DayItemOrder`, `Note`, `TripNote`, `TripNoteOrder`, `Checklist`, `ChecklistItem`, `Document`, `Reservation`, `{reservations}`, `{expenses}`, `ExpenseWithConversionFlag`, `{recalculated: true}`, `PackingItem`, `TripPackingList`, `PackingItemOrder`, `PullTemplatesResult` (`{added, skipped}`).
- `src/data/types.ts` -- result types (lines ~576, 605, 788-830, 851, 1079-1110, 1217-1240, 1328-1372, 1451). `DayItinerary` in the snapshot has `today`, `notes`, `checklists`; check which the mapper fills.
- `src/app/api/v1/{trips,trips/[tripId],days/[dayId],days/[dayId]/{order,events,notes},itinerary-notes/[noteId],notes/[noteId],trips/[tripId]/{days,checklists,notes,notes/order,documents,expenses,expenses/recalculate,reservations,packing-items,packing-lists,packing/order,packing/pull-templates},checklists/[checklistId],checklists/[checklistId]/items,checklist-items/[itemId],documents/[documentId],events/[eventId]/documents,reservations/[reservationId],reservations/[reservationId]/documents,expenses/[expenseId],packing-items/[itemId],packing-lists/[listId]}/route.ts` -- add `response:` to each option object (GET handlers without options get one).
- `tests/e2e/features/api*.feature` + `tests/e2e/steps/api-*.steps.ts` -- existing flows already hit these routes; no new scenario unless an endpoint is unreached (then extend that resource's steps file). Feature-map already covers `src/lib/api/**`.
- `docs/api-v1.md`, `docs/openapi.json` -- regenerate with `npm run api:openapi`; update docs only where a response is described.

## Tasks & Acceptance

**Execution:** tests first in each pair.

- [x] `src/lib/api/response/{trips,days,notes,checklists,documents,reservations,packing}.ts` + colocated tests -- schemas per result type, tests against mapped rows full and sparse; `trips.ts` holds list entry and snapshot.
- [x] `src/lib/api/response/expenses.ts` + test -- export shared `expense`/`trip`; add expense with conversion flag, `{expenses}`, `{recalculated}`.
- [x] 35 `route.ts` files above + route tests where they assert options -- wire `response`.
- [x] `src/lib/api/response/pending.ts` -- delete the 35 entries.
- [x] `docs/openapi.json` -- `npm run api:openapi`; `docs/api-v1.md` where it describes these bodies.
- [x] E2E -- run affected; fix any schema/response mismatch the production build reveals by correcting the schema (never the body).

**Acceptance Criteria:**

- Given the production E2E build, when affected E2E runs, then no response from these endpoints fails its check.
- Given `PENDING_RESPONSE_SCHEMAS`, when read, then none of the trip-content endpoints remains.
- Given a field added to `Reservation`, `Document`, `Checklist`, `PackingItem` or `TripDetailPayload`, when TypeScript runs, then it fails until the schema covers or omits it.
- Given `docs/openapi.json`, when regenerated, then each of these operations has a typed 2xx response and `openapi.test.ts` passes.

## Implementation Notes

## Plan Change Log

## Review Triage Log

## Design Notes

- Trip covers (`PUT/DELETE /trips/:id/cover`, `POST .../cover/image`) return no body, so need no schema; cover-image search is entry 10.
- Where two endpoints send the same type, share one named schema so OpenAPI components stay single.

## Verification

Branch: `feat/14-9-trip-content-response-schemas` (created from latest `feature/api-v1` before any code). PR base: `feature/api-v1`.

**Commands:**

- `npx vitest run src/lib/api src/app/api/v1` -- expected: pass
- `npm run api:openapi`, then `git diff --stat docs/openapi.json` -- expected: only the 35 operations gain schemas
- `build-validator` -- expected: lint, tsc, build, coverage, affected E2E pass

**Build-validator result:** lint PASS, tsc PASS, build PASS, coverage PASS (628 files, 10124 tests; lines 98.62%, functions 98.1%, branches 95.1%), affected E2E PASS (1096 scenarios).

## Auto Run Result

- Summary: response schemas for 35 trip-content endpoints (trips, snapshot, days, events, day notes, checklists, trip notes, documents, reservations, expenses, packing), wired into each route, removed from `pending.ts`, OpenAPI regenerated. Document `kind` is a plain string because stored rows hold values such as `link`.
- Review (quick): 3 findings. Rejected: plan bookkeeping unrecorded (now recorded); `docs/api-v1.md` unchecked (false: it already documents these bodies). Patched (low): linked-event id comment now notes the unsuffixed form.
- Follow-up review recommended: false.
- Verification: unit 3610 pass, lint/tsc/build pass, coverage pass, affected E2E 1096 pass.
- Residual risk: none known; trip cover routes need no schema (204).
