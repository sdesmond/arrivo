---
title: "Sign out through the API"
type: "feature"
ticket: "3"
created: "2026-12-08"
status: "built"
baseline_revision: "c4d49c9ca2c8bddbb1459194ca5051491af1fa20"
route: "full"
route_source: "auto"
risk: "medium"
review: "quick"
review_source: "pinned"
lenses_ran: ["quick"]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - "{project-root}/AGENTS.md"
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
warnings: []
deferred:
  - summary: >-
      A replayed Auth.js session cookie is still accepted after sign-out.
    evidence: |-
      endBrowserSession can only expire a stateless JWT cookie; story 13.11 retires Auth.js.
    location: >-
      src/lib/db-session.ts
    severity: medium
---

<intent-contract>

## Intent

**Problem:** Sign-out is still the server action `signOutAction`, and an Auth.js request in flight can re-issue a signed-out cookie (retro RT-2).

**Approach:** Add `DELETE /api/v1/auth/session`, built on a session-ending primitive that later stories reuse; move the account menu and the MFA-enrollment form to it and delete the action.

## Boundaries & Constraints

**Always:**
- Primitive `endBrowserSession` in `src/lib/db-session.ts`: delete the caller's `user_sessions` row, expire `arrivo_session`, then Auth.js `signOut({ redirect: false })` for the fallback session. A failed row delete throws.
- Signed-in route with `allowEnrollment: true`; answers 200 `{ signedOut: true, redirectTo: "/sign-in" }` (ADR: session-ending calls never 204). The usual web origin and JSON checks apply; no `Idempotency-Key`.
- Records `SignOut` with the account's id and username, only after the session ended; a failed identity lookup records a `null` actor and never blocks sign-out.
- The client leaves with a full navigation (`window.location.assign`) so no cached signed-in page survives. A 200 with an unexpected body still goes to `/sign-in`; so does 401. Any other failure keeps the user in place with a toast showing the error.
- Labels "Log out" and "Sign out" and target sizes stay.

**Never:** No change to `endApiSession` or its callers (13.4), to `signOutAndContinueSetupAction` (13.6), to trusted devices, or app bearer tokens. No CHANGELOG edit.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Database session | `arrivo_session` | row gone, cookie expired, activity recorded, 200 | No error expected |
| Auth.js fallback | JWT cookie only | JWT cookie expired, activity recorded, 200 | No error expected |
| Enrollment pending | restricted session | same as signed in | No error expected |
| No session | no or dead cookie | nothing recorded | 401 `unauthenticated`; client goes to `/sign-in` |
| Store failure | row delete throws | nothing recorded, still signed in | 500; toast |
| Cross-site | foreign origin | nothing ends | 403 `forbidden` |

</intent-contract>

## Code Map

- `src/lib/db-session.ts` -- `endDatabaseSession` exists; add `endBrowserSession` beside it (`signOut` from `@/auth`). `setupAdminAction` keeps using `endDatabaseSession`.
- `src/lib/api/contract/auth.ts` -- add `endSession` (DELETE, same path as `createSession`, body `z.strictObject({})`, result `SessionEnded` from `src/data/types.ts`).
- `src/app/api/v1/auth/session/route.ts` -- add `DELETE` beside the public `POST`.
- `src/lib/services/auth-session.ts` -- add `signOutCurrentSession(actor)`; move `currentIdentity` logic from `src/app/(auth)/actions.ts`, keyed by `actor.userId`.
- `src/lib/api/group-c-invariants.test.ts` -- `ENROLLMENT_ROUTES` must include the session route.
- `src/lib/api/sign-out.ts` (new) -- client `signOutAndLeave()`; use `api`, `sessionEndedPath`, `authRedirectPath`.
- `src/components/arrivo/account-menu.tsx` -- replace the `<form action>` with a menu item `onClick`.
- `src/app/mfa-enrollment/form.tsx` -- call the helper; disable the button while pending. Check `sidebar-nav.test.tsx` and `bottom-tab-bar.test.tsx` mocks of `signOutAction`.
- `src/app/(auth)/actions.ts`, `scripts/auth-boundary.test.mjs` -- delete `signOutAction`.
- `tests/e2e/feature-map.mjs` -- map `src/lib/api/sign-out.ts` and the session route to every feature whose steps log out (`auth`, `account-menu`, `app-activity`, `app-bootstrap`, `mfa-policy`) and to `api`.

## Tasks & Acceptance

**Execution:** (tests first)

