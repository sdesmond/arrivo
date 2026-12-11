---
title: "Refuse a stale event edit"
type: "feature"
ticket: "14.3"
created: "2026-12-11"
status: "built"
baseline_revision: "69d0d4ca3633b228b5874c93e157093c02490542"
route: "full"
route_source: "auto"
risk: "high"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context:
  - "{project-root}/docs/decisions/adr-api-contracts.md"
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** A phone client that read an event cannot ask the server to refuse its edit or delete when someone else changed the row since (E6); row versions exist (14.2) but nothing checks them.

**Approach:** `apiRoute` gains an `ifMatch: true` opt-in. It parses `If-Match: "<version>"` and hands the handler `expectedVersion`. Event PATCH and DELETE opt in; their service compares inside `mutate`, so a keyed replay answers before the compare. A mismatch is 412 `version_mismatch` and writes nothing. An ADR records the rule; `docs/api-v1.md` and `docs/openapi.json` describe it.

## Boundaries & Constraints

**Always:** Branch `story/14-3-stale-event-edit` from latest `feature/api-v1`; PR base `feature/api-v1`. No `If-Match` = today's behavior. Header value is one strong entity-tag holding a positive integer, e.g. `"3"`; anything else (bare number, `W/"3"`, `*`, list, zero, non-integer) is 400 `bad_request`. `If-Match` sent to a route that has not opted in (any method, GET included) is 400 `bad_request`, never ignored. Compare runs after authorization and after the idempotency replay lookup, inside the trip lock and transaction. A stale PATCH is refused even when its body would change nothing. Deleting a row that is already gone stays 204, with or without `If-Match`. Matching delete behaves as today. Reordering never changes an event's version, so it causes no 412. `Idempotency-Key` fingerprint does not include `If-Match`.

**Never:** No opt-in on any endpoint but event PATCH and DELETE (14.4 widens it). No change to web event editing; the web sends no `If-Match`. No migration. No change to the 14.2 trigger. No `ETag` response header on writes. No 428 for a missing header (opt-in per request).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Fresh edit | PATCH, `If-Match: "2"`, stored version 2 | 200, version 3 | none |
| Stale edit | `If-Match: "1"`, stored 2 | nothing written | 412 `version_mismatch` |
| No header | PATCH without `If-Match` | as today | none |
| Stale no-op body | `{}` with stale value | nothing written | 412 |
| Fresh keyed retry | same key and body after first save landed | replayed response, version unchanged | none; compare skipped |
| Stale delete | `If-Match: "1"`, stored 2 | row kept | 412 |
| Missing row delete | any `If-Match`, row gone | 204 | none |
| Malformed value | `1`, `W/"1"`, `*`, `"0"`, `"a"`, `"1","2"` | nothing written | 400 `bad_request` |
| Not opted in | `If-Match` on any other route | nothing written | 400 `bad_request` |
| Reorder between | day reorder after read | versions unchanged | no 412 |

</frozen-after-approval>

## Code Map

