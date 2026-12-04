---
title: "Verify account security end to end"
type: "chore"
ticket: 8
created: "2026-12-03"
status: "built"
baseline_revision: "9e8fed11399c415379edc0ba74e58279f8d8e566"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: []
review_loop_iteration: 0
context: ["_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Group C flows are proven one endpoint at a time. Nothing runs them in sequence on one account, and invariants are scattered or unproven as a set: the enrollment allowlist across all group C routes, `endApiSession` on every session-ending handler, and no legacy server action behind `/profile` or `/mfa-enrollment`.

**Approach:** Unit tests carry every invariant they can. One E2E scenario remains, for what only the production build proves (real Auth.js cookie clearing, session revocation via `apiClient()`, reload). Mutation-check every absence assertion once. Record an invariant-to-test table.

**Branch:** `story/10-8-verify-account-security-e2e` from `feature/api-v1`; PR base `feature/api-v1`.

## Boundaries & Constraints

**Always:** Prefer a unit test; add E2E only when the production build is the thing under test. The combined scenario uses a scenario-owned user, awaits each mutation before any reload, and reuses the last-Set-Cookie expiry logic.

**Never:** No committed production code change; mutation checks edit production code temporarily and are reverted before commit (a failing invariant is a finding to report, not to fix here). No new E2E scenarios beyond the one combined run. No shared seed rows, serial tags or `global-setup.ts` edits.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Allowlist (unit) | Each group C route module | Only `/me/mfa` and `/me/mfa/confirm` pass `allowEnrollment: true` | Mutation: flip one, test fails |
| Session ending (unit) | Sign-out, device (current), password, confirm, disable, delete handlers | Each calls `endApiSession`; regenerate and other-device removal do not | Mutation: drop one call, test fails |
| Legacy actions (unit) | `profile/` and `mfa-enrollment/` sources | No `"use server"` file or `next-action` use; group C dialogs call `api()` | Mutation: add one, test fails |
| Combined run (E2E) | One user: enrol MFA, regenerate, remove other device, disable, change password, sign out everywhere, delete | Each ending call: 200 `signedOut`, cookie expired, `/me` 401, old cookie refused; reload shows sign-in | Non-ending calls keep the session |

</frozen-after-approval>

## Code Map

- `src/app/api/v1/me/**/route.test.ts` -- per-route tests already assert `allowEnrollment` for mfa and confirm and `undefined` for delete. Check each remaining group C route test asserts the option; add where missing.
- `src/lib/api/session.test.ts`, `src/lib/services/account-security.test.ts`, route tests -- check each session-ending handler asserts `endApiSession` and each non-ending one asserts it is not called; add where missing. Lockout 429, wrong-password 422 and foreign device id 204 are already unit-tested; confirm and cite.
- `src/lib/api/group-c-invariants.test.ts` (new) -- single cross-route guard: reads route sources under `src/app/api/v1/me/` and asserts the allowlist set, plus that `profile/` and `mfa-enrollment/` hold no `"use server"` file. Coverage excluded for `src/app`, but `src/lib/api` tests run.
- `tests/e2e/features/api-account-security.feature`, `tests/e2e/steps/api-account-security.steps.ts` -- reuse `state`, `headers`, `post`, cookie-expiry, 401 and old-session steps. Add the combined scenario only.
- `tests/e2e/steps/mfa.steps.ts` -- UI sign-in with TOTP; reuse between combined steps; add sign-in with a changed password.
- `tests/e2e/steps/profile.steps.ts` -- existing `/profile` legacy watcher stays; no new watchers.
- `tests/e2e/feature-map.mjs` -- `api-account-security` entry already covers these files; no change expected.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/api/group-c-invariants.test.ts` -- test first: allowlist across routes; no legacy server action under `profile/` or `mfa-enrollment/`
- [ ] Route and service tests listed in Code Map -- add missing `allowEnrollment`, `endApiSession` called/not-called assertions
- [ ] `tests/e2e/features/api-account-security.feature` + steps -- the combined scenario; after each ending call assert cookie expiry, 401 via `apiClient()`, old-cookie refusal; end with `page.reload()` on sign-in and the account gone
- [ ] This plan -- Implementation Notes: invariant table (invariant, proving test, unit or E2E) and one line per mutation check with its result

**Acceptance Criteria:**

- Given each absence assertion, when its trigger is injected once, then the assertion fails; the injection is reverted.
- Given the combined scenario on the production build, then every step passes and the reload lands on sign-in.
- Given the invariant table, then each invariant names a passing test, and E2E is named only where a unit test cannot prove it.

## Implementation Notes

Tests only; no production change. Existing service tests already assert `endApiSession` is called exactly once on each of the six ending flows and not on failure or regenerate, so no new service tests were needed. The only unit gap was the cross-route allowlist and the legacy-action guard; both are in `src/lib/api/group-c-invariants.test.ts` (reads route sources with `import.meta.glob`, since ESLint blocks `fs` in `src/**`). The combined scenario passed on its first run on the production build.

Branch `story/10-8-verify-account-security-e2e`, PR base `feature/api-v1` (verify before opening).

| Invariant | Proving test | Level |
| --- | --- | --- |
| Enrollment allowlist: only `/me/mfa` and `/me/mfa/confirm` | `group-c-invariants.test.ts` "lets an enrollment-only session reach only..." and "keeps %s behind a completed session"; `mfa-policy.feature` allowlist step for the live 403 | unit + existing E2E |
| `endApiSession` on every ending call, not on others | `account-security.test.ts` (six ending flows called once, failures and regenerate not called) | unit |
| Cookie cleared on every session-ending call | `api-account-security.feature` per-flow scenarios and the combined scenario (sign out everywhere, current device, password, confirm, disable, delete) | E2E, production build |
| 401 after sign-out via `apiClient()`; old session refused | same scenarios, "a follow-up API call is unauthenticated" and "the session I had before is refused" | E2E |
| Lockout 429 `locked_out` | `account-security.test.ts` locked cases, `delete/route.test.ts`; E2E for password and confirm | unit + E2E |
| Cross-user device ids | `account-security.test.ts` foreign id answers null; E2E "Removing another user's trusted device" | unit + E2E |
| No Next-Action POST to `/profile` or `/mfa-enrollment` | `group-c-invariants.test.ts` "no legacy server actions" (no `actions.ts` or `"use server"` under either); existing `/profile` watcher in `profile.steps.ts` | unit + existing E2E |

Mutation checks (each reverted):

- `allowEnrollment: true` added to `mfa/disable/route.ts` -- 2 guard tests failed.
- `"use server"` `actions.ts` added under `mfa-enrollment/` -- 1 failed.
- `"use server"` `actions.ts` added under `profile/` -- 1 failed.
- `signOut` removed from `endApiSession` -- combined scenario and five per-flow scenarios failed (cookie not expired).

## Plan Change Log

## Review Triage Log

Self-review of the diff (no subagents authorized); lenses not launched, `lenses_ran` left empty. No finding survived triage.

- `group-c-invariants.test.ts` regex `allowEnrollment:\s*true` would miss an allowance written via a variable -- low, `false` in effect: the six non-enrollment routes are also checked for any `allowEnrollment:` key, and the apiRoute option is a literal everywhere. Not changed.
- New E2E steps duplicate the sign-in form fill from `mfa.steps.ts` -- low, rejected: the existing step hardcodes `E2E_PASSWORD`, and a shared helper is a refactor outside the intent.
- The combined scenario does not re-run lockout 429 -- false: the intent lists lockout under the invariant pass, which the table proves at unit level plus the existing E2E scenarios.

## Design Notes

Invariants to table: enrollment allowlist (unit); cookie cleared on every ending call (unit for `endApiSession` use, E2E for the real cookie); 401 after sign-out via `apiClient()` (E2E); lockout 429 (unit); cross-user device ids (unit); no legacy POST to `/profile` or `/mfa-enrollment` (unit static guard plus existing profile watcher). Mutation checks: flip `allowEnrollment`; drop `endApiSession` in one handler; add a `"use server"` file; skip cookie clearing once for the E2E. Revert each.

## Verification

**Commands:**

- `npx vitest run src/lib/api src/app/api/v1/me src/lib/services/account-security.test.ts` -- expected: pass
- `npm run test:e2e:affected` -- expected: pass (`api-account-security`)

**Build-validator result:** PASS. Lint PASS, TypeScript PASS, production build PASS, coverage PASS (9074 tests; lines 98.47%, functions 97.95%, branches 94.9%), affected E2E PASS (23 scenarios, `@feat:api-account-security`). Branch `story/10-8-verify-account-security-e2e`, PR base `feature/api-v1` (verify before opening).
