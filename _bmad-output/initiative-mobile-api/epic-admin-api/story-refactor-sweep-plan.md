---
title: "Refactor sweep"
type: "refactor"
ticket: "9"
created: "2026-12-06"
status: "in-progress"
baseline_revision: "5d8dbddb61188101a98aaf909c4007ad690b07ab"
route: "full"
route_source: "auto"
risk: "medium"
review: ""
review_source: ""
lenses_ran: []
review_loop_iteration: 0
context: ["_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Stories 11.1-11.8 fixed patterns in some admin paths but left siblings on the old ones: five admin stores skip the session-version recheck under lock, six open a transaction without the deadline guard, `admin-users.ts` lets a failed `revalidatePath` turn a committed write into a 500, and four admin components swallow 401 or match errors on status alone. Two epic-11 deferred entries have no disposition, three deferred entries are done but not marked, and several files have grown past the size where a split is due.

**Approach:** Fix every sibling, close the two open deferred entries, record a disposition for every epic-11 finding, and do the behavior-neutral splits. Public contracts stay the same: no new codes, fields or endpoints. Docs change only to describe what the API already does.

**Decisions (2026-12-06, user):**
- `account-security.ts`: remove the A2 duplication (deferred L633-635) and split the file here, keeping a barrel.
- `tests/e2e/features/api.feature`: split here into per-domain feature files.
- The plan is kept whole (about 3,400 tokens) and not split into a follow-up.

**Branch:** `story/11-9-refactor-sweep` from the latest `feature/api-v1`; PR base `feature/api-v1`. Base branch: feature/api-v1. Build each story on its own branch created from the latest feature/api-v1; open its PR with feature/api-v1 as the base/target. Do not build or commit stories directly on feature/api-v1, and do not target main. After opening the PR, switch back to feature/api-v1; before creating the next story branch, pull the latest feature/api-v1.

## Boundaries & Constraints

**Always:**
- A session revoked between authentication and the store lock gets the store's existing `forbidden` answer (403), as `mfa-policy.ts` already gives.
- A lock wait past the request deadline rolls back with the documented 503 `deadline_exceeded`.
- When `revalidatePath` fails after a commit, the caller still gets the committed result.
- The splits (and the A2 dedupe before them) ship in their own commits, before any behavior change to the files they move. The old module path stays as a re-export barrel, so `vi.mock` paths keep working.

**Never:**
- No new error codes, fields, endpoints or activity events.
- No change to `endApiSession` or how sessions end.
- No change to the epic-12/13 entries (L641-651) or the MFA product decisions (L577, L595).
- Don't split `docs/api-v1.md`: `api-reference.test.ts` imports it raw as a single file.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Revoked mid-request | Admin's `session_version` bumped after `apiRoute` auth, before the store lock (password policy, retention, add user, role, setup link) | 403 `forbidden`, nothing written | Same as an admin demoted under lock |
| Lock wait outlasts deadline | Any of the six stores waiting on `lockAppAndUsersForUpdate` | 503 `deadline_exceeded`, rolled back | Retry is safe |
| Revalidate throws | Add, role, setup link or delete commits; `revalidatePath` throws | 200/201 with the committed body | Warning logged |
| Revalidate throws in a refusal | `adminFailure` maps a refusal; revalidate throws | The mapped 403/409 still returned | Warning logged |
| Signed out in admin UI | 401 on retention save, metric refresh, password-policy re-read after 409, activity load | Redirect via `authRedirectPath` | No "forbidden" or silent swallow |

</frozen-after-approval>

## Code Map

- `src/lib/password-policy-store.ts:82-100`, `src/lib/account-creation.ts:48-73`, `src/lib/account-role-changes.ts:39-70`, `src/lib/setup-link-regeneration.ts:33-60`, `src/lib/activity-retention.ts:40-63`: these lock the actor but never compare `session_version`. Copy the check from `mfa-policy.ts:72-83` (select `session_version`; `forbidden` when the actor's version is undefined or differs). Make the actor parameter `{ id, sessionVersion? }`, as `saveMfaPolicy` has it.
- Deadline guard missing at `password-policy-store.ts:92`, `mfa-policy.ts:51`, `account-creation.ts:61`, `account-role-changes.ts:52`, `setup-link-regeneration.ts:44`, `password-reset-issuance.ts:49`. Wrap each body as `activity-retention.ts:47-48` does (`guardTransactionDeadline` from `request-deadline.ts:46`). Outside an API request the guard is a no-op.
- Callers that pass the version: `admin-security.ts:64` (password policy), `admin-activity.ts:68` (retention), and `admin-users.ts` for add, role and setup link (`adminActor` at :34 already builds `{id, sessionVersion}`).
- `src/lib/services/admin-users.ts:47,88,138,179,241`: `revalidatePath` without protection. Add one `revalidateUsers()` that catches and logs, like `admin-security.ts:33-38`.
- `src/components/arrivo/activity-retention-settings.tsx:38,54-61`, `refreshable-metric.tsx:43`, `password-policy-settings.tsx:76`, `app-activity-viewer.tsx:74`: route 401 through `authRedirectPath`, as `delete-account-dialog.tsx` does. Keep the generic 403 in the activity viewer (story 4 rejected changing it).
- `activity-retention-settings.tsx:56-58` and `change-role-dialog.tsx:65-66` match errors on status only. Match on `code` (`stale` / `forbidden` / `not_found`), as story 2's dialog does. The reset and setup-link dialogs already run `authRedirectPath` first, so they're low risk. Record them as rejected.
- `tests/e2e/steps/unfinished-account-deletion.steps.ts:68`: uses `waitForServerActionResponse` for an API path. Use the API response wait that `api-admin.steps.ts` uses.
- `tests/e2e/feature-map.mjs:468-484` (`api-admin`): add the stores this plan edits (password-policy-store, mfa-policy, account-creation, account-role-changes, setup-link-regeneration, password-reset-issuance), so a store change selects `@feat:api-admin` as well as its UI feature.
- `docs/api-v1.md`:
  - Add `activity_unavailable` to the shared error table at :44-66.
  - The deletion endpoints at :1353-1375 need 401 and 429 lines, plus lost-response guidance modelled on :1390. A retried delete after a lost response gets 409 `stale`: re-read the preview, and a missing target means the delete succeeded.
- Split `src/lib/account-deletion.ts` (506 lines, 12 importers). The admin half (lines 285-506: `AdminActor`, fingerprint, `lockAndResolve`, `runAdminDeletion`, preview/delete as admin) moves to `account-deletion-admin.ts`. Export the shared `compareText` and `retryable`. The old path re-exports everything. The test splits the same way.
- Split `tests/e2e/steps/api-admin.steps.ts` (691 lines) per resource:
  - `api-admin-overview` (the session steps go here too)
  - `api-admin-deletion` (72-152)
  - `api-admin-policy` (160-270)
  - `api-admin-activity` (274-400)
  - `api-admin-users` (438-600)
  - `api-admin-links` (600-691)

  Add each stem to `API_STEP_STEMS` (`feature-map.mjs:38`). Steps register globally, so `api-admin.feature` doesn't change.
- `src/lib/services/account-security.ts` (456 lines, 16 importers; eight `/me/*` route tests `vi.mock` this path, so it stays as a barrel):
  - A2 dedupe:
    - The throttle pre-check plus `LockedOutError` at :124, :174, :289 and :392 should go through the existing `reserveCredentialAttempt` (:97) or a single helper.
    - The inline reset-link SQL at :208-210 should use `invalidateResetLinks` (:247-251).
    - The inline 401 at :67, :81 and :214 should use `revokedSession()` (:232).
    - `mfa_policy_unavailable` is built at both :243 and :402-406; make one builder.
  - Then split it into:
    - `account-sessions.ts`: `signOutEverywhere`, `removeTrustedDevice`.
    - `account-password.ts`: `changePassword`, `deleteAccount`, the budget-clear helper.
    - `account-mfa.ts`: start/confirm enrollment, `regenerateRecoveryCodes`, `disableMfa`.
    - The shared `guarded` deadline-transaction helper (:52) and the helpers above go in `account-security-internal.ts`.
  - `account-security.test.ts` (962 lines) splits to match. It becomes `account-sessions.test.ts`, `account-password.test.ts` and `account-mfa.test.ts`. The internal module gets its own `account-security-internal.test.ts` only if coverage of it through those three falls below the thresholds. Its `@/lib/account-deletion` mock (:69) goes only into the password test.
- `tests/e2e/features/api.feature` (3,086 lines, 285 scenarios) is tagged `@feat:api`, and every scenario shares a Background (`a scenario-owned checklist API item`).
  - Keep `api.feature` for the cross-cutting scenarios: metadata, replay, deadlines, cascade IDs.
  - Move each domain to `api-<domain>.feature` tagged `@feat:api-<domain>`. Derive the domains from the existing `api-*.steps.ts` stems and the inline tags (`@sharing-api`, `@invitation-*-api`, `@leave-trip-api`, `@collaboration-guards-api`, `@cover-search`): checklists, days/events, trip notes, documents/covers, sharing (with invitations, leave and collaboration guards), packing, trips/currency/reservations.
  - Don't reuse the existing stems `api-profile`, `api-account-security` or `api-admin`.
  - Copy the Background into each file unchanged, so setup stays identical.
  - Split the `api` FEATURE_MAP entry (`feature-map.mjs:96-~197`, about 94 globs) into one entry per new tag, by the scenarios each source serves. A source shared across domains lists every tag.
  - Update the `@feat:api` expectations in `scripts/feature-map.test.mjs` (:57, :81, :96, :116, :147) to the new tags. The metadata route stays `@feat:api`.
  - Scenario count across the files must still be 285.
- `src/lib/services/admin-users.test.ts`: the old action test "recorder can't schedule its write" (story 6 residual) has no service-level replacement. Add one.

## Tasks & Acceptance

**Execution:**

- [ ] Commit 1, A2 dedupe in `src/lib/services/account-security.ts`. Run `account-security.test.ts` and the `/me/*` route tests unchanged; they must pass with no test edits.
- [ ] Commit 2, splits only: run the moved tests unchanged after each move.
  - `src/lib/services/account-security.ts` → `account-sessions.ts`, `account-password.ts`, `account-mfa.ts` and `account-security-internal.ts`, with a barrel; tests split to match.
  - `src/lib/account-deletion.ts` → `account-deletion-admin.ts`, with a barrel; tests split to match.
  - `tests/e2e/steps/api-admin.steps.ts` → six `api-admin-*.steps.ts` files, registered in `API_STEP_STEMS`.
- [ ] Commit 3, `api.feature` split:
  - `tests/e2e/features/api.feature` → the cross-cutting `api.feature` plus the `api-<domain>.feature` files.
  - Split the `api` entry in `tests/e2e/feature-map.mjs`, and register the new account-security files under the features `account-security.ts` maps to today.
  - Update the expectations in `scripts/feature-map.test.mjs`.
  - Check the scenario count stays 285 with `grep -c "Scenario" tests/e2e/features/api*.feature`, excluding the profile, account-security and admin files.
- [ ] `src/lib/{password-policy-store,activity-retention,account-creation,account-role-changes,setup-link-regeneration}.test.ts` -- test first: a version mismatch or a missing version returns `forbidden` and writes nothing.
- [ ] Same tests plus `mfa-policy.test.ts` and `password-reset-issuance.test.ts` -- test first: the body runs under `guardTransactionDeadline` (statement_timeout set, `RequestDeadlineError` when the time is past).
- [ ] The six stores -- add the recheck and the guard. Pass `sessionVersion` from `admin-security.ts`, `admin-activity.ts` and `admin-users.ts`, and update `admin-security.test.ts`, `admin-activity.test.ts` and `admin-users.test.ts` call assertions.
- [ ] `src/lib/services/admin-users.test.ts` -- test first: a throwing `revalidatePath` still returns the committed result for add, role, setup link and delete, and the mapped error in `adminFailure`. Add the recorder-scheduling test. Then add `revalidateUsers()` in `admin-users.ts`.
- [ ] `src/components/arrivo/{activity-retention-settings,refreshable-metric,password-policy-settings,app-activity-viewer,change-role-dialog}.test.tsx` -- test first: a 401 redirects; 409 and 403 are matched on `code`. Then fix the components. No new E2E for these: the 401 path is an error branch, and story 2 set the precedent of covering it with component tests, since a session can't be revoked mid-click in a deterministic E2E.
- [ ] `tests/e2e/features/api-admin.feature` + `api-admin-deletion.steps.ts`: add scenarios where an admin deletes another finished user, and where an admin deletes a pending (unfinished) user, both over HTTP with scenario-owned users.
- [ ] `tests/e2e/steps/unfinished-account-deletion.steps.ts` -- switch to the API response wait.
- [ ] `tests/e2e/feature-map.mjs` -- add the stores to `api-admin`.
- [ ] `docs/api-v1.md` -- add the error-table row and the deletion 401/429 and lost-response guidance.
- [ ] `_bmad-output/initiative-mobile-api/deferred-work.md` -- add dispositions:
  - L653: other-user and pending E2E plus docs completed. The last-admin 409 and the 503 stay on route tests: the shared E2E DB always has another admin and an app_state row.
  - L657: completed, plus the sibling stores.
  - L587: completed by 11.5 (`8d61d0c7`).
  - L639: completed by 11.1 (`6ecefaeb`).
  - L304: completed by #589.
  - L509: still deferred, per epic decision.
  - L635: completed (A2 dedupe and split).
  - L568: run `npx vitest run src/components/arrivo/regenerate-setup-link-dialog.test.tsx` 20 times in a shell loop. If it's stable, mark it resolved by the 11.8 rewrite. Otherwise record it as still open.
  - Add entries for the unlogged residuals: story 4 native auth (epic 13), story 7 last-admin E2E (rejected, same reason as L653), the reset and setup-link dialogs' status-only 409 (rejected), and each oversized file logged rather than split.
- [ ] `_bmad-output/initiative-mobile-api/epic-admin-api/story-manage-security-policies-through-the-api-plan.md` -- status `done`, record PR #653.

**Acceptance Criteria:**

- Given an admin whose session was revoked after authentication, when any admin store takes its lock, then nothing is written and the answer is 403.
- Given each epic-11 deferred or residual finding, when `deferred-work.md` is read, then each has a dated disposition naming the branch, the commit or the reason.
- Given the splits, when the moved unit tests and `scripts/feature-map.test.mjs` run unchanged against the barrels, then they pass.
- Given a signed-out admin, when they act in the retention, metrics, policy, activity or role UI, then they are sent to sign-in instead of seeing "forbidden" or nothing.

## Design Notes

Oversized-file candidates (the disposition is filled in when the plan is built):

| File | Lines | Recommendation | Disposition |
| --- | --- | --- | --- |
| `src/lib/account-deletion.ts` | 506 | Move the admin half out; keep a barrel | Split here |
| `tests/e2e/steps/api-admin.steps.ts` | 691 | Six per-resource files | Split here |
| `src/lib/services/account-security.ts` | 456 | A2 dedupe, then sessions / password / MFA files with a barrel | Split here |
| `tests/e2e/features/api.feature` | 3086 | Cross-cutting `api.feature` plus per-domain files (epic 3 retro F-1 trigger at about 2000) | Split here |
| `docs/api-v1.md` | 1437 | None: under 1500, and `api-reference.test.ts` reads it as one file. If it grows, cut at `## Admin` | No split |
| `tests/e2e/feature-map.mjs` | 1611 | Optional per-area modules; low value for config | Logged |
| `src/lib/services/admin-users.ts` | 263 | None: cohesive and under 400 | No split |
| `src/components/arrivo/delete-account-dialog.tsx` | 255 | None: at the guideline | No split |

## Verification

**Commands:**

- `npx vitest run src/lib/password-policy-store.test.ts src/lib/activity-retention.test.ts src/lib/account-creation.test.ts src/lib/account-role-changes.test.ts src/lib/setup-link-regeneration.test.ts src/lib/mfa-policy.test.ts src/lib/password-reset-issuance.test.ts src/lib/account-deletion*.test.ts src/lib/services/admin-*.test.ts src/components/arrivo/{activity-retention-settings,refreshable-metric,password-policy-settings,app-activity-viewer,change-role-dialog}.test.tsx scripts/feature-map.test.mjs` -- expected: pass
- `npm run test:e2e:affected` -- expected: pass (api-admin, the new api-<domain> features, and the account-security and admin UI features the moved sources map to)

**Pending:** none. The L568 flake recurred under full-suite load (regenerate-setup-link-dialog asserted enabled before pending cleared); fixed in the test with `waitFor`, so L568 is completed, not just rerun.

**Build-validator result:** LINT PASS; TSC PASS; BUILD PASS; COVERAGE PASS (580 files, 9335 tests; lines 98.54%, functions 98.01%, branches 95.05%); E2E PASS, run by tag because `test:e2e:affected` saw a clean tree and only the last test-only commit (NONE): `@feat:` admin features, 167 of 168 passed, the one failure (the new pending-user deletion scenario read the id after the account was gone) was fixed and `@feat:api-admin` reran 29 of 29.
