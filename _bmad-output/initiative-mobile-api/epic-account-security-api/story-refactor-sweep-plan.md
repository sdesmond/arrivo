---
title: "Refactor sweep"
type: "refactor"
ticket: 7
created: "2026-12-03"
status: "built"
baseline_revision: "70c3be0aacb23b6f38441f13a7611bccbf76be96"
route: "oneshot"
route_source: "auto"
risk: "low"
review: "none"
review_source: "auto"
lenses_ran: []
review_loop_iteration: 0
context: ["_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Stories 10.1-10.6 patched findings in one place that siblings still share (request-deadline guard, auth-loss redirect) and deferred others without a recorded disposition.

**Approach:** Fix the siblings of each patched finding with public contracts unchanged; give every deferred finding a recorded disposition in `deferred-work.md`.

**Branch:** `story/10-7-refactor-sweep` from `feature/api-v1`; PR base `feature/api-v1`.

</frozen-after-approval>

## Tasks & Acceptance

Sweep of patched findings:

- Deadline guard (10.6): `deleteOwnAccount` wraps its transaction in `guardTransactionDeadline`; the other account-security transactions do not. Fix: wrap in `signOutEverywhere`, `removeTrustedDevice`, `changePassword`, `startMfaEnrollment`, `confirmMfaEnrollment`, `withSecondFactor`.
- Lost session (10.4): `mfa-enrollment.tsx` start and confirm check `code === "unauthenticated"` inline; siblings use `authRedirectPath`. Fix: use it.
- JSON-only route (10.6): password, mfa/confirm, mfa/recovery-codes, mfa/disable lack `requireJsonBody`. Log, not fix: it changes malformed-JSON status 400 to 422, a public contract change.
- Stale version before bcrypt (10.6): siblings check the version under the lock; `changePassword` hashes first by design. Log.
- Route auth coverage (10.6): confirm each sibling route test covers unauthenticated; add any missing.

**Execution:**

- [ ] `src/lib/services/account-security.test.ts` -- test first: a transaction past the request deadline throws `RequestDeadlineError` for each wrapped service -- proves guard
- [ ] `src/app/(app)/profile/mfa-enrollment.test.tsx` -- test first: `mfa_enrollment_required` and `unauthenticated` on start/confirm redirect via `authRedirectPath`
- [ ] `src/lib/services/account-security.ts` -- wrap transactions in `guardTransactionDeadline`
- [ ] `src/app/(app)/profile/mfa-enrollment.tsx` -- use `authRedirectPath`
- [ ] `_bmad-output/initiative-mobile-api/deferred-work.md` -- add a `disposition:` line to each 10.x deferred entry (throttle race, lost confirm response, start-endpoint limit, no activity events, regenerate scenario seed, storage-cleanup bound) and to each logged sibling

**Acceptance Criteria:**

- Given an API request past its deadline, when any account-security transaction would commit, then it rolls back and answers 503 `deadline_exceeded`.
- Given a lost session during MFA start or confirm, when the dialog fails, then the user lands on the path `authRedirectPath` returns.
- Given the epic's deferred findings, when `deferred-work.md` is read, then each has a disposition.

## Implementation Notes

Oneshot: small, mechanical edit across two source files plus docs.

## Plan Change Log

## Review Triage Log

Self-review of the diff (no subagents authorized). No finding survived: the guard keeps `db.transaction` as the entry point, so existing commit-failure spies still apply.

## Verification

**Commands:**

- `npx vitest run src/lib/services/account-security.test.ts "src/app/(app)/profile" src/app/api/v1/me` -- expected: pass
- `npm run test:e2e:affected` -- expected: pass

**Build-validator result:** PASS. Lint PASS, TypeScript PASS, production build PASS, coverage PASS (9048 tests; lines 98.49%, functions 97.94%, branches 94.9%; two earlier runs failed on the unrelated `trip-notes-sortable` focus flake, which passes alone and on the third run), affected E2E PASS (77 scenarios). Branch `story/10-7-refactor-sweep`, PR base `feature/api-v1` (verify before opening).
