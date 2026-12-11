---
title: "Fix session revocation, MFA challenge reuse, and first-admin client policy"
type: "bugfix"
ticket: ""
created: "2026-12-10"
status: "done"
baseline_revision: "6020fc7ad7c1a072fa4dee880fc083a182ca7e86"
route: "full"
route_source: "auto"
risk: "high"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Review [13.13](story-security-review-of-database-sessions-and-auth-endpoints-plan.md) found three auth gaps: account-security writes check only the account's security version, so an individually revoked session can still mutate; an MFA ticket can be replayed within its TTL; and first-admin setup accepts the app-client header.

**Approach:** Lock and verify the actor's own session row in security writes, make MFA challenges single-use via a signed challenge ID and a consumed-challenge table, and add a web-only public route policy for setup. Setup completion throttling stays deferred (`../deferred-work.md`).

## Boundaries & Constraints

**Always:** Branch `work/unified-sessions-review` (confirm it contains latest `feature/api-v1`); PR targets `feature/api-v1`. Session row ID stays server-side. Lock order: account, then session row. No token or factor stored in the consumed table. Missing identity or row fails closed. Pre-session MFA keeps the version-only guard. Failed factors leave the ticket usable under current throttling. Other public routes, incl. native password and MFA sign-in, keep client handling. Schema change ships with `npm run db:generate` migration.

**Never:** Setup completion throttling. Editing applied migrations. Exposing the session row ID in responses.

## I/O & Edge-Case Matrix

| Scenario                    | Input / State                                              | Expected Output / Behavior                                     | Error Handling                      |
| --------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------- |
| Revoked before write        | Session (cookie or bearer) deleted, then security mutation | Refused, no protected change                                   | `401 unauthenticated`               |
| Revoke another device       | Live session revokes a different one                       | Succeeds; own access continues                                 | None                                |
| Bad factor, then good       | Unexpired challenge, refused factor, then valid factor     | Challenge still completes                                      | Current throttling applies          |
| Replay completed challenge  | Same challenge resubmitted with a valid factor             | No second session                                              | Invalid-ticket refusal              |
| Concurrent challenge        | Two submissions, distinct valid factors                    | At most one session                                            | Loser refused                       |
| Legacy or post-failure      | Ticket without ID, or issuance failed after consumption    | User restarts sign-in; existing sessions unaffected            | Invalid-ticket path                 |
| First admin with app header | Fresh app, `X-Arrivo-Client: app`, valid web body          | Nothing created, app uninitialized                             | `422 validation_failed` on `client` |
| Cross-site first admin      | Fresh app, cross-site origin                               | Refused; later same-origin web setup still creates first admin | `403`                               |

</frozen-after-approval>

## Code Map

- `src/lib/db-session.ts` -- `resolveSession` already selects `userSessions.id`; return it on `SessionUser`.
- `src/data/types.ts` -- `SessionUser` (~1452), `Actor` (~1494): add session ID field.
- `src/lib/api/auth.ts` -- `requireApiUser` builds `Actor`; pass session ID through.
- `src/lib/session-version.ts` -- `lockCurrentSecurityVersion` (version-only); add session-row guard beside it.
- `src/lib/services/account-sessions.ts`, `account-password.ts` (~117), `account-mfa.ts` (~64, 94, 207) -- switch to new guard; pre-session MFA keeps the old one.
- `src/lib/user-sessions.ts`, `db-session.ts` (`deleteByToken`) -- existing row deletes; keep consistent with new row lock.
- `src/lib/mfa.ts` -- `createMfaTicket`/`verifyMfaTicket`: add challenge ID.
- `src/lib/authorize-credentials.ts` -- `authorizeSecondFactor` transaction (lock, throttle, `verifySecondFactor`): recheck expiry/consumption, record consumption on acceptance.
- `src/db/schema.ts`, `drizzle/` -- consumed-challenge table (unique ID, indexed expiry); latest migration 0018.
- `src/lib/activity-maintenance.ts` -- purge expired consumed rows in existing cleanup.
- `src/lib/api/route.ts`, `src/app/api/v1/setup/route.ts`, `src/lib/services/auth-session.ts` (`assertClientMatchesHeader`, error shape) -- web-only public policy.
- `tests/e2e/feature-map.mjs`, `docs/api-v1.md` -- mapping and docs.

## Tasks & Acceptance

**Execution:**

