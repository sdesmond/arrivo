---
title: "Loyalty numbers and wishlist through the API"
type: "feature"
ticket: "3"
created: "2026-12-01"
status: "built"
baseline_revision: "7a8c447886893f5a16bba56d9120402e15febe3d"
route: "full"
route_source: "auto"
risk: "low"
review: 'thorough'
review_source: 'auto'
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context:
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
  - "{project-root}/docs/api-v1.md"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Adding and removing loyalty numbers and wishlist destinations run as `addLoyaltyNumber`, `deleteLoyaltyNumber`, `addWishlistDestination`, `deleteWishlistDestination` server actions, so mobile cannot manage them and over-limit input throws plain `Error` (500 over HTTP).

**Approach:** Move them into `src/lib/services/profile-lists.ts` behind four `/api/v1/me` routes on `contract/profile.ts`, switch `loyalty-section` and `wishlist-section` to `useApiMutation`, and delete the four actions and their tests.

## Boundaries & Constraints

**Always:** Branch `story/9-3-loyalty-numbers-and-wishlist-through-the-api` from latest `feature/api-v1`; PR base `feature/api-v1`. Tests first. Routes: `POST /api/v1/me/loyalty-numbers`, `DELETE /api/v1/me/loyalty-numbers/:id`, `POST /api/v1/me/wishlist`, `DELETE /api/v1/me/wishlist/:id`, all `idempotent: {}`. POST body is strict `{id, programName, memberNumber}` / `{id, name}` (`id` client UUID, lowercased); values trimmed, required, `FIELD_LIMITS` overruns are 422 field errors (`overLimitMessage` text). POST returns 200 with the row (`LoyaltyNumber` / `WishlistDestination`). New row takes max(position)+1 under `lockUserForUpdate`, taken after `lockClientIds` (`loyalty-number:<id>`, `wishlist-destination:<id>`). Same id and same content returns the existing row without writing; same id with different content is 409; an id owned by another user is 404; an id deleted within retention is 409 via `refuseRecentlyDeleted`. Add `"loyalty-number"` and `"wishlist-destination"` to `DeletionRecordResource` with messages. DELETE is 204, owner-scoped: another user's or absent id is 204 and changes nothing; a real delete records the deletion in the same transaction. `revalidatePath("/profile")` only when something changed and not replayed. Document all four in `docs/api-v1.md`. Register service and `me/loyalty-numbers/**`, `me/wishlist/**` routes in `feature-map.mjs` under `profile`. UI mints one id per draft and reuses it on retry (pattern: `packing/page-client.tsx` `draftId`), resetting after success. Switch the wishlist-add E2E wait to `waitForApiResponse`.

**Never:** Touch profile PATCH, avatar, companion, password or account-deletion code, or `changePassword`/`deleteAccount` in `actions.ts`. Add reorder endpoints. Change the schema or add a migration. Register `api/v1/me/**` wholesale.

## I/O & Edge-Case Matrix

| Scenario            | Input / State                                 | Expected Output / Behavior                       | Error Handling      |
| ------------------- | --------------------------------------------- | ------------------------------------------------ | ------------------- |
| Add                 | POST valid new id                             | 200 row, position = max+1                        | —                   |
| Retry               | Same id, same content                         | 200 existing row, no write                       | —                   |
| Id reuse            | Same id, different content                    | 409, nothing written                             | `conflict`          |
| Foreign id          | Id belongs to another user                    | 404, nothing written                             | `not_found`         |
| Create after delete | Id deleted in last 24h                        | 409, nothing written                             | `conflict`          |
| Over limit / blank  | Value past `FIELD_LIMITS` or empty after trim | 422 with `fields.<name>`                         | `validation_failed` |
| Replayed POST       | Same `Idempotency-Key` and body               | Original response, no second write or revalidate | —                   |
| Delete              | Own id                                        | 204, row gone, id recorded                       | —                   |
| Delete other user's | Another user's id                             | 204, that row untouched, nothing recorded        | —                   |
| Repeat delete       | Already-deleted id                            | 204                                              | —                   |
| Unauthenticated     | No session                                    | 401                                              | `unauthenticated`   |

</frozen-after-approval>

## Code Map

