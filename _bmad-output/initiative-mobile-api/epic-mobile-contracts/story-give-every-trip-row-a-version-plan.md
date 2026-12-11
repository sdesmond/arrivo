---
title: "Give every trip row a version"
type: "feature"
ticket: "14.2"
created: "2026-12-11"
status: "built"
baseline_revision: "dacbd1a7ceb8de2b706c3da0775b699f7b00e802"
route: "full"
route_source: "auto"
risk: "high"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter","edge-case-hunter","verification-gap","intent-alignment"]
review_loop_iteration: 0
context:
  - "{project-root}/docs/decisions/adr-api-contracts.md"
  - "{project-root}/docs/drizzle-workflow.md"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Clients cannot tell whether a trip row changed since they read it, which blocks `If-Match` conflict detection (E6, entries 14.3 and 14.4).

**Approach:** Add an integer `version` (NOT NULL, default 1) to the twelve trip-content tables, maintained by one database trigger so every write path, indirect ones included, raises it. Return it from every mapper and API response, the trip snapshot included. This entry only produces the number; nothing checks it yet.

## Boundaries & Constraints

**Always:** A content change raises the version by exactly 1. A write that changes nothing, a change of `position` alone, and `updated_at` alone leave it unchanged. A custom SQL migration holds the trigger; `npm run db:generate` produces the column migration first. New domain-type field is `version: number`. Update `docs/api-v1.md` in the same change.

**Decision:** A checklist item change does not raise the parent checklist's version; each row versions itself.

**Never:** No version check or `If-Match` handling (14.3/14.4). No change to web editing behavior. No version on other tables (collaborators, invitations, templates). No edit to an applied migration. No per-service manual increments.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Content edit | PATCH event name | row version +1, response carries it | none |
| Reorder | day order / packing position only | versions unchanged | none |
| Indirect | trip date change, expense conversion, reservation extending trip, section removal, ownership transfer | each changed row +1 | none |
| Cover after create | `covers.ts` auto-save in creation flow | trip version unchanged | none |
| Existing rows | migrate DB with data | all rows version 1 | migration must not fail |
| No-op write | PATCH with identical values | version unchanged | none |

</frozen-after-approval>

## Code Map

