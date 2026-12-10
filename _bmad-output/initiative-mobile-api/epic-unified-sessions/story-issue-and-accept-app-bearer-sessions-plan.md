---
title: "Issue and accept app bearer sessions"
type: "feature"
ticket: "9"
created: "2026-12-10"
status: "built"
baseline_revision: "81d293689245162bdb27340cfd7bd5f5ee216ce9"
route: "full"
route_source: "auto"
risk: "high"
review: "thorough"
review_source: "auto"
lenses_ran: []
review_loop_iteration: 0
context:
  - "{project-root}/AGENTS.md"
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
  - "{project-root}/docs/decisions/adr-api-cookie-csrf.md"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Native clients can only authenticate through browser cookies: sign-in, MFA and sign-out are web-only (`client: "web"`), and the resolver reads only cookies, so no `/api/v1` route (admin included) accepts an app.

**Approach:** Sign-in and MFA accept `client: "app"` and return tokens in the body; `resolveSessionUser` reads `Authorization: Bearer` through the same `resolveSession`; `apiRoute` skips cookie CSRF checks for bearer and app-header requests and refuses cookie plus bearer; ending a bearer session revokes its row and sets no cookie.

## Boundaries & Constraints

**Always:**

- Body: web keeps its shape; app adds required `label` (1–80 chars, trimmed), optional `deviceToken`; MFA step takes `mfaTicket` in the body for app, never a cookie. App responses carry `sessionToken`, `deviceToken` and (password step, MFA owed) `mfaTicket`; no `Set-Cookie` on any app response.
- The session row's `client` is `app`, its `label` is the supplied label, and the device row is found or created from the body `deviceToken`; throttling, MFA remember and activity run through `authorizeCredentials` unchanged.
- Bearer and app-header requests skip `assertWebRead`/`assertWebMutation` and the public origin check (browsers cannot attach `Authorization` or `X-Arrivo-Client: app` cross-origin without a preflight, and there is no CORS). A request carrying a bearer token and an `arrivo_session` or Auth.js cookie is refused 400 `bad_request`; an invalid bearer is 401 with no cookie fallback.
- Every `/api/v1` route, admin included, accepts bearer sessions; `requireApiUser`/`requireApiAdmin` keep their checks. Sign-out and any session-ending operation (`endApiSession`) on a bearer request revoke that row, skip Auth.js `signOut`, and set no cookie.
- Update `adr-api-cookie-csrf.md` for bearer requests, `docs/api-v1.md` for app sign-in and bearer auth; mark the native-admin-auth item in `deferred-work.md` completed.

**Never:** No Auth.js removal (13.11), no `/me/sessions` list or sign-out-by-id (13.10), no change to web cookie behavior, no token in a URL or log, no CHANGELOG edit.

## I/O & Edge-Case Matrix

| Scenario         | Input / State                                        | Expected Output / Behavior                                         | Error Handling                                                 |
| ---------------- | ---------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------- |
| App sign-in      | `client: "app"`, valid credentials, label            | 200 `{ mfaRequired: false, sessionToken, deviceToken }`, no cookie | No error expected                                              |
| App MFA          | password step returns `mfaTicket`; code step with it | 200 tokens, no cookie                                              | wrong code 401 `invalid_code`; no ticket 401 `sign_in_expired` |
| Bearer call      | valid token, no cookie, no web headers               | route runs; admin route allowed for admins                         | invalid or expired 401 `unauthenticated`                       |
| Both credentials | bearer plus session cookie                           | nothing runs                                                       | 400 `bad_request`                                              |
| Bearer sign-out  | `DELETE /auth/session` with bearer                   | 200 `signedOut`, row deleted, no `Set-Cookie`; reuse 401           | No error expected                                              |
| Web request      | cookie, `X-Arrivo-Client: web`                       | unchanged                                                          | unchanged                                                      |

</frozen-after-approval>

## Code Map

