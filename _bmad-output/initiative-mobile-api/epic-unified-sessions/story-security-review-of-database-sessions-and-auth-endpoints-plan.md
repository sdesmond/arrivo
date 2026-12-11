---
title: "Security review of database sessions and auth endpoints"
type: "verification"
ticket: 13
created: "2026-12-10"
status: "in-review"
baseline_revision: "6020fc7ad7c1a072fa4dee880fc083a182ca7e86"
---

## Review record

Static review on 2026-12-10 on `work/unified-sessions-review`, based on `feature/api-v1`. Scope included database session issuance and resolution, cookie and bearer authentication, public and admin API policies, password sign-in, MFA, sign-out (13.3), session ending, and first-admin, account setup, password reset, and admin recovery entry points.

### Findings and dispositions

1. **Open, blocks sign-off. Account-security writes can miss revocation of an individual session.** `src/lib/session-version.ts:8` checks the account-wide session version under lock. `src/lib/services/account-sessions.ts:36` can remove an individual session while leaving that version intact. A security write already authenticated with that session can therefore pass the version check after revocation. This conflicts with the documented in-flight behavior for session removal and password change in `docs/api-v1.md:527` and `docs/api-v1.md:540`. Proposed fix entry: recheck the authenticated session row and expiry at the transaction boundary with consistent locking. Add a regression check for revocation during a security mutation. Preserve the separate account-version check used before a session exists in MFA sign-in.
2. **Open, requires a policy decision. MFA tickets are time-limited and account-version-bound, but successful completion does not consume the ticket server-side.** `src/lib/mfa.ts:92` signs the ticket and `src/lib/authorize-credentials.ts:259` verifies the factor under a transaction. Existing guards prevent factor reuse. Single-use challenges, if required, need atomic server-side consumption along with factor verification and a regression check. Otherwise document that tickets remain valid until expiry and factors are single-use.

3. **Deferred, availability hardening. Setup completion checks the account budget but does not reserve an attempt before password hashing.** `src/lib/account-setup-session.ts:78` only reserves for link exchange, and `src/lib/services/account-setup.ts:89` hashes the password before committing setup. The transaction limits account completion to one commit, while overlapping submissions with a valid link can each incur hashing work. Tracked in [deferred work](../deferred-work.md).

4. **Open, first-admin client policy.** `src/app/api/v1/setup/route.ts:7` uses generic public mode, which accepts the app-client header in `src/lib/api/route.ts:142`. `src/lib/services/app-setup.ts:70` commits account creation before its sign-in call checks whether the header matches the web body. Enforce the web-only policy before calling setup and verify rejected requests leave the app uninitialized.

Findings 1, 2, and 4 are covered by the [fix plan](plan-auth-security-review-fixes.md).

## Verification

- `src/lib/db-session.test.ts` covers token hashing, cookie options, resolver behavior, and sign-out. `src/lib/api/route.test.ts` covers public, admin, bearer, and cookie policy. `src/lib/app-bootstrap.test.ts` covers first-admin contention and closed setup.
- `tests/e2e/features/auth.feature` and `api-account-security.feature` cover post-sign-out access, device-scoped revocation, foreign session isolation, and account-wide invalidation. `credential-authorizations.feature` covers competing completion, rollback, and expiry rechecks after lock contention.
- Ticket 13.15 records the user's full E2E run with 1,461 passes and zero failures. This review inspected code and test assertions without rerunning the suite.
- **Build-validator result** — No code changes. Static review only.