- [x] `src/lib/db-session.test.ts`, `db-session.ts` -- primitive
- [x] `src/lib/api/contract/auth.test.ts`, `auth.ts`, `src/lib/services/auth-session.test.ts`, `auth-session.ts`, `src/app/api/v1/auth/session/route.test.ts`, `route.ts`, `src/lib/api/group-c-invariants.test.ts` -- endpoint and matrix rows
- [x] `src/lib/api/sign-out.test.ts`, `sign-out.ts` -- client navigation and failure paths
- [x] `src/components/arrivo/account-menu.test.tsx`, `account-menu.tsx`, `src/app/mfa-enrollment/form.test.tsx`, `form.tsx`, `sidebar-nav.test.tsx`, `bottom-tab-bar.test.tsx` -- callers
- [x] `src/app/(auth)/actions.test.ts`, `actions.ts`, `scripts/auth-boundary.test.mjs` -- delete the action
- [x] `tests/e2e/features/api.feature`, `steps/api-auth.steps.ts` (new), `features/mfa-policy.feature` + its steps, `feature-map.mjs` -- API sign-out then replay answers 401; a restricted session signs out from the enrollment page
- [x] `docs/api-v1.md` (`### DELETE /api/v1/auth/session`), `docs/decisions/adr-api-staged-auth.md` if it counts server actions -- document

**Acceptance Criteria:**

- Given a signed-in browser on the production build, when the user chooses Log out, then they land on `/sign-in` and a request replaying the old cookie gets 401.
- Given a session owing MFA enrollment, when the user presses Sign out, then they land on `/sign-in` signed out.
- Given a sign-out, then Activity shows one Sign-out event for the account.

## Implementation Notes

- Branch `story/13-3-sign-out-api`; PR base `feature/api-v1`. Nothing committed.
- `signOutAndLeave()` answers `false` when the user stays signed in, so the enrollment button re-enables only then.
- `feature-map.mjs` also maps sign-out to `mfa` and `profile`, whose steps log out too.
- `docs/decisions/adr-session-ending-api-calls-go-through-end-api-session.md` still says every session-ending handler uses `endApiSession`; this route uses `endBrowserSession`. Not edited (13.4 owns `endApiSession`).

## Plan Change Log

## Review Triage Log

### 2026-12-08 — Review pass

- verdicts: 6 findings — high 0, medium 1, low 4, false 1, maybe-false 0
- findings:
  - `[low]` `[patch]` `docs/api-v1.md` still names two endpoints for enrollment-limited sessions — sign-out added in both places.
  - `[low]` `[patch]` `requireApiUser` comment stale — sign-out added.
  - `[low]` `[reject]` A database outage during authentication answers 401, so the client leaves for sign-in while the session survives — needs an outage at the moment of logout; the fix adds an error channel to `resolveSession`, used by every page and route.
  - `[medium]` `[defer]` A replayed Auth.js cookie is still accepted after sign-out — pre-existing stateless JWT; Auth.js is retired by story 13.11. RT-2 entry in `deferred-work.md` updated.
  - `[low]` `[patch]` Docs said a 500 means the session was not ended — reworded.
  - `[false]` `[reject]` Build-validator result stale — the fix is an edit to this plan; recorded below after the final run.

## Verification

**Commands:**

- `npx vitest run src/lib src/app/api/v1/auth src/components/arrivo src/app/mfa-enrollment "src/app/(auth)" scripts` -- expected: pass
- `build-validator` -- expected: lint, TypeScript, coverage, build, affected E2E pass

**Build-validator result:** PASS (2026-12-08) — lint, TypeScript, production build; coverage 9567 tests (lines 98.57%, functions 98.03%, branches 95.05%); affected E2E (full suite) 1449 passed. Branch `story/13-3-sign-out-api`, PR base `feature/api-v1`.

## Auto Run Result

**Summary:** sign-out is `DELETE /api/v1/auth/session`, built on `endBrowserSession`; the account menu and the MFA-enrollment form call it, and `signOutAction` is gone.

**Files:** `db-session.ts` (primitive); contract, route, `auth-session.ts` (endpoint); `src/lib/api/sign-out.ts`, `account-menu.tsx`, `mfa-enrollment/form.tsx` (callers); `(auth)/actions.ts` (action removed); E2E, feature map, docs. Also fixes two lost-click E2E steps (`auth.steps.ts`, `trip-cover-overflow.steps.ts`).

**Review:** quick; 3 low patched, 1 medium deferred (replayable Auth.js cookie), 2 rejected (outage answering 401; stale plan field). Follow-up review recommended: no.

**For the PR description:** no update steps. Visible change: a failed sign-out shows an error instead of an error page.

**Residual risks:** Auth.js fallback sessions stay replayable until 13.11; `adr-session-ending-api-calls-go-through-end-api-session.md` is amended in 13.4.
