---
title: "Complete MFA sign-in through the API"
type: "feature"
ticket: "2"
created: "2026-12-08"
status: "built"
baseline_revision: "695532680d40000363ae767bbe6edd4d9fb530d5"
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
  - "{project-root}/_bmad-output/initiative-mobile-api/epic-unified-sessions/story-sign-in-with-a-password-on-a-database-session-plan.md"
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** The two-factor code step is still a server action that issues an Auth.js JWT, so MFA users get no database session.

**Approach:** Add `POST /api/v1/auth/session/mfa`, scope the ticket cookie to that path, move the code form to `api()`, and delete `verifyMfaAction` and the hand-off.

## Boundaries & Constraints

**Always:**
- `arrivo_mfa`: httpOnly, SameSite=Lax, `secure: isHttpsRequest`, path `/api/v1/auth/session/mfa`, five minutes. Expire it with that same path.
- `keepSignedIn` and the session version come from the ticket; `remember` sets the 30-day browser opt-in. Verification, throttling and activity records stay inside `authorizeCredentials`.
- Success issues the database session with `startSession` (which expires Auth.js cookies) and remembers the device.
- A wrong code keeps the ticket; success expires it.
- Form labels, messages, focus behavior, recovery toggle, field reset after a failure and the expired state (only "Back to sign in") stay as today. `method="post"`.
- Public route: same origin and JSON checks as password sign-in.

**Never:** No app client or bearer tokens, no ticket in a body, no sign-out endpoint, no change to ticket format or MFA verification. `/api/auth/callback/credentials` keeps working.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Good code | valid ticket, TOTP or unused recovery code | 204, session cookie and row, ticket expired, browser goes to `/trips` | No error expected |
| Remember | `remember: true` | next password sign-in answers `mfaRequired: false` | No error expected |
| No ticket cookie | missing or lapsed in browser | no session; form shows only the way back | 401 `sign_in_expired` "Your sign-in timed out. Enter your username and password again." |
| Bad code or ticket | wrong, empty, used, tampered, stale session version | no session, ticket kept | 401 `invalid_code` "That code didn't work. Try again." |
| Locked out | throttled | no session | 429 `locked_out` + Retry-After, existing lockout message |

</intent-contract>

## Code Map

- `src/lib/api/contract/auth.ts` -- add the endpoint (`status: 204`; body strict `client` web, `code` string, `remember` optional boolean; no limits on `code`).
- `src/lib/services/auth-session.ts` -- password step sets the cookie at path `/` today; add the code step calling `authorizeCredentials({ mfaTicket, code, remember }, { headers })`.
- `src/app/api/v1/auth/session/route.ts` -- pattern for the new `mfa/route.ts` (`public: true`).
- `src/app/(auth)/actions.ts` `verifyMfaAction` -- behavior to move, then delete; `scripts/auth-boundary.test.mjs` pins exports.
- `src/components/arrivo/mfa-code-form.tsx` -- `useActionState` today; follow the submit pattern in `auth-forms.tsx` (`api()`, `onSignedIn`, `signInError`, `pending` on `AuthSubmitButton`). Its test mocks `useActionState` and needs rewriting.
- `src/components/arrivo/auth-forms.tsx`, `src/app/(auth)/sign-in/page.tsx` -- drop `mfaAction`. `MfaActionState` in `src/data/types.ts` becomes unused or form-local.
- `tests/e2e/steps/mfa.steps.ts` -- `submitCode`; the step "the code step left no database session behind" must invert. `tests/e2e/sign-in-attempts.ts` for throttle setup. `tests/e2e/session-cookie.ts`.
- `tests/e2e/feature-map.mjs` `SIGN_IN` -- add the new route.

## Tasks & Acceptance

**Execution:** (tests first)