- [ ] Tests first: `src/lib/db-session.test.ts`, `src/lib/api/auth.test.ts` -- session ID propagated for browser and bearer.
- [ ] Tests first: `src/lib/session-version.test.ts`, `services/account-sessions.test.ts`, `account-password.test.ts`, `account-mfa.test.ts` -- missing, foreign, expired, revoked, live rows; refusal before side effects.
- [ ] Tests first: `src/lib/user-sessions.test.ts` -- only if `user-sessions.ts` changes to coordinate with the row lock.
- [ ] Tests first: `src/lib/mfa.test.ts`, `authorize-credentials.test.ts`, `activity-maintenance.test.ts` -- challenge ID, legacy rejection, valid after bad factor, consumption, expiry after lock wait, rollback, cleanup.
- [ ] Tests first: `src/lib/api/route.test.ts`, `src/app/api/v1/setup/route.test.ts` -- rejection before handler, same-origin success, native auth intact.
- [ ] E2E: `api-account-security.feature` + `api-account-security.steps.ts` (deterministic revocation ordering); `api.feature` + `api-auth.steps.ts` (one-challenge concurrency, distinct valid factors); `app-bootstrap.feature` + `app-bootstrap.steps.ts` (refusal leaves app uninitialized, then same-origin setup works). Scenario-owned fixtures, explicit lock synchronization, assert response and persisted state; ensure E2E cleanup covers the new table.
- [ ] `src/data/types.ts`, `src/lib/db-session.ts`, `src/lib/api/auth.ts` -- carry session row ID.
- [ ] `src/lib/session-version.ts` + three account services -- session-row guard (lock account, then row; verify ownership, version, live).
- [ ] `src/db/schema.ts` + `npm run db:generate` -- consumed-challenge table; review SQL.
- [ ] `src/lib/mfa.ts`, `authorize-credentials.ts`, `activity-maintenance.ts` -- single-use challenges and cleanup.
- [ ] `src/lib/api/route.ts`, `src/app/api/v1/setup/route.ts` -- web-only policy, existing mismatch error shape, normal origin/JSON checks.
- [ ] `tests/e2e/feature-map.mjs`, `docs/api-v1.md` -- single-use MFA, upgrade/retry path, revocation ordering, first-admin rejection status.

**Acceptance Criteria:**

- Given a session authenticated before revocation, when revocation wins the lock before an account-security mutation, then it returns `401 unauthenticated` with no protected changes; a live session revoking another device keeps its own access.
- Given an unexpired challenge and a refused factor, when a valid factor arrives within budget, then it completes; a completed challenge issues no further session; concurrent submissions issue at most one.
- Given a challenge pending during upgrade or issuance failure after consumption, when the user finishes with it, then they must restart sign-in; existing sessions stay valid.
- Given a fresh app, when first-admin declares the app client header, then `422 validation_failed` on `client` precedes any user, init, or session; cross-site gets `403`; a later same-origin request creates the first admin.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Finding (lens) | Verdict | Evidence / route |
| --- | --- | --- |
| `deleteAccount` still checks only the session version, so an individually revoked session can delete the account (verification-gap, intent-alignment) | medium | `account-password.ts:65` passes only `actor.sessionVersion` to `deleteOwnAccount`, which never reads the session row. Plan's code map excluded it; intent says "security writes". Route: intent_gap, awaiting human. |
| Consumed/expired replay counts toward lockout (edge-case) | false | Returns before `reserveAttempt`; only an activity event is recorded. |
| Cleanup clock-skew margin; same-transaction cleanup; 500-row batch; piggybacks on retention pass (edge-case, blind) | low | Rows expire in 5 minutes; early return only when another pass holds the lock. Not worth added complexity. Rejected. |
| Cleanup verified only by SQL text (verification-gap) | low | Deferred: add a retention-fixture row check if wanted. |
| `webOnly` silently ignored on a non-public route (edge-case, blind) | false | Overloads put `webOnly` on `PublicRouteOptions` only; a session route cannot pass it. |
| `for update` on session row vs last-used touch (edge-case) | false | Touch is best-effort and lock order is consistent (session then device). |
| Race E2E does not prove the challenge caused refusal; hardcoded recovery code; boundary flake (blind) | false | Both factors are distinct and valid, so only the challenge can refuse the loser; +30s is inside the drift window at any time. |
| Replay spends no throttle budget; ticket burned if issuance fails after commit; no operator note; legacy ticket HTTP mapping untested (blind, edge-case) | false/low | Failure-after-consumption is the plan's stated behavior. Legacy null ticket maps to the existing invalid_code path. Operator note goes in the PR description. |
| Docs omit individual-revocation 401 (blind) | false | Each affected section already says "revoked, or revoked while the request runs, returns 401". |
| `sessionId` comment says never in a response (blind) | low | Row id is already the id in `GET /me/sessions`. Comment to be corrected with the next patch. |
| Weak transaction-identity assertion in test (blind) | low | Rejected; unlikely to matter. |

## Verification

**Commands:**

- `npx vitest run <touched files>` -- expected: pass
- `npm run db:migrate:e2e` then `npm run test:e2e:affected` -- expected: pass
- Invoke `build-validator` once, after targeted tests pass.

**Build-validator result** — PASS. Lint: 0 errors (1 existing warning in `session-policy.test.ts`). TypeScript: clean. Production build: pass. Coverage: 605 files / 9756 tests pass; 97.76% lines, 95.06% branches, 98.05% functions. Affected E2E (counted as the validator's E2E run, per user direction): 1467 scenarios; 1466 passed on the full affected run. The one failure, `password-reset` "A replacement makes an opened reset context unavailable" (a repeat of the deferred intermittent timeout), was a test race: `/account-reset` fetches link status client-side, so the replacement could land first. The open step now waits for the form; the feature re-ran 20/20 green.
