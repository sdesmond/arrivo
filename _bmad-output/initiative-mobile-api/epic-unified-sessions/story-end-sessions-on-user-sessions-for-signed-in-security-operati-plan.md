---
title: "End sessions on user_sessions for signed-in security operations"
type: "feature"
ticket: "4"
created: "2026-12-08"
status: "built"
baseline_revision: "16a8e5f62fdf508b8d9b0aaf46f2cf8c9f721256"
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
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
  - "{project-root}/docs/decisions/adr-session-ending-api-calls-go-through-end-api-session.md"
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** `endApiSession` predates database sessions: a failed row delete leaves `arrivo_session` set, and a failed Auth.js sign-out turns a committed operation into a 500 (retro L-6). Two dialogs do nothing on an unreadable success body (F4), and nothing pins how sign-in treats a dead `arrivo_device` (F10).

**Approach:** Build `endApiSession` on 13.3's `endBrowserSession`, make it never fail, give the dialogs a `/sign-in` fallback, and add the regressions.

## Boundaries & Constraints

**Always:**
- `endApiSession` serves sign out everywhere, removing the current browser, password change, MFA confirm and disable, account deletion and admin self-deletion. It runs only after the operation committed, so it always resolves `{ signedOut: true, redirectTo }`.
- It deletes this browser's row and expires `arrivo_session` and any Auth.js session cookie. If the row delete or Auth.js sign-out fails, the failure is logged and `arrivo_session` is still expired.
- Other sessions stay revoked as today: the `session_version` bump, or the `trusted_devices` cascade. Response bodies, statuses and notices are unchanged.
- `DELETE /api/v1/auth/session` keeps 13.3's behavior: a failed row delete throws and the browser stays signed in.
- An `arrivo_device` matching no row for this account: username and IP throttle keys, MFA code asked, a new device row and cookie.

**Never:** No schema change, no deleting other sessions' rows beyond what the cascade does, no sessions list endpoint (13.9), no setup or link flows, no CHANGELOG edit.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Normal end | committed operation | row gone, cookies expired, body returned | No error expected |
| Row delete fails | store down | cookie still expired, Auth.js signed out, body returned | logged |
| Auth.js sign-out fails | throws | `arrivo_session` expired, body returned (L-6) | logged |
| Dialog, odd 200 | account delete or MFA disable body fails `sessionEndedPath` | goes to `/sign-in` | No message |
| Dead device cookie | password sign-in after a password change | treated as a new browser | No error expected |

</intent-contract>

## Code Map

- `src/lib/api/session.ts` -- `endApiSession`; today `endDatabaseSession().catch()` then unguarded `signOut`.
- `src/lib/db-session.ts` -- `endBrowserSession`, `endDatabaseSession`, `cookieOptions`. Add the fallback that only expires cookies (e.g. `abandonBrowserSession`); keep `endBrowserSession` throwing.
- `src/lib/api/session.test.ts` -- the case "does not report success when ending the session fails" is now wrong; replace it.
- `src/lib/services/account-sessions.ts`, `account-password.ts`, `account-mfa.ts`, `admin-users.ts` -- callers; expected unchanged.
- `src/app/(app)/profile/delete-account-dialog.tsx`, `security-section.tsx` -- `if (path) router.push(path)`; add `?? "/sign-in"`. Colocated tests.
- `src/lib/authorize-credentials.ts`, `trusted-devices.ts` -- F10 already behaves; tests only.
- `tests/e2e/steps/api-account-security.steps.ts` -- "the response expires the session cookie" must require `arrivo_session` (`DATABASE_SESSION_COOKIE`, `tests/e2e/session-cookie.ts`).
- `tests/e2e/features/api-account-security.feature`, `api-admin.feature`, `profile.feature` -- a replayed old cookie must get 401 after every operation; add where missing (MFA disable, admin self-deletion). Add the dead-device sign-in scenario.
- `docs/api-v1.md`, the ADR in `context:` -- the helper now deletes the database session and never fails; sign-out is the one endpoint that uses the primitive directly.
- `_bmad-output/initiative-mobile-api/deferred-work.md` -- mark F4, F10 and L-6 completed in the file's existing style.

