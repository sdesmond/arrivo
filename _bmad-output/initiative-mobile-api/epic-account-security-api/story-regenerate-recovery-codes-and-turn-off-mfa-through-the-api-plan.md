---
title: "Regenerate recovery codes and turn off MFA through the API"
type: "feature"
ticket: "5"
created: "2026-12-03"
status: "built"
baseline_revision: "3520921ee8a8b90027b1b1ca0ee8a3764138a365"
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

**Problem:** `regenerateRecoveryCodes` and `disableMfa` are server actions in `security-actions.ts` (both via `changeMfa`). The mobile client cannot regenerate codes or turn MFA off, and the disable path ends the session with a form-style `signOut` redirect.

**Approach:** `POST /api/v1/me/mfa/recovery-codes` and `POST /api/v1/me/mfa/disable` run the same logic from `account-security.ts`. Disable ends the session with `endApiSession`. The web `SecondFactorDialog` calls them through `api()`; `security-actions.ts`, its test and its feature-map path are deleted.

## Boundaries & Constraints

**Branch:** build on `story/10-5-mfa-recovery-disable-api` (from the updated `feature/api-v1`); PR base `feature/api-v1`, verified before opening; switch back to `feature/api-v1` after.

**Always:** Keep `changeMfa`'s order. Both: `mfa` throttle check first; one transaction. Disable first calls `lockAppAndUsersForUpdate(transaction, [actor.userId])` (missing app or user row is 401), then `readMfaPolicy`: `required` is 409 `conflict`, a throw is 503 `mfa_policy_unavailable`. Both then take `lockCurrentSecurityVersion` (fail is 401), read the user, refuse when MFA is off (409 `conflict`, no failure recorded), check the password with bcrypt, then `verifySecondFactor` only when the password matched (it consumes a used recovery code in the same transaction), void unused reset/recovery authorizations. Regenerate then `replaceRecoveryCodes` and returns `{ recoveryCodes }`, no version bump, session stays. Disable clears `totpSecret`, `totpPendingSecret`, `totpLastStep`, `mfaEnabledAt`, bumps `sessionVersion`, deletes recovery codes and trusted devices, then `endApiSession("/sign-in?notice=mfa-disabled")`. Wrong password or code: 422 `validation_failed` on `fields.code` with one message that does not say which was wrong, `recordFailure`; success `clearFailures`. Body is strict `{ password, code }`, both non-empty, password within the sign-in cap, code at most 32. No `Idempotency-Key`: a replay would store plaintext codes. Neither route sets `allowEnrollment`. Document and register in the same change.

**Never:** Device removal, account deletion, new throttle kinds, a version bump on regenerate, changing `changePassword` or enrollment, native UI. Do not log the password, code or recovery codes.

## I/O & Edge-Case Matrix

| Scenario            | Input / State                             | Expected Output / Behavior                                                                                       | Error Handling                      |
| ------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Regenerate          | MFA on, right password and code           | 200 `{ recoveryCodes }` (10), old codes dead, session kept, failures cleared                                     | No error expected                   |
| Recovery code as factor | Unused recovery code                  | Accepted once; the same code again is 422                                                                        | Consumed only on success of both    |
| Disable             | MFA on, optional policy, password + code  | 200 `{ signedOut: true, redirectTo: "/sign-in?notice=mfa-disabled" }`, TOTP, codes, devices cleared, cookie expired | No error expected                |
| Required policy     | Instance or member requires MFA           | 409 `conflict` "Two-factor authentication is required for your account."                                         | Nothing changed, no failure recorded |
| Policy unavailable  | `readMfaPolicy` throws                    | 503 `mfa_policy_unavailable`                                                                                     | Nothing changed                     |
| Wrong password/code | Either fails                              | 422 `validation_failed`, `fields.code`                                                                           | `recordFailure`, nothing changed    |
| MFA off             | `mfaEnabledAt` null                       | 409 `conflict` "Two-factor authentication is not on."                                                            | No failure recorded                 |
| Locked out          | `mfa` throttle locked                     | 429 `locked_out` + `Retry-After`                                                                                 | Nothing read or written             |
| Revoked session     | Version or app/user lock fails            | 401 `unauthenticated`                                                                                            | No failure recorded                 |
| Cross-site POST     | `sec-fetch-site: cross-site`              | 403 `forbidden` (existing CSRF guard)                                                                            | MFA stays on                        |

