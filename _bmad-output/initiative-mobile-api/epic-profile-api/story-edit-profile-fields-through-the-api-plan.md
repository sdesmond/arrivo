---
title: "Edit profile fields through the API"
type: "feature"
ticket: "1"
created: "2026-12-01"
status: "built"
baseline_revision: "108829bd72f403072391201ca2b36e5253e0395b"
route: "full"
route_source: "auto"
risk: "medium"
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

**Problem:** Profile fields (name, username, preferences, travel documents) are saved by the `updateProfile` server action, so mobile cannot read or edit them and the web profile page bypasses `/api/v1`.

**Approach:** Extract `updateProfile` into `src/lib/services/profile.ts`, expose `GET /api/v1/me` and partial `PATCH /api/v1/me` (Idempotency-Key) via `contract/profile.ts`, switch the three profile sections to `api()`, and delete the action.

## Boundaries & Constraints

**Always:** Branch `story/9-1-…` from latest `feature/api-v1`; PR base `feature/api-v1`. Tests first. Keep `PROFILE_PATCH_KEYS` whitelist; passport/known-traveler encrypted at rest; username change under `lockUserForUpdate` with `UsernameChanged` activity; duplicate username is v1 409 with the UI keeping "That username is taken."; GET /me reads through `getUserById`. Update `docs/api-v1.md` in the same change. Register only `me/route.ts`, `contract/profile.ts`, `services/profile.ts` in feature-map.mjs.

**Never:** Touch changePassword, deleteAccount, security-actions, avatar, loyalty, wishlist, companion code. Register `api/v1/me/**`. Expose passwordHash, MFA secret, recovery codes, role/admin columns. Move `TRAVEL_DOCUMENTS_NEED_KEY`/`travelDocumentsNeedKey` out of reach of `updateCompanion`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Read | Signed-in GET /me | 200 profile + loyalty, wishlist, companions by position; no secrets | — |
| Partial edit | PATCH `{name}` | Only name changes; others kept | — |
| Unauthenticated | No session | 401 | `unauthenticated` |
| MFA enrollment pending | Session flagged | 403 | `mfa_enrollment_required` |
| Unknown key | PATCH `{role:"admin"}` | 422, nothing written | `validation_failed` |
| Duplicate username | Taken username | 409 | `conflict`; UI toasts "That username is taken." |
| Travel docs, no key | Passport set, no DATA_ENCRYPTION_KEY | Refused with TRAVEL_DOCUMENTS_NEED_KEY message | 422 |
| Replay | Same Idempotency-Key + body | Original response, no second write/activity | — |

</frozen-after-approval>

## Code Map

- `src/app/(app)/profile/actions.ts` L61-206 -- `updateProfile`, `PROFILE_PATCH_KEYS`, `pickProfilePatch`, validation, username txn; delete `updateProfile`/`pickProfilePatch`; keep `TRAVEL_DOCUMENTS_NEED_KEY` + `travelDocumentsNeedKey` (used by `updateCompanion` L399) by importing from the service.
- `src/app/(app)/profile/actions.test.ts` -- remove updateProfile describes (L189-527, L529, L563, part of L662); move cases to service tests.
- `src/lib/api/contract/packing-templates.ts`, `src/lib/services/packing-templates.ts` (L188-232), `src/app/api/v1/packing-templates/**` -- exemplar for contract/service/route/route test; `withIdempotency`, `guardTransactionDeadline`, `ConflictError`, `ValidationFailedError`.
- `src/lib/queries.ts` L122-172 `getUserById` -- explicit select, no secrets; reuse for GET.
- `src/lib/api/use-api-mutation.ts` -- `useApiMutation` (toast, refresh, `expectedCodes: ["conflict"]`).
- `src/app/(app)/profile/{identity,passport,preferences}-section.tsx` (+ tests, `account-section.test.tsx`, `page-client.test.tsx`) -- switch from `updateProfile` to `useApiMutation`.
- `tests/e2e/steps/profile.steps.ts` L61, L88, L239 -- swap `waitForServerActionResponse` for `waitForApiResponse(page,{method:"PATCH",path:"/api/v1/me"})` from `tests/e2e/api-response.ts`; L42-45 add wait. Leave L251, 370, 441, 532, 544.
- `tests/e2e/features/{profile,preferences-cover-type,preferences-date-format}.feature` -- display-name scenario gains a reload step.
- `tests/e2e/feature-map.mjs` L900-902 (+ entries listing `profile/actions.ts` at L236, L337, L456) -- add the three specific paths.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/api/contract/profile.test.ts`, `src/lib/services/profile.test.ts`, `src/app/api/v1/me/route.test.ts` -- write first: matrix cases incl. replay, secrets omitted, unknown key, 409, key refusal, 401/403 -- tests-first
- [ ] `src/lib/api/contract/profile.ts` -- GET/PATCH `/me`, strict partial body mirroring PROFILE_PATCH_KEYS limits -- the one profile contract
- [ ] `src/lib/services/profile.ts` -- `getProfile`, `updateProfile` (idempotent txn, lock, encryption, activity, 409) -- moved logic
- [ ] `src/app/api/v1/me/route.ts` -- `GET` plain, `PATCH` `{ idempotent: {} }`
- [ ] section components + their tests -- `api()` via `useApiMutation`; sidebar name refreshes
- [ ] `src/app/(app)/profile/actions.ts` + test -- delete updateProfile
- [ ] E2E steps, features, `feature-map.mjs` -- per Code Map
- [ ] `docs/api-v1.md` -- `## Profile` section with GET/PATCH `/me`