## Tasks & Acceptance

**Execution:** (tests first)

- [x] `src/lib/db-session.test.ts`, `db-session.ts`, `src/lib/api/session.test.ts`, `session.ts` -- never-failing session end
- [x] `src/app/(app)/profile/delete-account-dialog.test.tsx`, `delete-account-dialog.tsx`, `security-section.test.tsx`, `security-section.tsx` -- F4 fallback
- [x] `src/lib/authorize-credentials.test.ts`, `trusted-devices.test.ts` -- F10 regressions
- [x] E2E features, steps and `tests/e2e/feature-map.mjs` -- as in the Code Map
- [x] `docs/api-v1.md`, the ADR, `deferred-work.md` -- record

**Acceptance Criteria:**

- Given the production build, when any of the seven operations ends the caller's session, then the response expires `arrivo_session` and a replayed old cookie gets 401.
- Given an admin self-deletion that committed, when ending the session fails, then the request still answers 200 with the sign-in redirect.
- Given a browser whose `arrivo_device` was forgotten by a password change, when the user signs in again, then it holds a new device cookie.

## Implementation Notes

- `endApiSession` calls `endBrowserSession`; on failure it logs the error name only (a drizzle message carries the token hash) and calls the new `abandonBrowserSession`, which expires `arrivo_session` and any Auth.js session cookie.
- The cookie-expiry and replay assertions moved to `tests/e2e/api-support.ts`, shared by the account-security and admin-deletion steps; both now require `arrivo_session`.
- `profile.feature` needed no change: the replay gaps were MFA disable and admin self-deletion, covered in `api-account-security.feature` and `api-admin.feature`.
- Outside the plan: `packing-tab.steps.ts` waits for the section form to close (repeat E2E failure, see `deferred-work.md`).

## Plan Change Log

## Review Triage Log

### 2026-12-08 — Review pass

- verdicts: 2 findings — high 0, medium 1, low 0, false 1, maybe-false 0
- findings:
  - `[medium]` `[patch]` A non-JSON 200 makes `api()` throw, so both dialogs showed a save error after the change committed — the catch treats a 200 `ApiClientError` as ended (disable only in the security section); tests throw what the client throws.
  - `[false]` `[reject]` A failed row delete skips Auth.js `signOut` — for a JWT session sign-out only expires the cookie, which `abandonBrowserSession` does; no sign-out event exists.

## Verification

**Commands:**

- `npx vitest run src/lib "src/app/(app)/profile" src/app/api/v1 scripts` -- expected: pass
- `build-validator` -- expected: lint, TypeScript, coverage, build, affected E2E pass

**Build-validator result:** PASS (2026-12-08) — lint, TypeScript, production build; coverage 9575 tests (lines 98.57%, functions 98.03%, branches 95.06%); affected E2E (full suite) 1451 passed. Branch `story/13-4-end-sessions-on-user-sessions` (stacked on `story/13-3-sign-out-api`), PR base `feature/api-v1`.

## Auto Run Result

**Summary:** `endApiSession` is built on `endBrowserSession` and never fails (L-6); the account-deletion and MFA-disable dialogs go to `/sign-in` on an unreadable success body (F4); a dead `arrivo_device` is pinned as a new browser (F10, behavior unchanged).

**Files:** `src/lib/api/session.ts`, `db-session.ts` (session end and cookie-only fallback); the two profile dialogs; unit and E2E regressions; docs, ADR, `deferred-work.md`.

**Review:** quick; 1 medium patched, 1 false rejected. Follow-up review recommended: no.

**For the PR description:** no update steps. Visible change: account deletion and MFA disable no longer stall or show an error after succeeding.

**Residual risks:** the session-end failure paths are covered by unit tests only. `reservations` "A lodging reservation and its budget survive reload" failed once during the build with no established cause (recorded in `deferred-work.md`).
