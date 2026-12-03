---
title: "Sign out everywhere through the API"
type: "feature"
ticket: "1"
created: "2026-12-02"
status: "built"
baseline_revision: "2ec5a4954e3288574f0f777f139437594f3f81c7"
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

**Problem:** Sign out everywhere is a server action (`signOutEverywhere`), so the mobile client cannot use it, and nothing proves Auth.js `signOut({ redirect: false })` clears the session cookie from a route handler.

**Approach:** Tracer bullet for epic 10: `DELETE /api/v1/me/sessions` bumps the session version under lock, ends the session through one helper `endApiSession`, and the web button calls it through the API client. The server action and its tests are deleted.

## Boundaries & Constraints

**Branch:** build on `feat/10-1-sign-out-everywhere-api` (from `feature/api-v1`); PR base `feature/api-v1`, verified before opening; switch back to `feature/api-v1` after.

**Always:** `endApiSession` in `src/lib/api/session.ts` is the only place a handler ends a session (epic 11 reuses it, epic 13 replaces it). A revoked session returns 401 `unauthenticated` and changes nothing. No `Idempotency-Key`. Document the endpoint in `docs/api-v1.md` in the same change.

**Never:** Other group C flows (MFA, devices, password, deletion), group A/B actions, `user_sessions`, native UI. Do not weaken `requireApiUser` checks.

## I/O & Edge-Case Matrix

| Scenario       | Input / State                                 | Expected Output / Behavior                                                                                             | Error Handling                           |
| -------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Happy path     | Signed-in user, `DELETE /api/v1/me/sessions`  | 200 `{ signedOut: true, redirectTo: "/sign-in?notice=signed-out-everywhere" }`, session cookie expired, version bumped | No error expected                        |
| Follow-up call | Same cookie or any other device after success | 401 `unauthenticated`                                                                                                  | Client navigates to sign-in              |
| Version race   | Version bumped between auth and lock          | 401 `unauthenticated`, no second bump                                                                                  | `lockCurrentSecurityVersion` false → 401 |
| Anonymous      | No session                                    | 401 `unauthenticated`                                                                                                  | Existing `apiRoute` path                 |

</frozen-after-approval>

## Code Map