- `src/db/schema.ts` -- add `version: integer("version").notNull().default(1)` to trips :120, days :168, events :187, reservations :214, expenses :240, documents :268, tripPackingLists :371, packingItems :387, itineraryChecklists :402, checklistItems :419, itineraryNotes :435, notes :452.
- `drizzle/0019_young_dracula.sql` -- latest; precedent for hand-edited SQL is `0008_*`; no trigger precedent. `scripts/migrations.test.mjs` scans migrations; read it first.
- `src/lib/db-mappers.ts` -- mappers :73-:361 add `version`; `src/data/types.ts` types Trip :1003, DayRecord :1299, TripEvent :731, Note :794, Checklist :780, ChecklistItem :772, TripNote :807, Reservation :603, Expense :681, Document :576, TripPackingList :1070, PackingItem :1048.
- `src/lib/queries.ts:409` `getTripDetail` -- snapshot; ETag hashes it, so version changes the hash (expected).
- `src/lib/services/trips.ts:268-283` -- creation-time auto cover (`db.update(trips).set(cover)` after commit, not `covers.ts`); wrap in `db.transaction` with `set_config('arrivo.keep_version','on',true)` so it does not bump; update `trips.test.ts` (`stubCreate` transaction needs `execute`/`update`). `covers.ts` user-initiated saves DO bump. `src/lib/services/trip-write.ts` -- transaction owner.
- `src/lib/services/timeline-positions.ts:44,76`, `trip-notes.ts:72,196`, `packing.ts:149,243` -- position-only writes; must not bump. Packing `:149` also writes `labelId` (content).
- `src/lib/api/contract/*.ts`, `src/lib/api/response/*` -- response shapes; `docs/api-v1.md` sections Types :128, Trips, Reservations, Expenses, Days, Events, Day notes, Checklists, Trip notes, Documents, Packing.
- Exact-shape tests to update: `src/lib/db-mappers.test.ts`, `src/lib/queries.test.ts`, `tests/e2e/steps/api-trip-snapshot.steps.ts`.
- Do not change: `updated_at` handling, unrelated tables, `idempotency_keys`.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/db-mappers.test.ts`, `src/lib/services/trips.test.ts`, `src/lib/api/response/*.test.ts`, `src/lib/queries.test.ts` -- write failing tests first: mappers return `version`; response schemas accept it; trips.ts sets `arrivo.keep_version` for the creation-time save only; fix exact-shape assertions -- tests first per AGENTS.md
- [ ] `scripts/migrations.test.mjs` -- assert the trigger migration exists and attaches to all twelve tables (mocked-DB unit tests cannot exercise a trigger; behavior is proved by the E2E feature below)
- [ ] `src/db/schema.ts` -- add column to the twelve tables -- source of the migration
- [ ] `drizzle/0020_*.sql` (generated) -- review: ADD COLUMN DEFAULT 1 NOT NULL on twelve tables -- existing rows become 1
- [ ] `drizzle/0021_*.sql` (custom) -- `BEFORE UPDATE` trigger function: if `to_jsonb(NEW) - 'position' - 'version' - 'updated_at'` differs from OLD's, set `NEW.version = OLD.version + 1`, else `OLD.version`; skip when `current_setting('arrivo.keep_version', true) = 'on'`; attach to the twelve tables -- one place covers all direct and indirect writes
- [ ] `src/lib/services/trips.ts` -- set `arrivo.keep_version` transaction-locally around the creation-time cover save -- cover must not bump
- [ ] `src/lib/db-mappers.ts`, `src/data/types.ts` -- add `version` -- every API read returns it
- [ ] `src/lib/api/contract/*`, `src/lib/api/response/*` -- include `version` where typed -- contracts stay accurate
- [ ] `docs/api-v1.md` -- document `version` per resource and its bump rules -- required by AGENTS.md
- [ ] `tests/e2e/features/api-row-version.feature` (`@feat:api-row-version`) + `tests/e2e/steps/api-row-version.steps.ts` -- scenarios per matrix row: edit raises snapshot version, reorder/no-op/cover-after-create do not, each indirect writer raises it; scenario-owned fixtures via mothers
- [ ] `tests/e2e/feature-map.mjs` -- map `src/db/schema.ts` triggers' consumers, the new steps file and the services touched to `api-row-version`; update `api-trip-snapshot.steps.ts` for the new field

**Acceptance Criteria:**

- Given a trip with rows in all twelve tables, when each is edited through the API, then its version in the snapshot is +1.
- Given the same trip, when days or packing items are reordered, then no version changes.
- Given a database with existing rows, when migrations run, then they apply and every row has version 1; `npm run db:generate` reports no drift.
- Given a new trip whose cover is generated after creation, then the trip version is still 1.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| No test reads derived linked-event version | low | patch | linked-events.test.ts only sets fixture version 1; add version 5 case for all three shapes |
| Indirect writers (expense conversion, reservation extending trip, section removal, ownership transfer) have no E2E scenario | medium | patch | Plan task lists a scenario per matrix row; feature has only date-clear |
| Event response `version` unbounded (`z.number().int()`) | low | patch | One-token fix `.min(1)`, regenerate openapi.json |
| keep_version flag applies to whole transaction; cover save comment silent | low | patch | Comment-only guard in trips.ts |
| Client placeholder `version: 1` (place-row, reservation-cost-chip, draft objects) | medium | defer | Harmless until 14.3 sends If-Match |
| Deleted-then-restored row restarts at 1 (ABA) | medium (unverified) | defer | Pre-existing restore design; settle in 14.3 |
| Cross-day event move (day_id change) bumps version | low | defer | Content-level change; clarify in docs when 14.3 lands |
| Response schemas/OpenAPI only for TripEvent | low | defer | Other resources have no response schemas yet (pending.ts) |
| routing.ts cast hides optional version | low | reject | No code reads `.version` on routing events (grep) |
| queries.test.ts / api-trip-snapshot.steps untouched | false | reject | Coverage run passes; no exact-shape break |
| numeric scale compare, CREATE OR REPLACE, rollback note | false | reject | jsonb numerics compare by value; migrations are append-only |

## Design Notes

A trigger comparing `to_jsonb` ignoring `position`, `version`, `updated_at` gives one rule for every table and every indirect writer, and makes no-op writes free. Cost: row-to-JSON per update on twelve tables; acceptable at this scale.

## Verification

**Commands:**

- `npx vitest run src/lib/db-mappers.test.ts src/lib/services` -- expected: pass
- `npm run db:generate` -- expected: no changes
- `npm run test:e2e:affected` -- expected: pass

**Build-validator result:** PASS — lint 0 errors, tsc clean, production build ok, coverage 611 files/9808 tests (lines 98.61%, branches 95.07%), affected E2E resolved to full suite: 1474 passed, 0 failed

**Manual checks (if no CLI):**

- On the production build, edit an event, then reorder days; compare snapshot versions.