- `src/lib/db-session.ts` -- `startSession` (cookie-only, `client` param already stored), `resolveSessionUser` (cookie then Auth.js), `endDatabaseSession`/`endBrowserSession`/`abandonBrowserSession`. Add bearer read, a bearer-aware start returning the token, and bearer-aware ending. Reuse `resolveSession`; do not touch its lifetime or MFA rules.
- `src/lib/api/route.ts` -- `handle()` runs `assertWeb*` before the actor is used; public mode checks origin. Branch on bearer and `x-arrivo-client: app`; add the both-credentials refusal.
- `src/lib/api/csrf.ts` -- helpers `isBearerRequest(request)`/`carriesSessionCookie`; keep web checks as is.
- `src/lib/api/contract/auth.ts` + `src/data/types.ts` -- `SessionClient.App`, discriminated body for `createSession`/`completeMfaSession`, `SignInResult` app fields; MFA endpoint answers 200 for app, 204 for web via `noContentWhenNull`.
- `src/lib/services/auth-session.ts` -- `signInWithPassword`/`signInWithMfaCode`: app branch (ticket in body and response, device token from body, no `cookies()` writes).
- `src/lib/authorize-credentials.ts` (`completeSignIn`) and `src/lib/trusted-devices.ts` (`rememberDevice`, `describeUserAgent`) -- skip the `arrivo_device` cookie and take the device token and label from the caller for app; return the device token in `AuthorizedUser`.
- `src/lib/api/session.ts`, `src/lib/services/account-sessions.ts` -- `endApiSession` flows through `endBrowserSession`; `removeTrustedDevice` reads the device cookie (13.10 owns that; leave).
- `src/proxy.ts` -- `/api/v1` is already public to the proxy; no change.
- `src/app/api/v1/auth/session/route.ts`, `.../mfa/route.ts` -- unchanged shape; tests extended.
- `tests/e2e/features/api.feature`, `tests/e2e/steps/api-auth.steps.ts` (`headers()` in `api-support.ts` adds web headers; app steps must not), `tests/e2e/feature-map.mjs` -- map new files to `api`.
- `docs/api-v1.md` (auth section ~L272–300), `docs/decisions/adr-api-cookie-csrf.md`, `_bmad-output/initiative-mobile-api/deferred-work.md` (~L675).

## Tasks & Acceptance

**Execution:** (tests first)

- [ ] `src/lib/db-session.test.ts`, `db-session.ts` -- bearer resolution, app session start, cookie-free ending
- [ ] `src/lib/api/csrf.test.ts`, `csrf.ts`, `route.test.ts`, `route.ts` -- bearer/app-header skip, both-credentials 400, bearer 401
- [ ] `src/lib/api/contract/auth.test.ts`, `auth.ts`, `src/data/types.ts` -- app bodies and results
- [ ] `src/lib/services/auth-session.test.ts`, `auth-session.ts`, `authorize-credentials.test.ts`, `authorize-credentials.ts`, `trusted-devices.test.ts`, `trusted-devices.ts`, `src/app/api/v1/auth/session/route.test.ts`, `mfa/route.test.ts` -- app sign-in, MFA, device and label
- [ ] `src/lib/api/admin-routes-invariant.test.ts`, `group-c-invariants.test.ts`, `api-reference.test.ts` -- keep invariants green with bearer
- [ ] `tests/e2e/features/api.feature`, `steps/api-auth.steps.ts`, `api-support.ts`, `feature-map.mjs` -- scenarios per Verify
- [ ] `docs/api-v1.md`, `adr-api-cookie-csrf.md`, `deferred-work.md` -- document

**Acceptance Criteria:**

- Given an app client without MFA, when it signs in, reads and writes a trip, and calls an admin endpoint with the bearer token and no cookie or web headers, then each succeeds.
- Given an MFA account, when the app completes both steps, then it holds a working bearer token.
- Given a bearer sign-out, when the token is reused, then 401 `unauthenticated`.
- Given a bearer request with a session cookie, then 400.

## Implementation Notes

- Added `readBearerToken`, `carriesSessionCookie`, `isAppClientRequest` to `session-policy.ts`; `startAppSession` and bearer-aware `resolveSessionUser`/`endDatabaseSession`/`endBrowserSession`/`abandonBrowserSession` to `db-session.ts`.
- `authorizeCredentials` takes an `app` third argument (never read from the form-post credentials), so a public form post cannot reach the cookie-free path.
- Found by e2e: the `src/proxy.ts` Auth.js wrapper set `authjs.csrf-token`/`callback-url` cookies on app responses, so the proxy now skips it for a bearer or app request under `/api/v1/`.
- MFA endpoint is `noContentWhenNull` (204 for web, 200 tokens for app); app MFA step also requires `label`, since the device row is created there.
- Not done (13.10): `removeTrustedDevice` and device `isCurrent` still read the device cookie, so they see no current device for a bearer request.

## Plan Change Log

## Review Triage Log

Review lenses not run as subagents (none authorized in this session); the diff was reviewed inline against the plan. No findings survived: bearer/cookie ordering, login-CSRF header/body agreement, cookie-free sign-out and the proxy cookie leak (fixed) were the risks traced.

## Design Notes

`X-Arrivo-Client: app` skips the check on public routes only; a signed-in route skips it only for a bearer token (cookie requests still need `web`). It lets public sign-in skip the login-CSRF origin check before the body is parsed; the body `client` must agree with it (mismatch 422), so a browser cannot pick the cookie-free path.

## Verification

**Commands:**

- `npx vitest run src/lib src/app/api/v1/auth src/data` -- expected: pass
- `npm run test:e2e:affected` -- expected: api scenarios pass on the production build

**Build-validator result:** PASS. Lint pass; TypeScript pass; production build pass; coverage pass (607 files, 9761 tests; lines 97.8%, branches 95.1%, functions 98.1%); affected E2E pass (full suite, shared session files changed, 1456 scenarios, 0 failed).

**Branch:** `story/13-9-app-bearer-sessions`; PR base `feature/api-v1`.