- `src/lib/api/route.ts:160-166` -- `Idempotency-Key` gate is the pattern; add `ifMatch?: true` to `ApiRouteOptions`, `parseIfMatch(header)` (400 on malformed/unopted, before body parse), pass `expectedVersion?: number` in `SessionRouteInput`. Public routes never opt in.
- `src/lib/services/conflict-error.ts` -- pattern for service-thrown errors; add sibling `src/lib/services/version-mismatch-error.ts` (`VersionMismatchError`). `src/lib/api/errors.ts` `errorResponse` maps it to 412 `version_mismatch` before the generic branch. Do not reuse `ConflictError` (409).
- `src/lib/services/events.ts:updateEvent/deleteEvent` -- take `expectedVersion`; compare in `mutate` after `readEvent` and before the no-op early return; delete compares after the `for("update")` lock and the missing-row `return null`.
- `src/app/api/v1/events/[eventId]/route.ts` -- add `ifMatch: true` to both handlers and pass `expectedVersion`.
- `src/lib/api/openapi.ts:8-30,95-160` -- `OpenApiRoute.ifMatch`, an optional `If-Match` header parameter plus a 412 response on opted-in routes; `src/lib/api/openapi.test.ts` stub and collector at :74-91 pass the field.
- `src/lib/api/api-reference.test.ts:41` -- reads route declarations by regex; extend only if it must see `ifMatch`.
- `src/lib/api/handler-coverage.test.ts`, `group-c-invariants.test.ts` -- check they accept the new option.
- `docs/api-v1.md` -- Requests header table, status table (400, new 412 row), Row versions section ("Nothing checks the number yet" is now false), Events PATCH/DELETE sections. `docs/openapi.json` via `npm run api:openapi`.
- `docs/decisions/` -- new `adr-if-match-refuses-stale-trip-content-edits.md`; point `adr-api-contracts.md` "Later" bullet at it.
- `tests/e2e/features/api-days-events.feature` + `tests/e2e/steps/api-event-edit.steps.ts` (already mapped to `api-days-events`); version-read helper from `api-row-version.steps.ts`.
- `tests/e2e/feature-map.mjs` -- register `src/lib/services/version-mismatch-error.ts` under `api-days-events` (`scripts/feature-map.test.mjs` fails on an unclassified `src/lib/**` file); `route.ts`/`errors.ts` are shared already.
- Do not change: `src/lib/api/idempotency.ts`, `src/db/schema.ts`, `drizzle/`, `use-api-mutation.ts`, web event editors.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/api/route.test.ts`, `src/lib/api/errors.test.ts` -- failing tests first: valid/malformed/unopted `If-Match`, `expectedVersion` passed through, 412 body, GET with header is 400
- [ ] `src/lib/services/events.test.ts` -- failing tests first: fresh/stale PATCH, stale `{}`, stale/fresh/missing-row DELETE, replay before compare, no `expectedVersion` unchanged
- [ ] `src/lib/api/openapi.test.ts` -- documents header and 412 only on opted-in routes
- [ ] `src/lib/services/version-mismatch-error.ts`, `src/lib/api/errors.ts`, `src/lib/api/route.ts` -- `VersionMismatchError` (exercised by the errors and events tests), 412 mapping, `ifMatch` option and parser
- [ ] `tests/e2e/feature-map.mjs` -- register the new error file
- [ ] `src/lib/services/events.ts`, `src/app/api/v1/events/[eventId]/route.ts` -- compare in `mutate`; opt in
- [ ] `src/lib/api/openapi.ts` -- header and 412; `npm run api:openapi` and commit `docs/openapi.json`
- [ ] `tests/e2e/features/api-days-events.feature`, `tests/e2e/steps/api-event-edit.steps.ts` -- scenarios: two clients read one event, second saves old version and gets 412 with the first client's stored event; keyed retry of first save replays; reorder then save with the read version succeeds; stale delete 412 and missing-row delete 204; malformed and unopted `If-Match` 400; web edit without header still saves
- [ ] `docs/api-v1.md`, ADR -- document rule, error row, row-version text, delete/ordering interplay; note ABA is not reachable for events (a deleted id is refused for 24 hours)

**Acceptance Criteria:**

- Given two clients read an event at version 1, when the first saves with `"1"` and the second then saves with `"1"`, then the second gets 412 `version_mismatch` and the stored event is the first client's.
- Given the first client's save was keyed, when it is retried with the same key, then the stored response replays with no 412 and no second bump.
- Given an event read at version N, when its day is reordered and the client saves with `"N"`, then the save succeeds.
- Given a web page edits an event, when it saves, then it succeeds (no header sent).
- Given `If-Match` on any non-opted route, then 400 and nothing is written.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| 412 vs 404 leaks cross-trip event (update, delete) | false | rejected | `authorize` throws `TripNotFoundError` when `current.tripId !== tripId` before `mutate` runs the compare |
| `If-Match` gate skipped for public/map-tile routes | false | rejected | gate sits in the shared path after auth, for every auth mode |
| Auth/role order vs `If-Match` untested | false | rejected | gate runs after `requireApiUser`, CSRF and rate limit |
| "before body validation" test vacuous | low | patch (done) | body now a 422 case; asserts message names `If-Match` |
| ABA claim lacks 24h window in api-v1.md | low | patch (done) | wording now "within that window" |
| Overlong `deleteEvent` JSDoc line | low | patch (done) | rewrapped |
| Unknown case name in `MALFORMED_IF_MATCH` | low | rejected | typo fails the scenario loudly; guard adds code |
| Opaque 412 body, no current version | low | rejected | plan fixes the body shape; client refetches |
| No parallel-writer test | low | rejected | lock path is existing `runTripWrite`; sequential e2e covers the compare |
| Positional params vs options object | low | rejected | style; 14.4 can refactor |
| Day-PATCH step reuses event assertion | low | rejected | assertion text only |
| Parse edge cases (trim, OpenAPI pattern vs safe-int) | low | rejected | negligible in practice |
| Plan artifact status/checkboxes | false | rejected | process state, set by workflow |
| Version read via DB in e2e, not API; same actor for both clients | low | rejected | descriptive; matches plan's helper reuse |

## Design Notes

Compare lives in `mutate`, not `authorize`: `withIdempotency` reads the stored replay after `authorize` and before `mutate`, so a retry of an applied save (whose version has since moved on) replays instead of failing. Delete returns before the compare when the row is gone, which keeps deletes idempotent. A route-level option, not a service argument alone, makes an unopted `If-Match` a 400, so a client never believes a check ran that did not.

```
PATCH /api/v1/events/:id   If-Match: "2"
stored version 3 -> 412 {"error":{"code":"version_mismatch","message":"This event changed since it was loaded."}}
```

## Verification

**Commands:**

- `npx vitest run src/lib/api src/lib/services/events.test.ts` -- expected: pass
- `npm run api:openapi` then `git diff --stat docs/openapi.json` -- expected: only the intended change
- `npm run test:e2e:affected` -- expected: pass

**Build-validator result:** LINT PASS; TSC PASS; BUILD PASS; COVERAGE PASS (9838 tests; lines 98.62%, functions 98.07%, branches 95.1%); E2E PASS (976 passed, affected scope). Manual two-session production-build check not run; covered by the api-days-events E2E scenarios.

**Manual checks (if no CLI):**

- On the production build, two sessions read one event; the second save with the old version returns 412 and the stored event is the first client's.