</frozen-after-approval>

## Code Map

- `src/app/(app)/profile/security-actions.ts` -- whole file deleted after the move; `changeMfa`, `checkPasswordAndCode`, `invalidateResetLinks` are the logic to port. `security-actions.test.ts` deleted with it.
- `src/lib/services/account-security.ts` -- add `regenerateRecoveryCodes(actor, input)`, `disableMfa(actor, input)`; reuse `fieldRefusal`, `revokedSession`, `assertMfaPolicyReadable` (extend or add a `required` check), `lockAppAndUsersForUpdate` (`src/lib/account-lifecycle-locks.ts`), `verifySecondFactor`/`replaceRecoveryCodes` (`src/lib/mfa-store.ts`), `endApiSession`, `LockedOutError`, `ConflictError`. Existing confirm inlines the reset-link SQL; share one private helper for the new pair.
- `src/data/types.ts:1450-1487` -- add `RecoveryCodesIssued = { recoveryCodes: string[] }`; keep `SecondFactorInput`.
- `src/lib/api/contract/account-security.ts` -- `regenerateRecoveryCodes` (`POST /api/v1/me/mfa/recovery-codes`) and `disableMfa` (`POST /api/v1/me/mfa/disable`), shared strict body schema.
- `src/app/api/v1/me/mfa/recovery-codes/route.ts`, `src/app/api/v1/me/mfa/disable/route.ts` -- new; `apiRoute(contract, ...)`, no options, beside `mfa/confirm/route.ts`.
- `src/app/(app)/profile/security-section.tsx:61-67` -- `handleConfirm` calls `api()` (not `useApiMutation`: the dialog needs the error string). Return `fields.code?.[0] ?? message` on `ApiClientError`; `unauthenticated` pushes `/sign-in`; disable success pushes `sessionEndedPath(result)`; regenerate shows the codes as today. `second-factor-dialog.tsx` unchanged.
- `src/app/(app)/profile/page-client.test.tsx:11-13`, `security-section.test.tsx:8-14,106-136` -- drop the `./security-actions` mocks; mock `@/lib/api/client`.
- `tests/e2e/steps/mfa-policy.steps.ts:56` -- disable-race wait becomes `page.waitForResponse` on POST `/api/v1/me/mfa/disable` (409), armed before the click.
- `tests/e2e/features/mfa.feature` + `steps/mfa.steps.ts` -- add regenerate scenario; turn-off scenario (`:135`) already waits on the redirect URL. `api-account-security.feature` + steps -- cross-site `POST /me/mfa/disable` 403 (copy the `origin`/`sec-fetch-site: cross-site` headers from `api-documents.steps.ts`), MFA still on.
- `tests/e2e/feature-map.mjs:203,349,617,955,979` -- add both route files beside `mfa/confirm/route.ts`; `:360` remove `security-actions.ts`.
- `docs/api-v1.md:371-383` -- add two sections after confirm.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/services/account-security.test.ts`, `src/lib/api/contract/account-security.test.ts`, `src/app/api/v1/me/mfa/{recovery-codes,disable}/route.test.ts`, `security-section.test.tsx`, `page-client.test.tsx` -- every matrix row (disable asserts `endApiSession("/sign-in?notice=mfa-disabled")` and the used-recovery-code-once case), body bounds, route wiring (no `allowEnrollment`), dialog via `api()` (errors, unauthenticated, redirect on disable, codes on regenerate) -- tests first
- [ ] `src/data/types.ts`, `src/lib/services/account-security.ts` -- result type and both service functions
- [ ] `src/lib/api/contract/account-security.ts`, `src/app/api/v1/me/mfa/**/route.ts` -- endpoints
- [ ] `security-section.tsx`, delete `security-actions.ts` and `security-actions.test.ts` -- switch the dialog to the API
- [ ] `docs/api-v1.md` -- two endpoint sections
- [ ] `tests/e2e/features/mfa.feature` + steps, `api-account-security.feature` + steps, `mfa-policy.steps.ts`, `feature-map.mjs` -- regenerate scenario, cross-site 403, race wait, registration

**Acceptance Criteria:**

- Given the mfa.feature regenerate scenario on the production build, when old codes are tried then they are refused, and a new code signs in.
- Given mfa.feature turn-off, the api-account-security cross-site 403 and the mfa-policy disable race, when run, then all pass.
- Given a successful disable, when it returns, then the session cookie is expired and a follow-up API call is 401.
- Given the change, then no file imports `security-actions` and `scripts/feature-map.test.mjs` passes.

## Implementation Notes

Implemented directly (no subagent). Shared `withSecondFactor` in `account-security.ts` backs both services. Dialog uses `authRedirectPath`, so a forced-enrollment 403 also redirects. `invalidateResetLinks` now shared with confirm. Not committed or pushed; review step (step-04) not yet run.

## Plan Change Log

## Review Triage Log

Lenses: blind-hunter, edge-case-hunter, verification-gap (no gaps), intent-alignment (descriptive; diff implements the API-first reading).

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| Post-commit `clearFailures`/`recordFailure`/`endApiSession` can throw | low | rejected | Same pattern in confirm and changePassword; fix adds guards |
| Throttle check-then-record race | medium (unverified) | defer | Pre-existing pattern in changeMfa/confirm/changePassword |
| No activity event for regenerate/disable | low | defer | Old `changeMfa` recorded none |
| Policy 409 before password check leaks "required" | false | rejected | Ordering is frozen intent; UI already shows `mfaRequired` |
| Thin API-level E2E (no happy path/429/422) | low | rejected | Plan scoped the API scenario to the cross-site 403; verification-gap found no unpinned behavior |
| Weak `>= 2` execute and `toBeDefined` assertions | low | rejected | Behavior covered by the e2e turn-off flow and statement tests |
| Test titled "ten-style" never checks ten | low | patch | Renamed |
| Wrong comment on disable route; loose contract JSDoc wording | low | patch | Reworded |
| UI ignores a disable success with no session end | low | rejected | Server always returns `signedOut`; guard adds an unreachable branch |
| 409 "not on" does not refresh status | low | rejected | Rare; adds behavior |
| `isVisible` toggle may race in new-recovery-code step | false | rejected | Prior step asserts `#mfa-error` visible; 956 E2E passed |
| Regenerate scenario only tries the spent code | low | defer | `replaceRecoveryCodes` unchanged and deletes all rows |
| mfa-policy 409 assert in detached promise; dropped `waitForServerActionResponse` | false | rejected | Promise is awaited in `finally` via `Promise.all`; endpoint is not a server action |
| Docs omit 403/401/422 cases | low | rejected | Matches the other endpoint sections' scope |
| No double-submit protection | false | rejected | Dialog owns pending state, unchanged |
| `endApiSession` may leave a cookie unexpired | false | rejected | Turn-off E2E signs in after redirect; `endApiSession` has its own tests |

## Design Notes

Disable keeps the app-then-user lock before the version lock (AD-2) so it queues behind an instance policy change; the race test depends on that order. Required-policy refusal is 409 (state), wrong factor is 422 (input), as in enrollment. Regenerate stays unkeyed and uses the `mfa` throttle shared with confirm.

## Verification

**Commands:**

- `npx vitest run src/lib/services/account-security.test.ts src/lib/api "src/app/(app)/profile" src/app/api/v1/me` -- expected: pass
- `npm run test:e2e:affected` -- expected: pass

**Build-validator result:** PASS. Lint PASS, TypeScript PASS, production build PASS, coverage PASS (9034 tests; lines 98.49%, functions 97.93%, branches 94.87%), affected E2E PASS (956 passed, incl. mfa regenerate, mfa turn-off, api-account-security cross-site 403, mfa-policy disable race).
