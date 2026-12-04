---
title: "Refactor sweep"
type: "refactor"
ticket: 7
created: "2026-12-03"
status: "built"
baseline_revision: "70c3be0aacb23b6f38441f13a7611bccbf76be96"
route: "full"
route_source: "auto"
risk: "medium"
review: "none"
review_source: "auto"
lenses_ran: []
review_loop_iteration: 0
context: ["_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Stories 10.1-10.6 patched findings whose siblings stayed on the old pattern, and deferred three real defects: parallel wrong guesses pass the throttle check together and exceed the 5-attempt budget; account deletion's storage cleanup can hold the response and cookie expiry open; post-commit throttle bookkeeping that throws turns a committed change into a 500.

**Approach:** Already built (commit `0e30d430`): `guardTransactionDeadline` on the account-security transactions, `authRedirectPath` in `mfa-enrollment.tsx`, dispositions in `deferred-work.md`. Add: (1) reserve-then-settle throttling for the five account-security credential checks; (2) a timeout on post-commit storage cleanup; (3) best-effort post-commit throttle clearing. Public contracts unchanged.

**Branch:** `story/10-7-refactor-sweep` from `feature/api-v1`; PR base `feature/api-v1`.

## Boundaries & Constraints

**Always:** Same lockout outcome: five wrong attempts lock the account, `locked_out` 429 with `Retry-After`. A correct attempt clears the budget. Sign-in, reset and setup throttling keep today's `checkThrottle`/`recordFailure` calls.

**Never:** No new error codes, fields, activity events or endpoints. No change to `endApiSession` or session ending. No effect-ordering change in `runAccountDeletionEffects` beyond bounding the storage wait.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Parallel guesses | 10 concurrent wrong codes, budget 5 | At most 5 verified; rest `locked_out` 429 | No verification once locked |
| Correct attempt | Right password | Budget cleared, change commits | No error expected |
| Clear fails | `clearFailures` throws after commit | Success response, warning logged | Stale count only fails safe |
| Slow storage | Cleanup outlasts timeout | Response and cookie expiry proceed, warning logged | Cleanup keeps running |

</frozen-after-approval>

## Code Map

- `src/lib/auth-throttle.ts` -- `checkThrottle`/`recordFailure` use `db` and their own transaction; add `reserveAttempt(targets)`: one transaction, insert-on-conflict then `for("update")` per key, return locked status if `lockedUntil` is future, else `applyFailure`. Reuse `applyFailure`, `clearFailures`.
- `src/lib/services/account-security.ts` -- `confirmMfaEnrollment`, `changePassword`, `withSecondFactor`, `deleteAccount` do `checkThrottle` then post-commit `recordFailure`/`clearFailures`; replace with `reserveAttempt` before verification and best-effort `clearFailures` after success.
- `src/lib/account-deletion-effects.ts` -- storage `Promise.all` at the end; race it against a timeout. Also used by admin deletion (`admin/users/actions.ts`).
- `tests/e2e/feature-map.mjs` -- `auth-throttle.ts` is in `SHARED_GLOBS`, so affected E2E is the full suite.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/auth-throttle.test.ts` -- test first: `reserveAttempt` counts the attempt, locks on the fifth, refuses while locked without incrementing, serializes concurrent calls
- [ ] `src/lib/services/account-security.test.ts` -- test first: each of the four services reserves before verifying, skips verification when locked, clears after success, answers success when `clearFailures` throws; no `recordFailure`
- [ ] `src/lib/account-deletion-effects.test.ts` -- test first: a cleanup past `STORAGE_CLEANUP_TIMEOUT_MS` (5 s) resolves with a warning
- [ ] `tests/e2e/features/api-account-security.feature` + `tests/e2e/steps/api-account-security.steps.ts` -- scenario on a scenario-owned user: ten parallel wrong-password `PUT /api/v1/me/password` calls give at most five 422 and the rest 429 `locked_out` (the DB row lock is what mocked unit tests cannot prove); mutation-check once by reverting to check-then-record
- [ ] `src/lib/auth-throttle.ts` -- add `reserveAttempt`
- [ ] `src/lib/services/account-security.ts` -- adopt reserve-then-settle and best-effort clear
- [ ] `src/lib/account-deletion-effects.ts` -- bound the storage wait
- [ ] `_bmad-output/initiative-mobile-api/deferred-work.md` -- mark the throttle race, post-commit failure and cleanup entries completed

**Acceptance Criteria:**

- Given a burst of parallel wrong guesses, when each reaches a credential check, then no more than the budget are verified.
- Given a throttle-clear failure after commit, when the change succeeded, then the caller still gets the success and session end.
- Given slow storage cleanup, when the account is deleted, then the response does not wait past the timeout.

## Implementation Notes

Second pass: `reserveAttempt` takes the caller's transaction as `executor` when one is open. Its first version opened a second connection inside the caller's transaction, and ten parallel password changes starved the pool (503s in the affected E2E run); reserving on the caller's transaction fixed it. `deleteAccount` has no outer transaction, so it reserves on its own.

First pass (deadline guard, enrollment redirect, dispositions) built and committed as `0e30d430` and `ff9a1e11`; validator passed.

## Plan Change Log

- Renegotiated by the user after the first pass: added tasks 1-3, risk raised to medium (security throttle).
- Plan-reviewer: added the parallel-guess E2E scenario. Finding 3 covers throttle clearing only; `endApiSession` failing after commit is left as is, because the version bump already revokes the session and swallowing it would leave the cookie set.

## Review Triage Log

Self-review (no subagents authorized). Real defect found by E2E and fixed: second-connection reservation starved the pool under a parallel burst. The burst scenario was mutation-checked against the first design (10 checked without reservation, at most 5 with it); the executor change keeps the same reservation and was re-verified by the scenario passing.

## Design Notes

Reserve-then-settle needs no transaction sharing: the reservation increments under a row lock before any bcrypt or code check, so concurrent guesses are counted before they verify. A crash after reserving leaves a counted attempt, which fails safe. The fifth reservation locks but still verifies, as today's fifth wrong guess does.

## Verification

**Commands:**

- `npx vitest run src/lib/auth-throttle.test.ts src/lib/services/account-security.test.ts src/lib/account-deletion-effects.test.ts` -- expected: pass
- `npm run test:e2e:affected` -- expected: pass (the mapped account-security features)

**Build-validator result:** PASS. Lint PASS, TypeScript PASS, production build PASS, coverage PASS (9064 tests; lines 98.49%, functions 98.01%, branches 94.92%), affected E2E PASS (183 scenarios across the mapped auth, MFA, profile and account features). Branch `story/10-7-refactor-sweep`, PR base `feature/api-v1` (verify before opening).
