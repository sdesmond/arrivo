---
title: "Delete an account as admin through the API"
type: "feature"
ticket: "2"
created: "2026-12-04"
status: "built"
baseline_revision: "a85ac975f5d37ae268c098229fb6bb85531ed7a0"
route: "full"
route_source: "auto"
risk: "high"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: ["{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Admin account deletion runs through two server actions (`previewAccountDeletionAction`, `deleteAccountAction`), so a native client cannot preview or delete a user. Admin failure reasons `app-unavailable` and `retry` have no API mapping, and stories 3-8 need one.

**Approach:** Move both actions into `src/lib/services/admin-users.ts` behind `GET /api/v1/admin/users/:id/deletion` and `POST /api/v1/admin/users/:id/delete`, reusing the `admin: true` guard. Own the shared admin failure mapping, switch the admin dialog and E2E waits to the API, and delete both actions.

## Boundaries & Constraints

**Always:** Branch `story/11-2-admin-account-deletion-api` from latest `feature/api-v1`; PR base `feature/api-v1`; switch back after opening. Preview is read-only and returns the keyed stateless fingerprint unchanged (`adr-admin-deletion-uses-keyed-stateless-outcome-fingerprints`). `Changed`, including a missing target, is 409 `conflict` with `stale: true`; no 404. Last-admin is 409 `conflict` without `stale`. Committed deletion runs `runAccountDeletionEffects` after commit, then `revalidatePath("/admin/users")`; effect failures never undo it. Self-deletion ends the session via `endApiSession` and returns `{signedOut, redirectTo}`. Non-admin 403 `forbidden`, no `requiredRole`. Tests first.

**Never:** Change `src/lib/account-deletion.ts` outcomes, fingerprint or locking. Return trip or successor identities. Edit applied migrations (none needed). Add other admin endpoints. Touch `/api/v1/me/delete`. Accept `Idempotency-Key`.

## I/O & Edge-Case Matrix

| Scenario                 | Input / State                            | Expected Output / Behavior                                       | Error Handling                   |
| ------------------------ | ---------------------------------------- | ---------------------------------------------------------------- | -------------------------------- |
| Preview                  | admin, completed or pending target       | 200 `AdminDeletionPreview` (counts, fingerprint); nothing writes | —                                |
| Delete                   | admin, matching fingerprint              | 200 `{userId, username}`; effects run; Users revalidated         | —                                |
| Delete self              | admin deletes own id                     | 200 `{signedOut:true, redirectTo:"/sign-in"}`, cookie expired    | next call 401                    |
| Outcomes moved / missing | stale fingerprint or unknown target      | 409 `conflict`, `stale: true`, nothing written                   | dialog re-reads preview          |
| Last admin               | target is only finished admin            | 409 `conflict` (no `stale`)                                      | dialog toast                     |
| Admin lost access        | store returns `forbidden`                | 403 `forbidden`, no `requiredRole`                               | dialog refreshes Users           |
| App not set up / busy    | `app-unavailable` / `retry`              | 503 with distinct codes                                          | dialog shows retryable error     |
| Non-admin / signed out   | member / no session                      | 403 `forbidden` / 401 `unauthenticated`                          | —                                |
| Bad body                 | missing or non-string fingerprint, bad id| 422 `validation_failed`                                          | —                                |

</frozen-after-approval>

## Code Map

- `src/app/(app)/admin/users/actions.ts:95-141` -- the two actions to delete; `REFRESH_MESSAGES`-style `REFRESHES_USERS` set stays only if other actions use it. Sibling actions (add user, roles, MFA) stay for stories 3-8. `actions.test.ts:116-300` ("account deletion actions") deleted with them.
- `src/lib/account-deletion.ts:482-510` -- `previewAccountDeletionAsAdmin` / `deleteAccountAsAdmin(db, {id, sessionVersion}, targetId, fingerprint)`; reuse unchanged. `AdminDeletionFailure`, `AdminDeletionPreview`, `DeleteAccountAsAdminResult` live in `src/data/types.ts:948-980`.
- `src/lib/account-deletion-effects.ts` -- `runAccountDeletionEffects(summary, {type, actor, target})`; event type `AccountDeletedByAdmin` vs `PendingAccountDeleted` by `outcome.setupComplete`.
- `src/lib/services/admin-users.ts` (new) + `.test.ts` -- `previewAdminAccountDeletion(actor, id)` and `deleteAdminAccount(actor, id, fingerprint)`. Maps reasons: `Forbidden` -> `AdminForbiddenError`; `Changed` -> 409 `conflict` `stale:true`; `LastAdmin` -> 409 `conflict`; `AppUnavailable`, `Retry` -> `AdminUnavailableError(reason)`, shared with stories 3-8. Pattern: `services/account-security.ts:118-158` (`deleteAccount`, `endApiSession`).
- `src/lib/api/errors.ts` + `errors.test.ts` -- add `AdminUnavailableError` (like `AdminForbiddenError`), mapped in `errorResponse` to 503 `app_unavailable` / `retry_later` with "nothing was changed" messages; test both in `errors.test.ts`.
- `src/lib/api/contract/admin.ts` + `admin.test.ts` -- add `previewAdminDeletion` (GET `/api/v1/admin/users/:id/deletion`, params `{id: z.uuid()}`) and `deleteAdminAccount` (POST `/api/v1/admin/users/:id/delete`, body `z.strictObject({fingerprint: z.string().min(1)})`, result `{userId, username} | SessionEnded`).
- `src/app/api/v1/admin/users/[id]/deletion/route.ts`, `.../delete/route.ts` (+ `route.test.ts` each) -- `apiRoute(contract, ..., {admin: true})`; delete route `requireJsonBody: true`. Pattern: `src/app/api/v1/me/delete/route.ts`.
- `src/components/arrivo/delete-account-dialog.tsx` + `.test.tsx` (310 lines) -- replace both action calls with `api()`; map `ApiClientError` (403 -> Forbidden message, 409+`stale` -> re-GET preview then `showReview(preview, true)` after a delete or Changed message after a preview, 409 non-stale -> last-admin message, 503 -> retry copy); on `signedOut` result `router.push(redirectTo)`; keep `unstable_rethrow`-free. `app-users-list.test.tsx` mocks the actions at :6-16, :76, :90, :194 -- repoint to `@/lib/api/client`.
- `tests/e2e/steps/admin-account-deletion.steps.ts` (:124-145 route intercept `**/admin/users**`, :187 wait), `unfinished-account-deletion.steps.ts` (:46, :63), `integrated-recovery-and-deletion.steps.ts` -- switch to waiting on `/api/v1/admin/users/` responses and fetch-intercept the preview GET; keep direct `previewAccountDeletionAsAdmin` fixtures.
- `tests/e2e/features/api-admin.feature` + `steps/api-admin.steps.ts` -- scenario: admin self-deletion expires session cookie, follow-up `apiClient()` call is 401 (fixtures via `scenario`).
- `tests/e2e/feature-map.mjs` -- add `src/lib/services/admin-users.ts` and the new route/contract paths to `api-admin`, `admin-account-deletion`, `unfinished-account-deletion`, `integrated-recovery-and-deletion`, `deletion-concurrency` where the actions were mapped (`:296-324, :369, :496, :596-604`); drop `actions.ts` mappings only if still covered by siblings. `scripts/feature-map.test.mjs` verifies.
- `docs/api-v1.md` -- add two headings under `## Admin` (after the overview section at :1259); add 503 `app_unavailable` / `retry_later` rows to the error table (:42-62). `api-reference.test.ts` enforces headings.

## Tasks & Acceptance

**Execution:**

- [ ] `admin-users.test.ts`, `contract/admin.test.ts`, both `route.test.ts`, `errors.test.ts`, `delete-account-dialog.test.tsx`, `app-users-list.test.tsx` -- write failing tests: matrix above, mapper codes, dialog API paths -- tests first
- [ ] `src/lib/services/admin-users.ts`, contract, two route files -- service, mapping, endpoints
- [ ] `delete-account-dialog.tsx` -- switch to `api()` with refresh on 403/409; delete both actions and their tests
- [ ] E2E steps (three files), `api-admin.feature` + steps, `feature-map.mjs` -- waits, self-delete scenario, registration
- [ ] `docs/api-v1.md` -- endpoints and error codes

**Acceptance Criteria:**

- Given `admin-account-deletion.feature` (12 scenarios), `unfinished-account-deletion.feature` and `integrated-recovery-and-deletion.feature` on the production build, when the dialog reviews and deletes, then all pass waiting on API responses.
- Given an admin deleting their own account through the API, when the response arrives, then the session cookie is expired and the next `apiClient()` call is 401.
- Given a stale fingerprint or missing target, when `POST .../delete`, then 409 `stale: true` and nothing is deleted.
- Given the last finished admin, when deleted, then 409 `conflict` without `stale`.
- Given `app-unavailable` or `retry` from the store, when mapped, then 503 with `app_unavailable` / `retry_later`.
- Given a signed-in member, when either endpoint is called, then 403 `forbidden` without `requiredRole`.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| Preview GET ignores 401 (3 lenses) | medium | patch | `loadReview` skipped `authRedirectPath`; now redirects, tested |
| Re-read after stale 409 swallows 401 | low | patch | now redirects on auth failure |
| 403/409 matched by status only | medium | patch | now matched on `code`; MFA 403 goes to enrollment |
| Effects failure turns committed delete into 500 | medium | patch | effects wrapped; session still ends; tested |
| `adminFailure` default branch | low | patch | explicit cases for both 503 reasons |
| Unused import in admin-account-deletion steps | low | patch | removed |
| feature-map glob too broad | low | patch | narrowed to `admin/users/**` |
| unfinished steps wait never matches API POST | false | reject | helper matches POST + URL only, no next-action check |
| Thin HTTP E2E, undocumented shared failures and retry guidance | medium | defer | logged in deferred-work.md |
| `isLost` broad; dialog test mocks `api()` | low | reject | unlikely in use, fix adds branches |

## Design Notes

Branch/PR: `story/11-2-admin-account-deletion-api` -> `feature/api-v1`; verify base before opening PR. Commits: service+contract+routes, dialog switch and action deletion, E2E, docs.

Error codes `app_unavailable` and `retry_later` are plan choices (the epic only names the reasons); both 503 with "nothing was changed". The 409 stale body carries no preview, so the dialog re-reads `GET .../deletion` to show the new outcome, preserving today's "confirm again" flow without leaking identities through an error body.

## Verification

**Commands:**

- `npx vitest run src/lib/services/admin-users.test.ts src/lib/api src/components/arrivo/delete-account-dialog.test.tsx src/components/arrivo/app-users-list.test.tsx "src/app/api/v1/admin"` -- expected: pass
- `npm run test:e2e:affected` -- expected: the four deletion features and `api-admin` pass
- `build-validator` -- expected: lint, TypeScript, build, coverage, affected E2E pass

**Build-validator result:** PASS after review patches. Lint PASS; TypeScript PASS; production build PASS; coverage PASS (9115 tests, lines 98.5%, branches 94.93%); affected E2E PASS.

**Manual checks (if no CLI):**

- As admin in `/admin/users`, open delete on a user; confirm requests go to `/api/v1/admin/users/<id>/deletion` then `/delete`.
