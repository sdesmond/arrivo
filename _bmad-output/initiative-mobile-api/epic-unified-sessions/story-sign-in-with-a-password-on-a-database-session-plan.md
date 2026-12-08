---
title: "Sign in with a password on a database session"
type: "feature"
ticket: "1"
created: "2026-12-08"
status: "built"
baseline_revision: "bab9af10a2e15240cf061adddc8be24508fbfcd4"
route: "full"
route_source: "auto"
risk: "high"
review: "quick"
review_source: "pinned"
lenses_ran: ["quick"]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - "{project-root}/AGENTS.md"
  - "{project-root}/docs/decisions/adr-api-cookie-csrf.md"
warnings: ["oversized"]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Web sign-in issues an Auth.js JWT, which cannot serve app clients or be revoked per session. Epic 13 replaces it with database sessions, flow by flow.

**Approach:** Add `user_sessions`, a session module and one resolver (database cookie, Auth.js JWT fallback), and move password sign-in to `POST /api/v1/auth/session`.

## Boundaries & Constraints

**Always:**
- Token: 32 random bytes, only SHA-256 stored. Cookie `arrivo_session`: httpOnly, SameSite=Lax, path `/`, `secure: isHttpsRequest(headers)` (plain-HTTP installs must work). Max-Age 400 days when kept signed in, 12 hours otherwise; the row's expiry is authoritative.
- Kept-signed-in: `expires_at` = last use + 30 days, `last_used_at`/`expires_at` written at most once an hour; the same write bumps the linked `trusted_devices.last_used_at` so its 365-day purge cannot kill a live session. Unticked: `expires_at` = sign-in + 12 hours, never slides.
- A session is valid only if the row exists, is unexpired and its `session_version` equals the user's.
- An `arrivo_session` cookie is authoritative: if present and invalid, no JWT fallback.
- A database sign-in expires the Auth.js session cookies (plain, `__Secure-`, chunked). Every Auth.js sign-in that remains (MFA hand-off, first-admin setup, account-setup completion) ends any database session and expires `arrivo_session`.
- `mfa_enrollment_required` is fixed at sign-in (column added beyond the ticket's list; `mfa-policy.feature` requires existing sessions to keep access). When set, the resolver re-reads `readMfaPolicy` as the `jwt` callback does today and fails closed.
- Sign-out (`signOutAction`) and `endApiSession` delete the database row and expire the cookie as well as calling Auth.js `signOut`.
- Sign-in labels, messages, focus, lockout text, throttling, activity records, empty/oversize rejection records and the field reset after a failure stay as today.
- `/api/auth/callback/credentials` keeps working until Auth.js is retired.

**Never:** No MFA endpoint, no bearer tokens, no app client, no sign-out endpoint, no session list, no removal of Auth.js or adapter tables. No `useApiMutation` for sign-in. No edit to an applied migration.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Password-only user | valid credentials, `client: "web"` | 200 `{mfaRequired:false}`, session cookie, row; form goes to `/trips` | No error expected |
| MFA user | valid password, unremembered browser | 200 `{mfaRequired:true}`, `arrivo_mfa` cookie; existing MFA step finishes with a JWT | No error expected |
| Bad credentials | wrong, empty or oversize | no cookie | 401 `invalid_credentials` "Invalid username or password." |
| Locked out | throttled | no cookie | 429 `locked_out` + Retry-After, existing lockout message |
| Cross-site or non-JSON POST | bad origin or content type | no session | 403 `forbidden` / existing content-type error |
| Dead token | unknown, expired, version mismatch | signed out: pages redirect `/sign-in`, API 401 `unauthenticated` | row not revived |
| Legacy JWT | only an Auth.js cookie | works as before | No error expected |

</intent-contract>

## Code Map

- `src/db/schema.ts` -- `trustedDevices` ~:622; Auth.js `sessions` already exists, name the new table `userSessions`/`user_sessions` with `id`, `userId` (cascade), `deviceId` (cascade), `client` (const-object union in `src/data/types.ts`), `label`, `tokenHash` unique, `sessionVersion`, `keepSignedIn`, `mfaEnrollmentRequired`, `createdAt`, `lastUsedAt`, `expiresAt`. Migration 0017.
- `src/lib/authorize-credentials.ts` -- `authorizeCredentials(credentials, request)`; throws `CredentialsSignin` subclasses `LockedOutError`/`MfaRequiredError`; `completeSignIn` sets `arrivo_device`. Needs only request headers. Reuse; drop only what prevents calling it outside Auth.js. `LockedOutError` name also exists in `src/lib/api/errors.ts`.
- `src/lib/trusted-devices.ts` -- `describeUserAgent`, device rows.
- `src/lib/session-policy.ts` (`SHORT_SESSION_MS`), `src/lib/session-version.ts`, `src/lib/api/session.ts` (`endApiSession`) -- existing; do not reuse these names for the new module.
- `src/lib/auth-helpers.ts`, `src/lib/api/auth.ts` -- every current-user function; callers use `id`, `sessionVersion`, `mfaEnrollmentRequired`. `auth.ts` jwt callback in `src/auth.ts` :25-46 is the enrollment behavior to mirror.
- Other `auth()` callers that must use the resolver: `src/app/(auth)/actions.ts` (`currentIdentity` ~:128), `src/app/account-setup/actions.ts` :67 :113, `src/app/account-setup/page.tsx` :22.
- `src/proxy.ts` -- redirects when `!req.auth`; also accept the cookie. `proxy.test.ts` passes request objects without `cookies`.
- `src/lib/api/route.ts`, `csrf.ts` (`assertWebMutation`) -- add `public` option: no actor, no per-user rate limit (auth throttle covers guessing), origin and JSON checks kept; handler needs the request headers.
- `src/lib/api/contract/` (`defineEndpoint`); example route `app/api/v1/me/password/route.ts`. Do not over-validate username/password in zod.
- `src/components/arrivo/auth-forms.tsx`, `src/components/arrivo/auth-submit-button.tsx` (`useFormStatus`; `AdminSetupForm` still uses it), `src/app/(auth)/sign-in/page.tsx`. Keep type `SignInActionState`.
- `scripts/auth-boundary.test.mjs` pins action exports; `scripts/feature-map.test.mjs` and `tests/e2e/feature-map.mjs`; `eslint.config.mjs` `serverActionWaitAllowlist`.
- E2E: `auth.setup.ts`; `auth.steps.ts` (`failSignIns`, `submitSignIn` use `waitForServerActionResponse`; `waitForApiResponse` throws on non-2xx); `integrated-onboarding.steps.ts` waits on the sign-in action (:78, :108) and reads `/api/auth/session` (:82 :102 :120, null for database sessions); `session-token` matchers in `api-account-security`, `api-admin-deletion`, `api-checklist-writes`, `api-session`, `account-setup`, `integrated-onboarding` steps; `global-setup.ts` truncate list.

## Tasks & Acceptance

**Execution:** (write or extend the named tests first)

- [x] `src/db/schema.ts`, `src/data/types.ts`, `drizzle/`, `tests/e2e/global-setup.ts` -- table, migration, truncate -- storage
- [x] `src/lib/db-session.test.ts`, `src/lib/db-session.ts` -- create, resolve, end, cookie set/expire, Auth.js cookie expiry; cover the matrix and lifetime rules -- session module
- [x] `src/lib/auth-helpers.test.ts`, `src/lib/api/auth.test.ts`, `auth-helpers.ts`, `api/auth.ts`, `src/proxy.test.ts`, `src/proxy.ts` -- dual-read -- one resolver
- [x] `src/lib/api/route.test.ts`, `route.ts` -- `public` mode -- login CSRF
- [x] `src/lib/api/contract/auth.ts`, `src/lib/services/auth-session.ts` + `.test.ts`, `src/app/api/v1/auth/session/route.ts` + `route.test.ts` -- endpoint; MFA answer sets `arrivo_mfa` (path `/`)
- [x] `src/lib/authorize-credentials.test.ts`, `authorize-credentials.ts` -- callable from the service
- [x] `src/components/arrivo/auth-forms.test.tsx`, `auth-forms.tsx`, `auth-submit-button.test.tsx`, `auth-submit-button.tsx`, `src/app/(auth)/sign-in/page.tsx` + test -- form posts through `api()`, keeps `method="post"` so a pre-hydration submit never puts the password in the URL; hard navigation to `/trips`
- [x] `src/app/(auth)/actions.test.ts`, `actions.ts`, `account-setup/actions.test.ts`, `actions.ts`, `page.tsx` + test, `src/lib/api/session.ts` + test, `scripts/auth-boundary.test.mjs` -- delete `signInAction`, use resolver, end/clear sessions
- [x] `tests/e2e/auth.setup.ts`, `steps/*`, `feature-map.mjs`, `eslint.config.mjs` -- API waits, cookie matchers (absence checks too); `auth.feature` gains a scenario asserting the `arrivo_session` cookie, a `user_sessions` row, a working page and `/api/v1` call, and that the cookie replayed after sign-out gets 401; register new lib module in `SHARED_GLOBS`, route in `FEATURE_MAP`
- [x] `docs/api-v1.md`, `docs/decisions/adr-api-cookie-csrf.md` -- endpoint heading, `Idempotency-Key` no line, public mode, session cookie wording

**Acceptance Criteria:**

- Given a password-only user on the production build, when they submit the sign-in form, then they land on `/trips`, a `user_sessions` row exists and `/api/v1` calls succeed.
- Given that session, when they sign out or run a session-ending security operation, then a replayed cookie gets 401.
- Given an MFA user, when they pass the existing code step, then they are signed in and no `arrivo_session` remains.
- Given an unticked sign-in, when 12 hours have passed since sign-in, then the next request is signed out regardless of use.

## Implementation Notes

- Session module is `src/lib/db-session.ts`; the sign-in service is `src/lib/services/auth-session.ts`. `SESSION_COOKIE` lives in db-free `session-policy.ts` so the proxy can import it.
- The proxy only checks that `arrivo_session` is non-empty; every non-public page and route validates it through the resolver. An empty value counts as absent, because a cookie expired in the same request reads as empty.
- Added beyond the plan: signing in again deletes the browser's previous session row; `signOutAndContinueSetupAction` also ends the database session; the submit button stays disabled until hydration; `tests/e2e/session-cookie.ts` helper; an `mfa.feature` step for the MFA hand-off criterion.
- Not handled: expired `user_sessions` rows are not purged. After review: `endApiSession` and account-setup completion ignore a failed `endDatabaseSession()` (sign-out actions still propagate), and `adr-api-staged-auth.md` has a dated amendment.
- For the PR description: migration 0017; sign-in now passes the `/api/v1` origin check, so on plain HTTP a wrong `NEXTAUTH_URL`/`AUTH_URL` breaks sign-in; sign-in requires JavaScript.

## Plan Change Log

## Review Triage Log

### 2026-12-08 — Review pass

- verdicts: 6 findings — high 0, medium 1, low 5, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` Database error in `endDatabaseSession()` fails an already committed operation — made non-fatal in `endApiSession` and account-setup completion, with tests.
  - `[low]` `[reject]` `/api/auth/callback/credentials` neither ends a database session nor clears the cookie — real, but no UI uses it, entry 11 removes it, and a fix adds a hook into Auth.js.
  - `[low]` `[patch]` New sign-in route/service/contract mapped only to `auth` and `mfa` — mapped like `authorize-credentials.ts`.
  - `[low]` `[patch]` `session-policy.ts` edited without its colocated test — assertion added.
  - `[low]` `[patch]` `docs/api-v1.md` session endings omit sign-out and re-sign-in — added.
  - `[low]` `[patch]` `adr-api-staged-auth.md` now stale — dated amendment added.

## Design Notes

Server Components cannot set cookies, so the resolver never refreshes Max-Age; a long-lived cookie with a server-side expiry gives sliding sessions without the proxy re-issue race (RT-2). Sign-out changes are the minimum needed to keep `auth.feature` green; entries 3 and 4 later move them to the API.

## Verification

**Commands:**

- `npx vitest run src/lib/db-session.test.ts src/lib/api src/lib/auth-helpers.test.ts src/proxy.test.ts "src/app/(auth)"` -- expected: pass
- `npm run db:migrate:e2e` -- expected: 0017 applies
- `build-validator` -- expected: lint, TypeScript, coverage, build, affected E2E pass

**Build-validator result:** PASS (2026-12-08). Lint, TypeScript and production build pass. Coverage: 593 files, 9519 tests; lines 98.57%, functions 98.02%, branches 95.06%. Affected E2E (full scope): 1446 passed. The first E2E run had 1445 passed and 1 failed (`trip-cover-overflow` menu, recorded in `deferred-work.md`); the rerun on the same code passed.

## Auto Run Result

**Summary:** password sign-in now goes through `POST /api/v1/auth/session` onto a `user_sessions` row; one resolver reads that cookie with the Auth.js JWT as fallback.

**Files:** `src/db/schema.ts` + `drizzle/0017_*` (table); `src/lib/db-session.ts` (sessions, resolver); `src/lib/services/auth-session.ts`, `src/lib/api/contract/auth.ts`, `src/app/api/v1/auth/session/route.ts` (endpoint); `src/lib/api/route.ts` (`public` mode); auth helpers, proxy, actions and account setup (resolver, session ending); sign-in form; E2E, feature map, docs, ADRs.

**Review:** quick; 5 patched (1 medium, 4 low), 1 rejected (see triage log), 0 deferred by review. Follow-up review recommended: no.

**Verification (final tree):** lint, TypeScript, production build pass; coverage 9521 tests, lines 98.54%, functions 98.02%, branches 95.04%; affected (full) E2E 1446 passed; migration 0017 applied to the E2E database.

**Residual risks:** on plain HTTP a wrong `AUTH_URL`/`NEXTAUTH_URL` now breaks sign-in; sign-in requires JavaScript; expired `user_sessions` rows are not purged; one earlier `trip-cover-overflow` E2E failure did not recur (recorded in `deferred-work.md`). If clearing a session fails after account setup, the person lands on sign-in.

