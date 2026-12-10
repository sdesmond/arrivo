---
title: "Create the first admin through the API"
type: "feature"
ticket: "5"
created: "2026-12-09"
status: "built"
baseline_revision: "d773bb41682b47abbddec60784aded6ff72882cc"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context:
  - "{project-root}/AGENTS.md"
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
  - "{project-root}/_bmad-output/initiative-mobile-api/epic-unified-sessions/story-complete-mfa-sign-in-through-the-api-plan.md"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** First-admin setup is still the server action `setupAdminAction`, which signs in through Auth.js, so the new admin gets a JWT, not a database session.

**Approach:** Add public `POST /api/v1/setup`, move `AdminSetupForm` to `api()`, and delete `src/app/(auth)/actions.ts` with its allowlist lines.

## Boundaries & Constraints

**Always:**
- Branch workflow: build on `story/13-5-first-admin-api` created from the latest `feature/api-v1`; PR base `feature/api-v1`; switch back after opening it.
- Same checks, order and messages as the action: username, name, password rules (read per request; unreadable → 503 `password_policy_unavailable`), `bootstrapFirstAccount`, `account_created` recorded after commit.
- Success signs in through `signInWithPassword` with `keepSignedIn: true` (throttle, device cookie and sign-in activity as today), so the response sets `arrivo_session` and expires Auth.js cookies.
- Public route: same origin and JSON checks as sign-in; no per-user budget (the first account is one-shot).
- Form: labels, field order, focus, checklist, `method="post"`, error placement and messages unchanged; a refused password redraws the checklist from `policy`.

**Never:** No change to `bootstrapFirstAccount`, account setup or reset flows, or the `/setup` page guard. No app client or bearer token. `/api/auth/callback/credentials` keeps working.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Good setup | fresh app, valid fields | 204; admin row, `initializedAt` set, `arrivo_session` and device cookies; browser goes to `/trips` | No error expected |
| Already set up | closed app (incl. stale open form) | nothing written, no session | 409 `conflict` "Setup is already complete. Sign in to continue." |
| Taken username | fresh app, username exists | nothing written | 422 `validation_failed`, `fields.username` "That username is taken." |
| Bad field | invalid username, empty name, rule-breaking or mismatched password | nothing written | 422 with the action's message under that field; `policy` on a password refusal |
| Rules unreadable | policy read throws | nothing written | 503 `password_policy_unavailable` |
| Second attempt | setup already finished by the first | second admin not created | 409 as "Already set up" |

</frozen-after-approval>

## Code Map

- `src/app/(auth)/actions.ts` `setupAdminAction` -- logic to move into the service, then delete the file. `scripts/auth-boundary.test.mjs` `AUTH_ACTIONS` pins its export; remove the entry.
- `src/lib/api/contract/auth.ts` -- add `createFirstAdmin` (`POST /api/v1/setup`, `status: 204`; strict body `client` web, `username`, `name`, `password`, `confirmPassword` strings, unconstrained so the service judges and words each).
- `src/lib/services/auth-session.ts` `signInWithPassword` -- reuse for the sign-in. Put the new service in `src/lib/services/app-setup.ts` (new). `fieldRefusal` in `account-security-internal.ts` builds the 422 with `policy`.
- `src/app/api/v1/setup/route.ts` (new) -- `apiRoute(createFirstAdmin, ..., { public: true })`; pattern: `auth/session/route.ts`.
- `src/lib/app-bootstrap.ts`, `src/lib/password-policy*.ts`, `src/lib/username.ts` -- reuse as the action does; `isAppSetupOpen` (`src/lib/app-setup.ts`) stays for the page.
- `src/components/arrivo/auth-forms.tsx` `AdminSetupForm` -- `useActionState` today; follow `SignInSteps` (`api()`, `pending`, `signInError`, `ApiClientError.policy`). Drop `action` prop and `ActionState`.
- `src/app/(auth)/setup/page.tsx` -- drop the action import and prop.
- `eslint.config.mjs` (`useServerAllowlist`, `serverActionWaitAllowlist` -- `app-bootstrap.steps.ts`), `scripts/eslint-use-server.test.mjs` -- remove the lines.
- `tests/e2e/steps/app-bootstrap.steps.ts` (`submitSignUp`, bad-field step at ~172) -- swap `waitForServerActionResponse` / raw `/setup` wait for `waitForApiResponse` on `/api/v1/setup`. `tests/e2e/features/app-bootstrap.feature` gains a second-attempt scenario; `integrated-onboarding.feature` needs no edit unless it submits setup.
- `tests/e2e/feature-map.mjs` -- map the route, service and contract to `app-bootstrap` (and `SIGN_IN` consumers); drop `src/app/(auth)/actions.ts` entries (lines ~377, 741, 797, 813, 910).
- `docs/api-v1.md` (Sign-in section, public-endpoint and rate-limit wording), `docs/decisions/adr-api-staged-auth.md` (server-action count 5 → 4).

## Tasks & Acceptance

**Execution:** (tests first)