- `src/data/types.ts:1480` -- `Actor { userId }`; add `sessionVersion?: number` (SHARED_GLOBS file: affected E2E becomes the full suite).
- `src/lib/api/auth.ts` -- `requireApiUser`; fill `sessionVersion` from `session.user.sessionVersion` (set in `src/auth.config.ts:39`).
- `src/app/(app)/profile/security-actions.ts:~170` -- `signOutEverywhere` to move and delete; `lockCurrentSecurityVersion`/`bumpSessionVersion` live in `src/lib/session-version.ts`.
- `src/lib/api/contract/profile.ts` + `src/app/api/v1/me/avatar/route.ts` -- pattern for `defineEndpoint` and `apiRoute` (DELETE, strict `{}` body).
- `src/lib/api/use-api-mutation.ts`, `src/lib/api/client.ts`, `src/lib/api/auth-redirect.ts` -- add session-ended handling: when a result has `signedOut: true`, mark auth lost and `router.push(redirectTo)`; skip refresh.
- `src/app/(app)/profile/security-section.tsx:130` -- button currently `startSignOutTransition(() => signOutEverywhere())`.
- `src/lib/api/api-reference.test.ts` -- requires route, contract, and a `### DELETE /api/v1/me/sessions` docs section to match.
- `tests/e2e/feature-map.mjs` -- `api-profile` entry (~909) is the model; `mfa-policy`, `password-reset`, `profile`, `mfa` list security files.
- `tests/e2e/features/profile.feature:274` + `steps/profile.steps.ts:474` -- "Sign out all devices" scenario; `steps/password-reset.steps.ts:~406` waits via `waitForServerActionResponse(... expectedStatus: 303)` for global sign-out.
- `tests/e2e/steps/api-profile.steps.ts`, `anonymous-api.ts`, `api-support.ts` -- API step patterns (`apiClient`, `writeHeaders`).

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/services/account-security.test.ts` -- cover I/O matrix: happy, race (false lock), no second bump, endApiSession called -- tests first
- [ ] `src/lib/api/session.test.ts`, `src/lib/api/contract/account-security.test.ts`, `src/lib/api/use-api-mutation.test.tsx`, `src/lib/api/auth.test.ts`, `src/lib/api/client.test.ts` (only if `client.ts` changes), `src/app/api/v1/me/sessions/route.test.ts`, `src/app/(app)/profile/security-section.test.tsx` -- expand for helper, contract, `sessionVersion` on the Actor (present and absent), navigation on `signedOut`, route wiring, button via API
- [ ] `src/data/types.ts`, `src/lib/api/auth.ts` -- carry `sessionVersion` on Actor -- needed for the lock
- [ ] `src/lib/api/session.ts` -- `endApiSession()`: `signOut({ redirect: false })`, return `{ signedOut: true, redirectTo }` -- single swap point
- [ ] `src/lib/services/account-security.ts` -- `signOutEverywhere(actor)`: lock, bump, then `endApiSession` -- service layer
- [ ] `src/lib/api/contract/account-security.ts`, `src/app/api/v1/me/sessions/route.ts` -- `DELETE /api/v1/me/sessions` -- endpoint
- [ ] `src/lib/api/use-api-mutation.ts` (+ client types) -- navigate on `signedOut` -- web consumes helper result
- [ ] `src/app/(app)/profile/security-section.tsx`, `security-actions.ts` (+ tests, `page-client.test.tsx` mock) -- switch button, delete server action and its tests
- [ ] `docs/api-v1.md` -- "Account security" section with the endpoint
- [ ] `tests/e2e/features/api-account-security.feature`, `steps/api-account-security.steps.ts` -- `@feat:api-account-security`: Set-Cookie expires session cookie, follow-up `apiClient()` 401
- [ ] `tests/e2e/steps/profile.steps.ts`, `password-reset.steps.ts` -- wait on the API response instead of the 303 server action
- [ ] `tests/e2e/feature-map.mjs` -- register service, contract, helper, route, steps under `api-account-security`, `mfa-policy`, `password-reset`, `profile`

**Acceptance Criteria:**

- Given a signed-in user, when `DELETE /api/v1/me/sessions` runs on the production build, then the response expires the Auth.js session cookie and a follow-up `apiClient()` call is 401.
- Given profile.feature "Sign out all devices" and the password-reset global-sign-out race, when run on the production build, then both pass.
- Given the profile page, when Sign out all devices is clicked, then the user lands on `/sign-in?notice=signed-out-everywhere` and a second device is signed out.

## Implementation Notes

- Built directly (no implementer subagent) on `feat/10-1-sign-out-everywhere-api`; PR base must be `feature/api-v1`.
- `SessionEnded` type added to `src/data/types.ts`; `sessionEndedPath` in `auth-redirect.ts` guards same-site `redirectTo`; `useApiMutation` navigates on it and blocks later writes like a lost session.
- `src/lib/api/idempotency-expiry-cap.test.ts` now mocks `@/auth` (route loading imports the helper).
- Production-build finding: the proxy re-issues the session cookie on `/api/v1` responses, so the response carries two `Set-Cookie` for the session token; the clearing one is last and wins in a browser. The e2e asserts the last per name expires, and replays the old cookie to prove revocation. No explicit header needed.

## Plan Change Log

## Review Triage Log

Self-review of the diff (no review subagents spawned: not requested by the user).

| Finding | Verdict | Evidence |
| --- | --- | --- |
| Proxy re-issued session cookie precedes clearing Set-Cookie | low | Clearing header is last; follow-up 401 and old-cookie replay 401 pass on the production build. Asserted per cookie name in the e2e. |
| `idempotency-expiry-cap` loaded `@/auth` via new helper | false (fixed) | Test failed with Auth.js adapter error; mocked `@/auth`. |

## Design Notes

The cookie-clearing unknown is the epic's main risk: Auth.js `signOut` sets cookies through `next/headers` and `Response.json` must carry them. The e2e scenario on the production build is the proof; if the header is missing, set it explicitly in `endApiSession`.

## Verification

**Commands:**

- `npx vitest run src/lib/services/account-security.test.ts src/lib/api` -- expected: pass
- `npm run test:e2e:affected` -- expected: full suite (types.ts is shared)

**Build-validator result:** PASS. Lint pass; TypeScript pass; production build pass; coverage pass (556 files, 8986 tests; lines 98.47%, functions 97.92%, branches 94.83%); affected E2E = full suite (types.ts shared), 954 passed. Branch `feat/10-1-sign-out-everywhere-api`, PR base `feature/api-v1` (not yet opened).
