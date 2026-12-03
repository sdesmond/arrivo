---
title: "Change password through the API"
type: "feature"
ticket: "3"
created: "2026-12-03"
status: "built"
baseline_revision: "5f741fbb0825eeb005ef4e5f87b5fcdb0565d390"
route: "full"
route_source: "auto"
risk: "high"
review: "thorough"
review_source: "auto"
lenses_ran: []
review_loop_iteration: 0
context: ["{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md", "{project-root}/docs/api-v1.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Changing the password is a server action (`changePassword`) that ends the session through a redirecting `signOut`, so the mobile client cannot use it. Stories 4-6 also need a 429 lockout code the API does not have.

**Approach:** `PUT /api/v1/me/password` runs the same checks and transaction from `account-security.ts` and ends the session with `endApiSession`. Add `locked_out` (429 + `Retry-After`) to the error layer and docs. The web dialog calls it through `api()`; the action and its tests are deleted.

## Boundaries & Constraints

**Branch:** build on `story/10-3-change-password-api` (from the updated `feature/api-v1`); PR base `feature/api-v1`, verified before opening; switch back to `feature/api-v1` after.

**Always:** Keep the action's order: `pwchange` throttle, then per-request `readPasswordPolicy`, then policy check, then bcrypt hash outside the transaction, then version lock, current-password compare, update with session-version bump and `totpPendingSecret` cleared, trusted-device purge, reset/recovery authorization invalidation, all in one transaction. Wrong current password calls `recordFailure`; success calls `clearFailures`. `PasswordChanged` activity is recorded before `endApiSession("/sign-in?notice=password-changed")`, with no logout event. A session revoked after authentication is 401 `unauthenticated`. No `Idempotency-Key`. Document and register the endpoint in `docs/api-v1.md` in the same change.

**Never:** Other group C flows (MFA, recovery codes, deletion), account-setup/reset/recovery actions, `user_sessions`, native UI, changes to throttle policy or `readPasswordPolicy` semantics. Do not log or echo either password.

## I/O & Edge-Case Matrix

| Scenario            | Input / State                                  | Expected Output / Behavior                                                                         | Error Handling                                         |
| ------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Success             | Correct current, new password meets policy     | 200 `{ signedOut: true, redirectTo }`, session cookie expired, hash updated, devices purged, activity recorded | No error expected                                      |
| Locked out          | `pwchange` throttle locked                     | 429 `locked_out`, `Retry-After` seconds, message from `lockoutMessage`                             | Nothing read or written                                |
| Policy refused      | New password fails the current policy          | 422 `validation_failed`, `fields.newPassword`, body carries `policy`                               | No bcrypt, no throttle failure                         |
| Policy unavailable  | `readPasswordPolicy` throws                    | 503 `password_policy_unavailable`                                                                  | No hash, no write                                      |
| Wrong current       | Current password does not match                | 422 `validation_failed`, `fields.currentPassword`; `recordFailure` called                          | Nothing changed                                        |
| No password set     | Account has no `passwordHash`                  | 422 `validation_failed`, `fields.currentPassword`; no failure recorded                             | Nothing changed                                        |
| Version race        | Session version bumped between auth and lock   | 401 `unauthenticated`                                                                              | `lockCurrentSecurityVersion` false; no failure recorded |
| Anonymous           | No session                                     | 401 `unauthenticated`                                                                              | Existing `apiRoute` path                               |

</frozen-after-approval>

## Code Map

- `src/app/(app)/profile/actions.ts:32-98` -- `changePassword` to move and delete; drop imports only it used (`trustedDevices`, `credentialAuthorizations`, `bcrypt` stays for `deleteAccount`, `sql`, `PASSWORD_BCRYPT_COST`, `PASSWORD_POLICY_UNAVAILABLE_ERROR`, `validatePasswordAgainstPolicy`, `readPasswordPolicy`, `lockCurrentSecurityVersion`, `ChangePasswordResult`, `PasswordPolicy`, `SignInNotice`). `data/types.ts` `ChangePasswordResult` is deleted once unused.
- `src/lib/services/account-security.ts` -- add `changePassword(actor, { currentPassword, newPassword })` beside `signOutEverywhere`; reuse `lockCurrentSecurityVersion`, `endApiSession`, `recordActivity`, `auth-throttle`, `password-policy`.
- `src/lib/api/errors.ts` -- add `LockedOutError { retryAfterSeconds }` (class, like `RateLimitError`) mapped to 429 `locked_out` with `Retry-After`; add optional `policy` to the error envelope (and `ApiClientError`, `client.ts:98`) for the 422. `rate_limited` mapping stays.
- `src/lib/api/contract/account-security.ts` -- `changePassword` endpoint: `PUT /api/v1/me/password`, params `{}`, strict body `{ currentPassword, newPassword }`, both non-empty strings capped by `isWithinSignInPasswordLimit` (`validation-limits.ts`) so bcrypt never sees junk; policy rules stay in the service.
- `src/app/api/v1/me/password/route.ts` -- new; `apiRoute(contract, ...)` like `me/sessions/route.ts`, no idempotency.
- `src/app/(app)/profile/change-password-dialog.tsx` -- `startTransition(changePassword)` becomes `useApiMutation` (as `security-section.tsx`); `expectedCodes` `validation_failed`, `locked_out`, `password_policy_unavailable`; field focus from `error.fields`; `policy` refreshes the checklist; success navigates via `signedOut` (hook, `use-api-mutation.ts:103`).
- `tests/e2e/steps/password-policy.steps.ts:260-336,440-468` -- `FlowDriver.postPath` for `profile` becomes `/api/v1/me/password` (method PUT); the "refused" step expects 200 for form posts but 422 here, the "accepted" step `<400` already fits. Add a per-driver `refusedStatus`.
- `tests/e2e/steps/app-activity.steps.ts:314-325`, `profile.steps.ts:464-472` -- wait on the PUT response instead of the server action.
- `tests/e2e/steps/password-reset.steps.ts:319-371` -- race: wait on PUT; the loser is 401, so the old "Session expired" text becomes a `/sign-in` landing like the device race (`:446`).
- `tests/e2e/features/api-account-security.feature`, `steps/api-account-security.steps.ts` -- add password scenarios.
- `tests/e2e/feature-map.mjs` -- sessions/devices route entries (`:199`, `:342`, `:609`, `:941`, `:962`) list account-security files; add `src/app/api/v1/me/password/route.ts` to each.
- `docs/api-v1.md:56` error table, `:337` Account security -- add `locked_out`, `password_policy_unavailable` rows and a `### PUT /api/v1/me/password` section.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/services/account-security.test.ts` -- I/O matrix rows (lockout, policy unavailable, policy refused, wrong current with `recordFailure`, no password, false lock with no failure, success order incl. activity before `endApiSession`) -- tests first; use global `next/headers` mock
- [ ] `src/lib/api/errors.test.ts`, `client.test.ts`, `contract/account-security.test.ts`, `src/app/api/v1/me/password/route.test.ts`, `change-password-dialog.test.tsx`, `actions.test.ts`, `page-client.test.tsx`, `account-section.test.tsx` -- `locked_out` + `Retry-After`, `policy` passthrough, contract bounds, route wiring without idempotency, dialog via API (field focus, policy refresh, lockout message, navigate on success), action tests and mocks removed
- [ ] `src/lib/api/errors.ts`, `client.ts` -- `locked_out`, `policy` envelope field
- [ ] `src/lib/services/account-security.ts` -- `changePassword` -- service layer
- [ ] `src/lib/api/contract/account-security.ts`, `src/app/api/v1/me/password/route.ts` -- `PUT /api/v1/me/password` -- endpoint
- [ ] `src/app/(app)/profile/change-password-dialog.tsx`, `actions.ts`, `src/data/types.ts` -- switch to the API, delete the action and unused type -- web consumes it
- [ ] `docs/api-v1.md` -- error table rows and endpoint section
- [ ] `tests/e2e/features/api-account-security.feature`, `steps/api-account-security.steps.ts` -- lockout 429 + `Retry-After`, policy 422 body, wrong current 422, success clears cookie and next call is 401, anonymous 401
- [ ] `tests/e2e/steps/password-policy.steps.ts`, `app-activity.steps.ts`, `profile.steps.ts`, `password-reset.steps.ts` -- PUT waits, 422 refusal status, race loser lands on sign-in
- [ ] `tests/e2e/feature-map.mjs` -- register the route under the entries above

**Acceptance Criteria:**

- Given profile.feature "change-password", password-policy.feature profile flow across policy slots, app-activity.feature `PasswordChanged` and the password-reset "password change waiting for the account lock" race, when run on the production build, then all pass.
- Given the throttle is locked, when `PUT /api/v1/me/password` runs, then it is 429 `locked_out` with `Retry-After`.
- Given a successful change, when it returns, then the session cookie is expired and a follow-up API call is 401.

## Implementation Notes

## Plan Change Log

## Review Triage Log

- Fixed: bcrypt 72-byte refusal had lost its unit test; added to `account-security.test.ts`.
- Deferred (pre-existing ordering the frozen intent keeps; throttle policy is out of scope): concurrent guesses can pass `checkThrottle` before `recordFailure`; bcrypt hash runs before the current-password check; `clearFailures` throwing after commit gives a 500.
- Rejected: `locked_out` vs `rate_limited` stay separate by design; `profile.steps.ts` already waits for the sign-in URL, so it needs no PUT wait; the E2E throttle insert targets a fresh per-scenario user; `ApiError` positional `policy` follows the existing constructor style.

## Design Notes

`locked_out` is separate from `rate_limited` so clients can tell an account lockout from a request budget. Policy refusal needs `policy` on the envelope because the dialog redraws its checklist from it; it is the only new envelope field. bcrypt stays outside the transaction so the row lock is held only for the compare and updates.

## Verification

**Commands:**

- `npx vitest run src/lib/services/account-security.test.ts src/lib/api "src/app/(app)/profile" src/app/api/v1/me` -- expected: pass
- `npm run test:e2e:affected` -- expected: pass

**Build-validator result:** Lint PASS, TypeScript PASS, production build PASS, coverage PASS (558 files, 8999 tests; lines 97.64%, branches 94.86%, functions 97.92%). Affected E2E PASS (972 scenarios, run by the user after the validator's own run was blocked by port 3001 held by an unrelated server). Branch `story/10-3-change-password-api`, PR base `feature/api-v1` (verify before opening).