- [ ] `src/lib/services/app-setup.test.ts`, `app-setup.ts`, `src/lib/api/contract/auth.test.ts`, `auth.ts`, `src/app/api/v1/setup/route.test.ts`, `route.ts` -- endpoint and every matrix row
- [ ] `src/components/arrivo/auth-forms.test.tsx`, `auth-forms.tsx`, `src/app/(auth)/setup/page.test.tsx`, `page.tsx` -- form on `api()`: submits, shows error text, redraws checklist from `policy`, stays busy on success
- [ ] `src/app/(auth)/actions.test.ts`, `actions.ts` (delete both), `scripts/auth-boundary.test.mjs`, `scripts/eslint-use-server.test.mjs`, `eslint.config.mjs` -- retire the action and allowlists
- [ ] `tests/e2e/features/app-bootstrap.feature`, `steps/app-bootstrap.steps.ts`, `feature-map.mjs` -- await the API response; assert `arrivo_session` and no Auth.js cookie; refuse a second setup
- [ ] `docs/api-v1.md`, `docs/decisions/adr-api-staged-auth.md` -- `### POST /api/v1/setup` (**Auth** none, `Idempotency-Key` no), remove "first-admin setup" from the Auth.js cookie sentence, update the action count

**Acceptance Criteria:**

- Given a fresh app on the production build, when the setup form is submitted, then the browser lands on `/trips` holding `arrivo_session` and no Auth.js session cookie.
- Given setup finished, when a second setup is posted, then 409 and no second account exists.
- Given `src/app/(auth)/actions.ts`, then it no longer exists and neither allowlist names it or `app-bootstrap.steps.ts`.

## Implementation Notes

## Plan Change Log

## Review Triage Log

Round 1 saw only the new files (staged diff omitted modified and deleted files); round 2 re-ran all lenses on the full diff.

| Finding | Verdict | Route | Evidence |
|---|---|---|---|
| bcrypt runs before the closed check on a public route | medium | patch | Fixed: `isAppSetupOpen()` read after validation, before the hash; test added. |
| `recordActivity` and the 409 throw sit inside the unique-violation `try` | low | patch | Fixed: `try` narrows to `bootstrapFirstAccount`; test added. |
| Concurrent same-username setup returns 422 not 409 | false | reject | `bootstrapFirstAccount` locks the app-state row, so the loser sees closed. |
| Sign-in fails after commit, retry gets 409 | low | reject | Documented design (Design Notes, `docs/api-v1.md`); user signs in at `/sign-in`. |
| `mfaRequired` result ignored | false | reject | A new admin has no MFA enrolled. |
| Doc omits 429 from the post-commit sign-in | low | patch | Fixed: 429 bullet added to `docs/api-v1.md`. |
| NUL in `name`, stale AGENTS.md count | low | defer | Pre-existing / agent-context file; logged in deferred-work. |
| Name length cap, per-IP rate limit | low | defer | Action had neither; intent excludes a per-user budget. Logged in deferred-work. |
| Checklist reverts to page-load policy after an unrelated error | low | reject | Rare, and the fix adds state for a cosmetic effect. |
| `onCreated` throwing inside `try` | false | reject | Default is `window.location.assign`, which does not throw. |
| Unique violation may not be the username index | low | defer | Pre-existing in the action; only the username can collide on a fresh app. |
| Closed app with invalid body answers 422 | low | reject | Intent keeps the action's check order. |
| Feature map lacks `auth-session.ts` | false | reject | `app-bootstrap` spreads `CREDENTIALS`, which includes `SIGN_IN`. |
| No-JS setup is gone | low | reject | Accepted by the ADR. |
| Second-setup E2E posts with the signed-in cookie | low | reject | The 409 comes from app state, not the caller's session. |

## Design Notes

`signInWithPassword` runs after the bootstrap commit. If it fails (throttle, DB blip) the admin exists but there is no session; the user signs in at `/sign-in`, which the closed `/setup` page already redirects to. The service lets that error propagate rather than rolling back.

## Verification

**Commands:**

- `npx vitest run src/lib/services/app-setup.test.ts src/app/api/v1/setup src/components/arrivo/auth-forms.test.tsx "src/app/(auth)" src/lib/api scripts` -- expected: pass
- `build-validator` -- expected: lint, TypeScript, coverage, build, affected E2E pass

**Build-validator result:** Branch `story/13-5-first-admin-api`, PR base `feature/api-v1`. After review patches (closed-check before hashing, narrower try, 429 doc line) lint, tsc and the related unit tests were re-run and pass; the full validator was not re-run (E2E is 11.8h). Before them: Lint PASS, TypeScript PASS, production build PASS, coverage PASS (9590 tests; 97.7% lines, 95.0% branches). Affected E2E resolved to the full suite: 1445 passed, 7 failed (6 `api-documents-covers` upload-policy examples timing out in the Background step, 1 `packing-tab` locator timeout) in an 11.8h run. Both features re-ran alone: 219 passed. `app-bootstrap` and `password-policy` passed in the full run. Treated as load timeouts, first failure recorded here.
