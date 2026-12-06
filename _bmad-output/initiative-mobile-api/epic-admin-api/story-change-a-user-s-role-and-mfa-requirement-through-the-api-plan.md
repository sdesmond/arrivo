---
title: "Change a user's role and MFA requirement through the API"
type: "feature"
ticket: "7"
created: "2026-12-05"
status: "built"
baseline_revision: "e44ba736ac7c04bcd498e5d61d099f8f90bd7f5a"
route: "full"
route_source: "auto"
risk: "medium"
review: "quick"
review_source: "pinned"
lenses_ran: ["quick"]
review_loop_iteration: 0
followup_review_recommended: false
context: ["{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** Changing a user's role and setting a per-user MFA requirement run through server actions (`changeUserRoleAction`, `saveUserMfaRequirement`), so a native client cannot do either.

**Approach:** Move both into `src/lib/services/admin-users.ts` behind `PUT /api/v1/admin/users/:id/role` and `PUT /api/v1/admin/users/:id/mfa-requirement`, reusing the `admin: true` guard and `adminFailure`-style mapping. Switch `change-role-dialog` and `user-mfa-requirement` to `api()`, move the E2E waits, document and register both, and delete both actions and their tests.

## Boundaries & Constraints

**Always:** Branch `story/11-7-role-mfa-requirement-api` from latest `feature/api-v1`; PR base `feature/api-v1`; switch back after opening. Tests first. Role: service calls `changeUserRole(db, actor.userId, ...)`, then `revalidatePath("/admin/users")`, then `RoleChanged` activity only when `changed`; returns `{userId, role, changed}`. MFA requirement: service calls `saveMfaPolicyAsAdmin(actor, {required, expected, targetUserId})` (already revalidates, maps stale 409 / forbidden / 503). Non-admin 403 `forbidden`, no `requiredRole`. `:id` is `z.uuid()`. Neither endpoint takes extra mapping beyond the table; no `Idempotency-Key` refusal (a repeat is a no-op or stale 409).

**Never:** Change `src/lib/account-role-changes.ts` or `src/lib/mfa-policy.ts`. Touch the instance-wide `PUT /security/mfa-policy`. Move password-reset or setup-link actions (story 8).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Role change | admin, member target, `{role:"admin"}` | 200 `{userId, role, changed:true}`, one `RoleChanged` event | — |
| Same role | target already holds role | 200 `changed:false`, no event | — |
| Last admin | demote only finished admin | 409 `conflict`, message "Make another user an admin first." | dialog shows message |
| Unfinished | promote pending account | 409 `conflict` | dialog shows message |
| Invalid role | `{role:"owner"}` | 422 `validation_failed`, `fields.role` | dialog generic message |
| Unknown user | valid uuid, no row | 404 `not_found` | dialog generic message + `router.refresh()` |
| Admin lost / app not ready | store `forbidden` / `app-unavailable` / `retry` | 403 `forbidden` / 503 `app_unavailable` / `retry_later` | dialog generic message; refresh on 403/404 |
| MFA set | admin, `{required:true, expected:false}` | 200 `{required:true}` | — |
| MFA stale | `expected` differs | 409 `conflict`, `stale:true` | control shows stale message |
| Non-admin / signed out | member; no session | 403 no `requiredRole`; 401 | — |

</intent-contract>

## Code Map

- `src/app/(app)/admin/users/actions.ts:90-124` -- delete `changeUserRoleAction` and `saveUserMfaRequirement`; drop now-unused imports (`changeUserRole`, `saveMfaPolicyAsAdmin`, `AdminForbiddenError`, `ApiError`, `ValidationFailedError`, `MfaPolicySaveResult`, `ChangeUserRoleResult`, `UserRole`). `actions.test.ts:203-330` ("changeUserRoleAction", "MFA policy save") and mocks for `account-role-changes`/`admin-security` deleted.
- `src/lib/account-role-changes.ts` -- `changeUserRole(db, actorId, {targetUserId, role})` → `ChangeUserRoleOutcome`; reuse unchanged. `ChangeUserRoleResult` in `src/data/types.ts:371` becomes unused in the app: remove it if nothing imports it (`ChangeUserRoleOutcome` references it via `Extract`; keep or inline).
- `src/lib/services/admin-users.ts` + `.test.ts` -- add `changeAdminUserRole(actor, targetUserId, role)` and `saveAdminUserMfaRequirement(actor, targetUserId, input)`. Role failure map: `Forbidden` → `AdminForbiddenError`; `NotFound` → `ApiError` 404 `not_found`; `LastAdmin` → `ConflictError("Make another user an admin first.")`; `UnfinishedAccount` → `ConflictError`; `InvalidRole` → `ValidationFailedError(msg, {role:[msg]})`; `AppUnavailable`/`Retry` → `AdminUnavailableError`. MFA delegates to `admin-security.ts:saveMfaPolicyAsAdmin`.
- `src/lib/api/contract/admin.ts` + `admin.test.ts` -- `changeUserRole` (PUT `/api/v1/admin/users/:id/role`, params `{id: z.uuid()}`, body `z.strictObject({role: z.string()})`, result `{userId, role, changed}`) and `saveUserMfaRequirement` (PUT `/api/v1/admin/users/:id/mfa-requirement`, body `z.strictObject({required: z.boolean(), expected: z.boolean()})`, result `{required: boolean}`).
- `src/app/api/v1/admin/users/[id]/role/route.ts`, `mfa-requirement/route.ts` (+ `route.test.ts` each) -- `apiRoute(..., {admin: true, requireJsonBody: true})`. Pattern: `users/[id]/delete/route.ts`, `security/mfa-policy/route.ts`.
- `src/components/arrivo/change-role-dialog.tsx` + `.test.tsx` -- replace action with `api(changeUserRole)`; map `ApiClientError`: `authRedirectPath` first (`router.push`); 409 shows `error.message`; 404 or 403 → generic + `router.refresh()`; anything else generic. Drop `unstable_rethrow`, `RoleChangeFailure`. Pattern: `add-user-dialog.tsx`.
- `src/components/arrivo/mfa-policy-settings.tsx` -- export a shared `saveRequirement(request, signIn)` mapper from `saveInstancePolicy`'s body (auth redirect, 403 forbidden, 409 stale, 422 invalid, `key_unavailable`, else unavailable); instance path calls it with `saveMfaPolicy`. `user-mfa-requirement.tsx` + `.test.tsx` -- use `useRouter` and call it with `saveUserMfaRequirement`; mocks switch from the action to `@/lib/api/client`.
- `tests/e2e/steps/app-users.steps.ts:37,57`, `mfa-policy.steps.ts:97-114` -- wait via `waitForApiResponse` (`PUT /api/v1/admin/users/:id/role`; per-user MFA path needs the target id: use `account(registry).id`); self-demotion step awaits the PUT, then the existing `/profile` redirect assertion.
- `tests/e2e/features/api-admin.feature` + `steps/api-admin.steps.ts` -- scenarios: admin promotes a member (200, role persisted) then same role `changed:false`; last admin demotion 409; unknown user 404; invalid role 422; MFA requirement set then stale 409; non-admin 403 on both.
- `tests/e2e/feature-map.mjs` -- `admin-users.ts`, contract, `api/v1/admin/users/**` already map to `app-users` and `mfa-policy` features; confirm `api-admin` and `mfa-policy`/`app-users` entries cover the new route dirs and `mfa-policy-settings.tsx`; `scripts/feature-map.test.mjs` verifies.
- `docs/api-v1.md` -- two headings under `## Admin` after `POST /users`: `PUT /api/v1/admin/users/:id/role`, `PUT /api/v1/admin/users/:id/mfa-requirement`.

## Tasks & Acceptance

**Execution:**

- [ ] `admin-users.test.ts`, `contract/admin.test.ts`, both `route.test.ts`, `change-role-dialog.test.tsx`, `user-mfa-requirement.test.tsx` -- failing tests: matrix above, dialog API paths -- tests first
- [ ] `admin-users.ts`, contract, two routes -- services and endpoints
- [ ] `change-role-dialog.tsx`, `mfa-policy-settings.tsx`, `user-mfa-requirement.tsx`, `actions.ts`, `actions.test.ts` -- switch to `api()`; delete both actions and their tests
- [ ] E2E steps, `api-admin.feature` + steps, `feature-map.mjs` -- waits, API scenarios, registration
- [ ] `docs/api-v1.md` -- endpoints

**Acceptance Criteria:**

- Given `app-users.feature` and `mfa-policy.feature` on the production build, when the dialog and per-user switch save, then all scenarios pass waiting on API responses; `app-role-service` and `account-menu` still pass.
- Given the only finished admin, when demoted through the API, then 409 `conflict` and the role is unchanged.
- Given an unfinished account, when made admin, then 409 `conflict`.
- Given an unknown user id, then 404 `not_found`; given an invalid role, then 422 `validation_failed`.
- Given a stale `expected`, when the MFA requirement is saved, then 409 `conflict` with `stale: true`.
- Given a member, when either endpoint is called, then 403 `forbidden` without `requiredRole`.

## Implementation Notes

## Plan Change Log

## Review Triage Log

### 2026-12-05 — Review pass

- verdicts: 3 findings — high 0, medium 0, low 1, false 0 (2 rejected low)
- findings:
  - `[low]` `patch` mfa-requirement doc omits that an unknown target user answers 403 — doc line reworded
  - `[low]` `reject` Role and mfa-requirement docs omit 401 — the Admin section intro already states signed-out callers get 401; neighbouring sections follow the same style
  - `[low]` `reject` Shared `saveRequirement` mapper has no per-user test — the instance path already exercises the mapper in `mfa-policy-settings.test.tsx`; the per-user control only passes a different request

## Design Notes

Commits: service+contract+routes, UI switch and action deletion, E2E, docs. Unfinished-account promote is not reachable from the UI; the 409 message is shown as is.

## Verification

**Commands:**

- `npx vitest run src/lib/services/admin-users.test.ts src/lib/api src/components/arrivo/change-role-dialog.test.tsx src/components/arrivo/user-mfa-requirement.test.tsx src/components/arrivo/mfa-policy-settings.test.tsx "src/app/api/v1/admin" "src/app/(app)/admin/users"` -- expected: pass
- `npm run test:e2e:affected` -- expected: app-users, mfa-policy, api-admin pass
- `build-validator` -- expected: lint, TypeScript, build, coverage, affected E2E pass

**Build-validator result:** PASS. Lint, TypeScript and production build passed. Coverage passed (576 files, 9240 tests; lines 98.51%, functions 98%, branches 94.99%). Affected E2E expanded to the broad set because `feature-map.mjs` changed: 1042 scenarios passed. Review patch was docs-only.

## Auto Run Result

- Summary: `PUT /api/v1/admin/users/:id/role` and `PUT /api/v1/admin/users/:id/mfa-requirement` replace `changeUserRoleAction` and `saveUserMfaRequirement`; dialog and per-user switch use `api()`; actions and their tests deleted; docs updated.
- Review: 1 low patched (docs), 2 low rejected. Follow-up review recommended: false.
- Deviation: last-admin 409 is covered by service and route tests, not E2E, because the shared E2E DB always has baseline admin `e2e`; an unfinished-account 409 scenario replaced it.
- Residual risks: `ChangeUserRoleResult` kept in `src/data/types.ts` (still imported by `app-role-service.steps.ts`); unknown MFA target answers 403, documented.

