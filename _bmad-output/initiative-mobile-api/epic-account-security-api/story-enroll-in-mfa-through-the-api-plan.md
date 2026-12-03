---
title: "Enroll in MFA through the API"
type: "feature"
ticket: "4"
created: "2026-12-03"
status: "in-review"
baseline_revision: "5fb72cfe3ed1719aa88c0efcf243e43666a6d20e"
route: "full"
route_source: "auto"
risk: "high"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: ["{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md", "{project-root}/docs/api-v1.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** MFA enrollment is two server actions (`startMfaEnrollment`, `confirmMfaEnrollment`) that run on a session flagged `mfaEnrollmentRequired`, which `requireApiUser` rejects with 403. The mobile client cannot enroll, and forced enrollment has no API path.

**Approach:** `POST /api/v1/me/mfa` and `POST /api/v1/me/mfa/confirm` run the same logic from `account-security.ts`. `apiRoute({ allowEnrollment: true })` / `requireApiUser({ allowEnrollment: true })` lets exactly these two reach an enrollment-only session. Confirm ends the session with `endApiSession` and returns the codes with `redirectTo`. The web dialog calls them through `api()`; both actions and their tests are deleted.

## Boundaries & Constraints

**Branch:** build on `story/10-4-mfa-enrollment-api` (from the updated `feature/api-v1`); PR base `feature/api-v1`, verified before opening; switch back to `feature/api-v1` after.

**Always:** Keep the actions' order. Start: `NEEDS_KEY` check, secret, then in one transaction version lock, `readMfaPolicy`, user read, already-on check, store `encryptField(secret)` as `totpPendingSecret`; QR is built after commit. Confirm: `NEEDS_KEY`, `mfa` throttle, then one transaction with version lock, policy read, already-on, pending-secret check, `verifyTotp`, and on success set `totpSecret`, `totpLastStep`, `mfaEnabledAt`, bump `sessionVersion`, void reset/recovery authorizations, delete trusted devices, `replaceRecoveryCodes`. Wrong code calls `recordFailure`, success `clearFailures`. Every other `/api/v1` route still returns 403 `mfa_enrollment_required` for an enrollment-only session. No `Idempotency-Key`. Document and register in the same change.

**Never:** Disable/regenerate (story 5), recovery-code or deletion flows, changing `requireUser`/`requireEnrollmentUser`, a router refresh on confirm success (the session is gone), native UI. Do not log the secret, code or recovery codes.

## I/O & Edge-Case Matrix

| Scenario           | Input / State                                     | Expected Output / Behavior                                                                                            | Error Handling                              |
| ------------------ | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Start              | Signed in (or enrollment-only), MFA off           | 200 `{ secret, qrDataUrl }`, pending secret stored                                                                    | No error expected                           |
| No encryption key  | `isFieldEncryptionConfigured()` false             | 409 `conflict`, the `NEEDS_KEY` message (start and confirm)                                                           | Nothing read or written                     |
| Already on         | `mfaEnabledAt` set                                | 409 `conflict`, "Two-factor authentication is already on."                                                            | Nothing written                             |
| Policy unavailable | `readMfaPolicy` throws                            | 503 `mfa_policy_unavailable`                                                                                          | Nothing written                             |
| Revoked session    | Version lock fails or user gone                   | 401 `unauthenticated`                                                                                                 | No failure recorded                         |
| Confirm success    | Valid code for pending secret                     | 200 `{ recoveryCodes, signedOut: true, redirectTo: "/sign-in?notice=mfa-enabled" }`, cookie expired, failures cleared | No error expected                           |
| Wrong code         | Code does not verify                              | 422 `validation_failed`, `fields.code`; `recordFailure`                                                               | Nothing changed                             |
| Locked out         | `mfa` throttle locked                             | 429 `locked_out` + `Retry-After`                                                                                      | Nothing read or written                     |
| No pending secret  | Confirm without start                             | 409 `conflict`, "Start two-factor setup again."                                                                       | No failure recorded                         |
| Enrollment session | `mfaEnrollmentRequired`, any other `/api/v1` call | 403 `mfa_enrollment_required`                                                                                         | `allowEnrollment` is per route, default off |

</frozen-after-approval>

## Code Map

- `src/app/(app)/profile/security-actions.ts:20-115` -- `startMfaEnrollment`, `confirmMfaEnrollment`, `NEEDS_KEY`, `ALREADY_ON` to move and delete. `changeMfa` keeps `invalidateResetLinks`, `EXPIRED_SESSION` and every throttle/lock/`readMfaPolicy`/`replaceRecoveryCodes` import; leave `changePassword` and `changeMfa` untouched (the service inlines its own reset-link SQL, as `changePassword` does). Drop only imports the two actions alone used: `QRCode`, `generateTotpSecret`, `totpUri`, `verifyTotp`, `encryptField`, `decryptField`, `isFieldEncryptionConfigured`, `requireEnrollmentUser`, `MfaEnrollmentStart`.
- `src/lib/services/account-security.ts` -- add `startMfaEnrollment(actor)`, `confirmMfaEnrollment(actor, code)`; reuse `lockCurrentSecurityVersion`, `readMfaPolicy`, `replaceRecoveryCodes`, `auth-throttle`, `endApiSession`, `LockedOutError`. Username for the QR comes from the user row.
- `src/lib/api/auth.ts` -- `requireApiUser({ allowEnrollment }: { allowEnrollment?: boolean } = {})`: skip the 403 only when true.
- `src/lib/api/route.ts:77-97` -- `ApiRouteOptions.allowEnrollment?: boolean`, passed to `requireApiUser`.
- `src/lib/api/contract/account-security.ts` -- `startMfaEnrollment` (`POST /api/v1/me/mfa`, `{}` body) and `confirmMfaEnrollment` (`POST /api/v1/me/mfa/confirm`, strict `{ code }` non-empty, length-capped). Result type `MfaEnrollmentConfirmed = SessionEnded & { recoveryCodes: string[] }` in `src/data/types.ts`.
- `src/app/api/v1/me/mfa/route.ts`, `src/app/api/v1/me/mfa/confirm/route.ts` -- new; `apiRoute(contract, ..., { allowEnrollment: true })`, no idempotency.
- `src/app/(app)/profile/mfa-enrollment.tsx` -- `startTransition(action)` becomes `api()` calls (not `useApiMutation`: its `sessionEndedPath` would navigate before the codes show). Catch `ApiClientError`, show `error.message` (field `code` first); `unauthenticated` on start goes to `/sign-in`. Success calls `onEnrolled(recoveryCodes)` only; no refresh. Consumers `security-section.tsx:42-48` and `src/app/mfa-enrollment/form.tsx` already navigate after "I saved these" and stay.
- `tests/e2e/steps/mfa-policy.steps.ts:218` -- forced-enrollment confirm waits on `waitForServerActionResponse`; becomes `page.waitForResponse` on POST `/api/v1/me/mfa/confirm` (200). `mfa.steps.ts:73` waits on nothing; leave.
- `tests/e2e/features/api-account-security.feature`, `steps/api-account-security.steps.ts` -- start/confirm/lockout/wrong-code/anonymous scenarios. `mfa-policy.feature` / `steps` -- enrollment-only session reaches the two endpoints and still gets 403 elsewhere (`api-profile.feature:35` unchanged).
- `tests/e2e/feature-map.mjs:200,344,611,945,967` -- add both route files beside `me/password`.
- `docs/api-v1.md:56` error table (`mfa_policy_unavailable`), `:337` Account security -- two endpoint sections and the enrollment allowlist note.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/services/account-security.test.ts`, `src/lib/api/auth.test.ts`, `src/lib/api/route.test.ts`, `src/lib/api/contract/account-security.test.ts`, `src/app/api/v1/me/mfa/**/route.test.ts`, `mfa-enrollment.test.tsx` -- I/O matrix rows, `allowEnrollment` allow/deny, contract bounds, route wiring with the option, dialog via `api()` (errors, no refresh, codes before navigation) -- tests first
- [ ] `src/lib/api/auth.ts`, `route.ts` -- `allowEnrollment` option
- [ ] `src/lib/services/account-security.ts`, `src/data/types.ts` -- service functions and result type
- [ ] `src/lib/api/contract/account-security.ts`, `src/app/api/v1/me/mfa/**/route.ts` -- endpoints
- [ ] `src/app/(app)/profile/mfa-enrollment.tsx`, `security-actions.ts`, `security-actions.test.ts`, `page-client.test.tsx` -- switch to the API, delete both actions, tests and mocks
- [ ] `docs/api-v1.md` -- error row, endpoint sections, allowlist
- [ ] `tests/e2e/features/api-account-security.feature` + steps, `mfa-policy` steps/feature, `feature-map.mjs` -- scenarios, confirm wait, registration

**Acceptance Criteria:**

- Given mfa.feature turn-on and optional-enrollment and mfa-policy.feature forced-enrollment scenarios, when run on the production build, then all pass.
- Given an `mfaEnrollmentRequired` session, when it calls `POST /api/v1/me/mfa` and `/confirm`, then they run, and every other `/api/v1` route still answers 403 `mfa_enrollment_required`.
- Given a successful confirm, when it returns, then the session cookie is expired, the body carries the codes, and a follow-up API call is 401.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| Docs `�` separator on both new endpoint sections | medium | patch | Real: edit script wrote cp1252; fixed to `·`, only those two lines affected. |
| Reset-link void and trusted-device delete asserted by call count only | medium | patch | Real: wrong table or dropped filter passed. Test now reads both SQL statements. |
| Confirm client ignores 401 (dialog stuck on "Sign in to continue.") | medium | patch | Real: now closes and pushes `/sign-in`; test added. |
| Confirm with missing user row returns 409, matrix says 401 | medium | patch | Real: user-gone now 401 before already-on and pending checks; test added. |
| Redundant `await response` in mfa-policy step | low | patch | Real, removed. |
| `failureMessage` inside component; test title claims "never refreshes" | low | patch | Moved to module scope; title narrowed to what it asserts. |
| Throttle check not atomic with code check (parallel guesses) | medium | defer | Same pre-existing shape as the deleted action and `changeMfa`; not caused by this change. |
| Lost confirm response loses recovery codes; post-commit `clearFailures`/`endApiSession` throw | medium | defer | Inherent to intent (session ends in same request); recovery path is a product decision. |
| Start endpoint has no per-account abuse limit | low | defer | Pre-existing; generic API rate limit applies. |
| No activity event for enabling MFA | low | false | The deleted action recorded none; intent excludes new behavior. |
| No `Cache-Control: no-store` on secret/codes | high | false | `apiRoute` sets `no-store` on every JSON response (`route.ts` success path). |
| NEEDS_KEY should be 503 not 409 | low | false | Intent and matrix specify 409 `conflict`. |
| Reset SQL duplicated; `invalidateResetLinks`/`RecoveryCodesResult` dead | low | false | Plan says inline; both still used by `changeMfa`. |
| `sessionVersion` undefined skips revocation check | medium | false | `lockCurrentSecurityVersion` refuses an undefined version (covered by existing test). |
| `assertMfaPolicyReadable` swallows any error as 503 | low | false | Mirrors the deleted actions' `catch {}`. |
| Missing e2e refusal cases; brittle `{ allowEnrollment: undefined }` assertion | low | false | Cases unit-tested; assertion pins the wiring. |
| Wrong-code step adds one throttle failure in forced scenario | low | false | One failure, budget 5; scenario passes. |
| Enrollment-only session never reaches successful HTTP confirm | low | false | The forced-enrollment scenario completes confirm over that session (waits on 200). |

## Design Notes

Confirm returns the codes and the redirect in one body because the session ends in the same request: no later call can fetch the codes. The client shows them, then navigates, so it must not use the hook that navigates on any `signedOut` result. NEEDS_KEY and "already on" are 409 `conflict` (state, not input); a new 503 `mfa_policy_unavailable` mirrors `password_policy_unavailable`.

## Verification

**Commands:**

- `npx vitest run src/lib/services/account-security.test.ts src/lib/api "src/app/(app)/profile" src/app/api/v1/me src/app/mfa-enrollment` -- expected: pass
- `npm run test:e2e:affected` -- expected: pass

**Build-validator result:** After review patches: lint PASS, TypeScript PASS, coverage PASS (9011 tests; lines 98.48%, functions 97.93%, branches 94.86%), production build PASS (pre-patch run; patches touched only the dialog, service and tests). E2E on port 3000 (bootstrap temporarily 3012, 3002 occupied): MFA, mfa-policy, api-account-security and profile features 62 passed; earlier full affected run 1392 passed, 6 failed under DB overload (3 MFA ones passed on rerun; trip-notes, trip-sharing, trip-tabs not rerun). Branch `story/10-4-mfa-enrollment-api`, PR base `feature/api-v1` (verify before opening).