- [x] `src/lib/services/auth-session.test.ts`, `auth-session.ts`, `src/lib/api/contract/auth.test.ts`, `auth.ts`, `src/app/api/v1/auth/session/mfa/route.test.ts`, `route.ts` -- endpoint, cookie path, matrix rows
- [x] `src/components/arrivo/mfa-code-form.test.tsx`, `mfa-code-form.tsx`, `auth-forms.test.tsx`, `auth-forms.tsx`, `src/app/(auth)/sign-in/page.test.tsx`, `page.tsx` -- form on `api()`
- [x] `src/app/(auth)/actions.test.ts`, `actions.ts`, `scripts/auth-boundary.test.mjs`, `src/data/types.ts` -- delete the action and hand-off
- [x] `tests/e2e/features/mfa.feature`, `steps/mfa.steps.ts`, `feature-map.mjs` -- await the MFA response; assert a database session and no JWT after the code step; assert the ticket cookie's path and that it is gone after success; add a wrong-code lockout scenario
- [x] `docs/api-v1.md`, `docs/decisions/adr-api-staged-auth.md` -- document the endpoint (`### POST /api/v1/auth/session/mfa`, `Idempotency-Key` no), remove the hand-off wording, update the remaining server-action count

**Acceptance Criteria:**

- Given an MFA user on the production build, when they enter a valid code, then they land on `/trips` with `arrivo_session`, no Auth.js session cookie and no `arrivo_mfa`.
- Given a pending code step, when the browser requests any path other than `/api/v1/auth/session/mfa`, then `arrivo_mfa` is not sent.
- Given repeated wrong codes, when the budget is spent, then the form shows the lockout message.

## Implementation Notes

- `signInError` moved to `mfa-code-form.tsx` and is imported by `auth-forms.tsx` (the reverse import would be a cycle).
- `MfaActionState` deleted; the form keeps a local failure type.
- For the PR description: the two-factor code step now issues a database session; no update steps beyond those of 13.1.

## Plan Change Log

## Review Triage Log

### 2026-12-08 — Review pass

- verdicts: 5 findings — high 0, medium 0, low 5, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` Rate-limit table omits the code step from the public endpoints — added.
  - `[low]` `[patch]` `api-account-security` drives the code step but is not mapped to it — mapped route, service, contract and steps.
  - `[low]` `[patch]` `mfa-code-form.tsx` mapped only to `auth` and `mfa` — mapped to the other features that submit it.
  - `[low]` `[patch]` Lockout scenario hardcodes the budget of 5 — reads `AUTH_MAX_FAILURES`.
  - `[low]` `[patch]` CSRF ADR records public mode for password sign-in only — code step added.

## Verification

**Commands:**

- `npx vitest run src/lib/services/auth-session.test.ts src/app/api/v1/auth src/components/arrivo/mfa-code-form.test.tsx src/components/arrivo/auth-forms.test.tsx "src/app/(auth)" src/lib/api` -- expected: pass
- `build-validator` -- expected: lint, TypeScript, coverage, build, affected E2E pass

**Build-validator result:** PASS — lint, TypeScript, production build; coverage 9548 tests (lines 98.57%, functions 98.08%, branches 95.05%); affected E2E 1053 passed.

## Auto Run Result

**Summary:** the two-factor code step is `POST /api/v1/auth/session/mfa`; it issues a database session, and the ticket cookie is scoped to that path. `verifyMfaAction` and the hand-off are gone.

**Files:** `src/lib/api/contract/auth.ts`, `src/lib/services/auth-session.ts`, `src/app/api/v1/auth/session/mfa/route.ts` (endpoint); `mfa-code-form.tsx`, `auth-forms.tsx`, sign-in page (form on `api()`); `(auth)/actions.ts` (action removed); E2E, feature map, docs, ADRs.

**Review:** quick; 5 low patched, none rejected or deferred. Follow-up review recommended: no.

**Verification:** see Build-validator result.

**Residual risks:** the cookie-path criterion is checked through the cookie's `path` attribute, not by inspecting requests; a code step open during the upgrade holds an old ticket that lapses in five minutes.

