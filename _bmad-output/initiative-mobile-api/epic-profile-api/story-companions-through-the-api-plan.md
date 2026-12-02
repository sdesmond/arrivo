---
title: "Companions through the API"
type: "feature"
ticket: "4"
created: "2026-12-01"
status: "built"
baseline_revision: "208fb0088025a406a96a747ed9f6e7256603911c"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Move companion writes from profile server actions to the v1 API. Validate age on create and make edit a partial PATCH.

## Boundaries & Constraints

**Always:** Branch `story/9-4-companions-api` from latest `feature/api-v1`. PR base `feature/api-v1`. Start with tests. POST `/api/v1/me/companions` takes a client UUID and companion fields. PATCH and DELETE use `/api/v1/me/companions/:id`. All opt into `Idempotency-Key`. POST and PATCH return 200 with `{id}` so replay storage contains no travel documents. DELETE returns 204.

**Never:** Change schema, profile reads, account/security actions, or list ordering behavior.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Create | Valid new ID | Append at max position + 1 | At 20 companions, 422 |
| Retry | Same ID and normalized content | Existing ID, no second insert, even at cap | Changed content or recently deleted ID 409; foreign ID 404 |
| Validate | Blank/long name, noninteger or out-of-range age, invalid expiry | No write | 422 field error |
| Edit | Previously populated row, partial body | Omission preserves, null clears nullable fields, empty body checks ownership | Missing or foreign ID 404 |
| Documents | Passport or known traveler number sent | Encrypted on write; null can clear without key | Nonempty without key 422 |
| Delete | Owned, missing, or foreign ID | 204; tombstone only for actual owned deletion | — |
| Auth | No session | No write | 401 |

</frozen-after-approval>

## Code Map

- `src/lib/services/profile-lists.ts` supplies retry, deadline and lock patterns. Acquire idempotency lock then companion client-ID lock, then user lock for create cap/position. Share per-ID locking across writes and recheck current owner on POST/PATCH replay. Compare normalized plaintext to the existing decrypted row on create replay. Use `dbCompanionToType` and `profile.ts` encryption guard. Revalidate `/profile` only on mutation.
- `src/lib/api/contract/profile.ts` supplies strict bodies, lowercase UUIDs, field limits and nullable ISO date pattern. Use `MAX_COMPANION_AGE` and `MAX_COMPANIONS` from existing validation limits.
- `src/app/(app)/profile/loyalty-section.tsx` models `useApiMutation` and stable draft IDs.

## Tasks & Acceptance

- [x] Tests first in `src/lib/services/companions.test.ts`, `deletion-records.test.ts`, `trip-cascade.test.ts`, and `src/lib/api/contract/profile.test.ts`. Cover matrix, lock order, same-transaction tombstone, no document data in replay, and trip-only cascade scope.
- [x] Add `src/app/api/v1/me/companions/route.test.ts` and `[id]/route.test.ts` beside routes. Cover 20-companion cap, foreign PATCH/DELETE, unauthenticated requests, and replay wiring.
- [x] In `src/app/(app)/profile`, add `companions-section.test.tsx` for draft IDs and add failures, plus an integrated edit for omission/null. Update `companion-row.test.tsx` for exact PATCH, age zero, DELETE, API failure, and draft/focus retention.
- [x] Update `tests/e2e/features/profile.feature` and `tests/e2e/steps/profile.steps.ts` with add/delete reload checks and a new edit-and-clear scenario using the seeded scenario-owned companion. Arm API response waits before gestures.
- [x] Add `src/lib/services/companions.ts` and contract endpoints. Extend `deletion-records.ts` for companion, excluding it in `trip-cascade.ts`. Add collection POST and item PATCH/DELETE routes using `apiRoute` with replay enabled.
- [x] Migrate `companions-section.tsx` and `companion-row.tsx` to `useApiMutation`. Compare edits to the draft's starting values. Keep 44px targets, labels and icon titles, Escape dismissal, and focus on open/close. Remove companion actions/tests from `actions.ts` and `actions.test.ts`, and retire unused action types in `src/data/types.ts`.
- [x] Register service and `me/companions/**` under profile in `tests/e2e/feature-map.mjs`. Document three endpoints, validation, and replay in `docs/api-v1.md`.

**Acceptance Criteria**

- Given a signed-in traveler, when they add, edit, or remove a companion through Profile, then the matching v1 write succeeds and the result persists after reload.
- Given a companion with age and nationality, when the traveler clears age and saves, then age is empty after reload and nationality is preserved.

## Implementation Notes

- Profile adds companions by name. Age is optional on API creation and editable in Profile.
- Reuse the client UUID for unchanged retries, including conflicts. Editing the draft name creates a fresh UUID.
- Validate only changed fields in the editor so legacy values can stay untouched during a partial update.


## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| Blind: legacy value blocks partial edit | medium | patch | The editor's global validation rejected unchanged age or document values before the partial request reached the API. |
| Blind: typing during save | medium | patch | Inputs accepted edits while the success callback could close and discard them. |
| Blind: 409 draft ID reset | medium | patch | A lost response followed by a separate edit can turn a retry into a conflict. Rotating the ID lets a second companion be created from the same draft. |
| Blind: key validation overrides replay | medium | patch | Key validation ran before reading the replay or checking the tombstone. |
| Blind: only one document field error | low | patch | Two populated document fields produced a field error for only the first one. |
| Blind: successful keyed POST replay | low | patch | Existing tests covered positive unkeyed matching and keyed conflicts. A keyed success assertion checks that replay avoids a second write. |
| Blind: keyed DELETE replay | low | patch | Existing deletion tests used unkeyed writes. A keyed retry assertion checks that it avoids a second tombstone. |
| Blind: database-backed concurrency | low | reject | The service lock-order test and shared user-lock implementation cover the agreed invariant. Competing creates lock the same user row before the aggregate, so no race was reproduced or established by inspection. A separate concurrency harness exceeds the direct test correction. |
| Blind: live refresh and seeded age | low | patch | Reload could mask stale UI. A precondition confirms there was an age to clear. |
| Blind: empty PATCH body wording | low | patch | The endpoint validator requires a JSON object even for an ownership-only request. |
| Edge: key validation overrides 409 | medium | patch | Document-key validation ran before the tombstone and the replay check. |
| Edge: both document fields without encryption | low | patch | Validation marked only one of the two affected inputs. |
| Edge: embedded NUL | medium | patch | PostgreSQL text cannot store a NUL that passed companion text validation. |
| Edge: input changes during pending PATCH | medium | patch | The form closed on success without submitting input typed after the save. |
| Verification: conflict retry | low | patch | The earlier tests covered 500 and 422. The added 409 case verifies that an unchanged draft retains its ID to avoid duplicate creation. |
| Verification: live add and delete refresh | low | patch | Assertions after reload did not test immediate visible state. |

The intent audit confirmed the full write cutover and sparse PATCH behavior. The optional age field is validated in the POST contract, and Profile still adds by name.

## Verification

- Run targeted Vitest for the listed files plus API reference and feature-map checks, then affected Profile E2E.
- Run `build-validator` after targeted checks.

**Build-validator result:** PASS. ESLint, TypeScript, and production build passed. Coverage passed with 8,950 tests, 98.47% lines, 97.92% functions, and 94.82% branches. Affected E2E selected the full scope because of shared fixture data, and all 1,376 scenarios passed. All 33 targeted Profile scenarios passed after review fixes.