- `src/app/(app)/profile/actions.ts` L58-116 -- four actions to delete (with their imports `userLoyaltyNumbers`, `userWishlistDestinations`, `FIELD_LIMITS`, `overLimitMessage` if unused); keep the rest. `actions.test.ts` L271-306 holds their tests (also remove mocks only they use).
- `src/lib/services/packing-templates.ts` L35-100, L195-235 -- exemplar: user-scoped create with `withIdempotency` + `lockClientIds` + `validateReplay` + `refuseRecentlyDeleted`, and owner-scoped delete with `recordDeletions`. Copy its shape and its `guardTransactionDeadline`.
- `src/lib/services/deletion-records.ts` -- extend `DeletionRecordResource` and `DELETED_MESSAGES`; update `deletion-records.test.ts`.
- `src/lib/services/profile.ts` -- `lockUserForUpdate` use; model for `ConflictError`/`TripNotFoundError` imports. Do not edit.
- `src/lib/api/contract/profile.ts` -- add four endpoints (+ `profile.test.ts`). DELETE exemplar: `contract/packing-templates.ts` L47 (`status: 204`, `defineEndpoint<void>`).
- `src/lib/db-mappers.ts` -- existing loyalty/wishlist row mappers; return rows through them.
- `src/app/api/v1/me/route.ts` + `route.test.ts` -- route exemplar; new `loyalty-numbers/route.ts`, `loyalty-numbers/[id]/route.ts`, `wishlist/route.ts`, `wishlist/[id]/route.ts`, each with `route.test.ts` (mocked `apiRoute`, assert `{ idempotent: {} }` and forwarded replay).
- `src/app/(app)/profile/loyalty-section.tsx`, `wishlist-section.tsx` (+ tests) -- replace actions with `useApiMutation`; hook toasts errors and refreshes (`use-api-mutation.ts`). `page-client.test.tsx` L8-11 mocks the four actions: drop those.
- `src/lib/utils.ts` `createRandomId` -- client id minting.
- `tests/e2e/steps/profile.steps.ts` L250 -- swap `waitForServerActionResponse` to `waitForApiResponse(page,{method:"POST",path:"/api/v1/me/wishlist"})`; add steps for loyalty add, loyalty remove, wishlist remove. `tests/e2e/features/profile.feature` L116 area -- new scenarios. Seed loyalty `TA-123456` exists in the mother.
- `tests/e2e/feature-map.mjs` L930 `profile` entry (also L236, L340, L462 lists name `actions.ts`) -- add routes and `profile-lists.ts`.
- `docs/api-v1.md` after `### DELETE /api/v1/me/avatar` (~L281); `api-reference.test.ts` needs `### METHOD path` and `Idempotency-Key** yes`; `docs/api-v1.md` L102 deletion-record list if resources are enumerated.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/services/profile-lists.test.ts`, `src/lib/services/deletion-records.test.ts`, `src/lib/api/contract/profile.test.ts`, four `src/app/api/v1/me/**/route.test.ts` -- write first: every matrix row, client-id lock before user lock, recorded deletion in-transaction, owner-scoped delete, 204 repeat -- tests-first
- [ ] `src/lib/services/deletion-records.ts` -- two new resources and messages
- [ ] `src/lib/api/contract/profile.ts` -- four endpoints, strict bodies, trimmed limited strings
- [ ] `src/lib/services/profile-lists.ts` -- add/delete for both lists per Boundaries
- [ ] four route files under `src/app/api/v1/me/` -- `apiRoute` with `idempotent: {}`
- [ ] `loyalty-section.tsx`, `wishlist-section.tsx` + tests, `page-client.test.tsx` -- `useApiMutation`, per-draft id, same toasts, 44px targets unchanged; wishlist remove button gets `aria-label={`Remove ${name}`}`
- [ ] `actions.ts`, `actions.test.ts` -- delete the four actions and tests
- [ ] `tests/e2e/features/profile.feature`, `tests/e2e/steps/profile.steps.ts`, `tests/e2e/feature-map.mjs` -- add loyalty add/remove and wishlist add/remove scenarios; API wait; register routes and service
- [ ] `docs/api-v1.md` -- four endpoint sections

**Acceptance Criteria:**

- Given the production build, when a user adds then removes a loyalty number and a wishlist destination, then POST/DELETE hit the four `/api/v1/me` routes and the state persists after reload.
- Given `api-reference.test.ts` and `feature-map.test.mjs`, when they run, then both pass.
- Given over-limit input, when sent, then the response is 422 with a field error, never 500.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| DELETE routes lack `idempotent: {}` (plan: all four) | medium | patch | Frozen Always says all four idempotent; diff and docs say no. Conform. |
| Delete `where` not asserted; dropping userId predicate keeps tests green | medium | patch | Code has predicate (service L105, L185); mock discards `where`. |
| Service test "rejects blank and over-limit" passes only bad id | low | patch | Name mismatch; direct fix. |
| Draft id: no test for edit-after-fail or two successes | low | patch | Logic present (loyalty-section L38-44); untested. |
| Deletion-record list in docs maybe stale | low | patch | Conditional doc edit. |
| docs/api-v1.md U+FFFD separators | false | rejected | U+FFFD line count identical at HEAD (2) and now; new lines use proper `·`. |
| draftId kept after 409/404 retry loop | low | rejected | Id changes with content, so same-id-different-content 409 unreachable from UI; fix adds branch. |
| `TripNotFoundError` for non-trip resource | low | rejected | Mirrors exemplar service; naming only. |
| Toast copy changed vs "same toasts" | low | rejected | Inherent to `useApiMutation` the intent mandates. |
| No API-level E2E for 409/404/422 | low | rejected | Plan Verify scopes E2E to UI scenarios; matrix rows covered by service/contract tests. |
| Exhaustive `DeletionRecordResource` consumers | false | rejected | tsc passed; only `trip-cascade.ts` needed an update, done. |
| Keyed replay for foreign id untested | low | rejected | Unlikely path; added test only. |

## Design Notes

Create is 200 with the row because the client list needs `id` and `position` only after the refresh anyway, but mobile reads it directly. Delete records only when a row was actually removed, so a foreign id leaves no trace. No `createdAt` on these tables, so `validateReplay` checks the stored row still exists for this user with the same content; otherwise the keyed replay is a 409 rather than returning a row that is gone.

## Verification

**Commands:**

- `npx vitest run src/lib/services/profile-lists.test.ts src/lib/services/deletion-records.test.ts src/lib/api/contract/profile.test.ts src/app/api/v1/me "src/app/(app)/profile"` -- expected: pass
- `npm run test:e2e:affected` -- expected: profile features pass

**Build-validator result:** PASS after review patches: lint, tsc, production build, coverage (8925 tests; lines 98.46%, functions 97.96%, branches 94.82%), affected E2E (952 passed). Branch story/9-3-loyalty-numbers-and-wishlist-through-the-api; PR base feature/api-v1.