**Acceptance Criteria:**

- Given the production build, when a user saves display name, username, preferences or travel documents, then the PATCH goes to `/api/v1/me` and the values persist after reload.
- Given `api-reference.test.ts` and `feature-map.test.mjs`, when they run, then both pass with the new routes documented and mapped.
- Given GET /me, when the payload is inspected, then it has no passwordHash, MFA secret, recovery codes or role.

## Implementation Notes

## Plan Change Log

## Review Triage Log

- medium / patch — no test asserts GET /me omits secrets (`getUserById` select shape) — verification-gap + blind: grep found no exclusion assertion in `queries.test.ts`.
- medium / patch — matrix rows 401/403, 409, 422, replay, GET have no HTTP-level test (`route.test.ts` mocks `apiRoute`; no `api-profile.steps.ts`) — AGENTS.md requires `api-<resource>.steps.ts`.
- low / patch — contract username refine drops `validateUsername` specific messages — contract/profile.ts refine is generic.
- low / patch — `percentage()` has no `.int()`; `warning_threshold` is an integer column, so 55.5 reaches the DB.
- low / patch — TRAVEL_DOCUMENTS_NEED_KEY field error always names `passportNumber`.
- low / patch — empty-body PATCH behavior undocumented in docs/api-v1.md.
- low / defer — `passportExpiry` cannot be cleared (same as old action).
- low / defer — `currency: ""` accepted and stored (same as old action).
- medium / defer (unverified) — GET /me returns plaintext passport/KTN numbers, no stated `Cache-Control`; settle by checking whether `apiRoute` sets no-store.
- low / defer — `preferences-section.tsx` and `identity-section.tsx` over ~250 lines (plan review note).
- maybe-false / rejected — 23505 from idempotency insert mapped to username taken: idempotency.ts has no unique-violation path; cannot show it reachable.
- false — update returning zero rows: row locked and read in the same transaction.
- false — identity-section non-conflict errors: `use-api-mutation.ts:165,169` toasts every non-expected code.
- false — actions.ts importing from services/profile: the plan directs it.
- false — preferences-* features reload step: plan only asked for the display-name scenario.
- low / rejected — TripNotFoundError for a missing user, type casts in preferences-section, whitelist replaced by strict schema (design equivalent), threshold semantic change (tested, PR note).

## Design Notes

PATCH semantics: omitted key = unchanged; explicit `null` clears nullable fields (passport, KTN, transitMode). Thresholds validated together against stored values. Duplicate username surfaces as `ConflictError` from the unique-violation catch.

## Verification

**Commands:**

- `npx vitest run src/lib/api src/lib/services/profile.test.ts src/app/api/v1/me "src/app/(app)/profile"` -- expected: pass
- `npm run test:e2e:affected` -- expected: profile, preferences features pass

**Build-validator result:** PASS 2026-12-01. Lint PASS, TypeScript PASS, production build PASS, coverage PASS (8880 tests; lines 98.41%, functions 97.88%, branches 94.77%), affected E2E PASS (950 scenarios). Branch `story/9-1-edit-profile-fields-through-the-api`, PR base `feature/api-v1`.

## Plan Review Note

plan-reviewer (2026-12-01): scope, architecture, accessibility, test coverage pass. Component check flags `preferences-section.tsx` (394 lines) and `identity-section.tsx` (269) as over ~250. Splitting them is out of this story's scope (swap the save call only); do not split here — track as deferred work if wanted.
