---
title: "Complete account setup links through the API"
type: "feature"
ticket: "6"
created: "2026-12-10"
status: "built"
baseline_revision: "493b125dbb59c72449f786b64a3d09133a5ad6b9"
route: "full"
route_source: "auto"
risk: "high"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter","edge-case-hunter","verification-gap","intent-alignment"]
review_loop_iteration: 0
context:
  - "{project-root}/AGENTS.md"
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
  - "{project-root}/_bmad-output/initiative-mobile-api/epic-unified-sessions/story-create-the-first-admin-through-the-api-plan.md"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Finishing an account from a setup link still runs through two server actions that sign in through Auth.js, so the new user gets a JWT, not a database session. The setup cookie is scoped to `/account-setup`, a path an API client never sends.

**Approach:** Scope `arrivo_account_setup` to `/api/v1/account-setup`; add public `GET /api/v1/account-setup` (link status) and `POST /api/v1/account-setup/complete` (saves, consumes, signs in on a database session); move the page to `api()`, sign out and continue through `DELETE /api/v1/auth/session`, and delete `src/app/account-setup/actions.ts`. Extract the link-cookie helper that stories 7 and 8 reuse, and supersede the setup-token ADR.

## Boundaries & Constraints

**Always:**
- Branch workflow: build on `story/13-6-account-setup-api` from the latest `feature/api-v1`; PR base `feature/api-v1`; switch back after opening it.
- The cookie holds the raw token, is revalidated by digest on every request, never outlives the link, and is sent to no path outside `/api/v1/account-setup`.
- Check order, messages and activity as the actions: name, link, signed-in account, rules (unreadable → 503 `password_policy_unavailable`), hash, complete; `setup_completed` recorded after commit with identities only.
- Every unusable link is the same generic result and clears the cookie; `GET` and `complete` never extend or consume beyond the guarded completion.
- Success signs in through `signInWithPassword` with `keepSignedIn: true`; a database session already held by this browser is replaced.
- Page and dialog: copy, labels, focus on the refused field, checklist from `policy`, non-dismissable dialog and sign-out prompt unchanged.
- Sign-out and continue re-checks the link first: a dead link ends nothing and shows the unavailable page.

**Never:** No change to `completeAccountSetup`, `resolveAccountSetupContext` semantics, link issuance, or the reset and recovery flows. No bearer or app client. The `/account-setup/open` URL emailed to users stays.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Open link | valid token | 303 to `/account-setup`, cookie `Path=/api/v1/account-setup`, `Max-Age` ≤ remaining life | bad token: cookie cleared, same redirect |
| Status ready | valid cookie, anonymous or same account | 200 `{ state: "ready", username, policy }` | rules unreadable: 503 `password_policy_unavailable` |
| Status other account | valid cookie, signed in as someone else | 200 `{ state: "sign_out_required" }` | none |
| Status unusable | no, bad, replaced, expired, deleted or throttled link | 200 `{ state: "unavailable" }`, cookie cleared | none |
| Complete | ready link, valid fields | 200 `{ signedIn: true }`; password and name saved, link consumed, `arrivo_session`, cookie cleared, activity | sign-in refused after commit: `{ signedIn: false }`, page goes to `/sign-in` |
| Bad field | empty name, rule-breaking or mismatched password | nothing saved, link intact | 422 under `name`, `password` or `confirmPassword`; `policy` on a password refusal |
| Dead link | unusable at complete (incl. race loser) | nothing saved, cookie cleared | 404 `not_found`; page shows unavailable |
| Other account | signed in as someone else | nothing saved | 409 `conflict`; page re-reads status |
| Transient conflict | completion answers `retry` | link still live | 503 `server_error` "Something went wrong. Try again." |
| Sign out and continue | prompt shown, link live | session ended, SignOut recorded, page reloads on the dialog, cookie and expiry unchanged | link dead: nothing ended, unavailable page |

</frozen-after-approval>

## Code Map

- `src/app/account-setup/actions.ts` -- both actions move into `src/lib/services/account-setup.ts`; delete file and test. Pinned in `scripts/auth-boundary.test.mjs` (`AUTH_ACTIONS`), `eslint.config.mjs` (lines ~47, ~55), `scripts/eslint-use-server.test.mjs` (also uses it as the "beside an allowlisted file" sample at ~33: pick another allowlisted file), `scripts/eslint-server-action-wait.test.mjs`.
- `src/lib/account-setup-session.ts` -- cookie constants and `Set-Cookie` builders. Extract `src/lib/credential-link-cookie.ts` (name, path → `set(token, expiresAt, {https, now})`, `clear(https)`); account setup passes `/api/v1/account-setup`. `resolveAccountSetupContext` unchanged.
- `src/app/account-setup/open/route.ts` -- same exchange, new cookie path via the helper.
- `src/app/account-setup/page.tsx` -- drops cookie reads; renders new `src/components/arrivo/account-setup-flow.tsx` (client, `AccountSetupFlowProps` interface; `api(getAccountSetup)`, a `role="status"` loading line, ready → `AccountSetupDialog`, `sign_out_required` → `AccountSetupSignOut`, unavailable heading and copy as today; each state's `h1` takes focus as `tabIndex={-1}` does today). Dialog and sign-out components move off `useActionState`; follow `AdminSetupForm` (`api()`, `pending`, `ApiClientError.fields`/`policy`).
- `src/lib/api/contract/account-setup.ts` (new) -- `getAccountSetup` (GET `/api/v1/account-setup`), `completeAccountSetup` (POST `/api/v1/account-setup/complete`, body `client`, `name`, `password`, `confirmPassword`, strings unconstrained). Types `AccountSetupStatus`, `AccountSetupResult` in `src/data/types.ts`; delete `AccountSetupActionState`.
- `src/app/api/v1/account-setup/route.ts`, `.../complete/route.ts` (new) -- `apiRoute(..., { public: true })`; pattern `api/v1/setup/route.ts`.
- `src/lib/services/auth-session.ts` `signInWithPassword`, `src/lib/db-session.ts` (`startSession` replaces a held cookie's row, `resolveSessionUser`), `account-security-internal.ts` `fieldRefusal`, `password-policy.ts` `failedPasswordField` -- reuse.
- `src/lib/api/api-reference.test.ts`, `handler-coverage.test.ts`, `group-c-invariants.test.ts`, `admin-routes-invariant.test.ts` -- run after adding the routes; extend any route list that names public routes (like `/api/v1/setup`).
- `src/proxy.ts` -- `/account-setup` keeps its no-store and no-referrer headers; `/api/v1` already public.
- `tests/e2e/steps/account-setup.steps.ts`, `integrated-onboarding.steps.ts` (~67, ~99, ~259) -- replace `waitForServerActionResponse` with `waitForApiResponse`; cookie assertions note the path. `tests/e2e/feature-map.mjs` -- map new files (`account-setup`, `integrated-onboarding`, credentials groups); drop `server-action.ts` if unused there.
- `docs/api-v1.md` (new `## Account setup`), `docs/decisions/adr-api-staged-auth.md` (action count 4 → 2), new ADR superseding `adr-setup-token-lives-in-a-scoped-cookie-and-is-revalidated-per-request.md` (add a "Superseded by" line there).

## Tasks & Acceptance

**Execution:** (tests first)

- [ ] `src/lib/credential-link-cookie.test.ts`, `.ts`; `account-setup-session.test.ts`, `.ts`; `open/route.test.ts`, `route.ts` -- helper, new path, `Max-Age` cap, clear
- [ ] `src/lib/api/contract/account-setup.test.ts`, `.ts`; `src/data/types.ts` -- strict bodies, GET shape
- [ ] `src/lib/services/account-setup.test.ts`, `.ts`; `src/app/api/v1/account-setup/**/route.test.ts`, `route.ts` -- every matrix row, cookie cleared on unusable, activity after commit, sign-in failure → `signedIn: false`
- [ ] `account-setup-flow.test.tsx`, `.tsx`; `account-setup-dialog.test.tsx`, `.tsx`; `account-setup-sign-out.test.tsx`, `.tsx`; `page.test.tsx`, `page.tsx` -- states, field focus, policy redraw, re-check before sign-out
- [ ] delete `actions.ts`, `actions.test.ts`; update `scripts/*.test.mjs`, `eslint.config.mjs`
- [ ] `tests/e2e/features/account-setup.feature`, steps, `integrated-onboarding.steps.ts`, `feature-map.mjs` -- API waits; scenario asserting the cookie path
- [ ] `docs/api-v1.md`, both ADRs

**Acceptance Criteria:**

- Given a pending account's link, when its owner completes the form on the production build, then they land on `/trips` holding `arrivo_session` and no Auth.js cookie, and the link is consumed.
- Given an open setup context, then the browser's `arrivo_account_setup` cookie has `Path=/api/v1/account-setup` and a request to any other path carries none.
- Given expired, replaced, reused or deleted links, or signed in as another account, then `account-setup.feature` shows the generic or sign-out result and saves nothing.
- Given `src/app/account-setup/actions.ts`, then it no longer exists and no allowlist names it.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Finding | Lens | Verdict | Route | Evidence |
|---|---|---|---|---|
| Unmount/stale-read test cannot fail | verification-gap, blind | medium | patch | Removing the `current` guards left the test green. Replaced with two StrictMode stale-read tests (status, failure); both fail without the guards. |
| ADR omits public-GET side effect, JS round trip, in-flight cookies | blind | low | patch | Added a Consequences section to the new ADR. |
| Unexpected post-commit sign-in error returns 500 | edge, blind | low | rejected | Deliberate and tested ("lets an unexpected sign-in failure propagate"); a database failure is a real server error, and refusals and lockout already map to `signedIn: false`. |
| No retry control in `failed` state | edge, blind, verification-gap | low | rejected | Same alert as the old unavailable-rules page; a retry button adds UI surface. Recorded in the ADR. |
| Name unbounded or holds NUL | edge, blind | low | rejected | Old action took the same unconstrained trimmed name; the plan leaves strings unconstrained. |
| Password unbounded | edge | false | rejected | `validateNewPassword` checks length and the 72-byte cap before the hash. |
| 503 on sign-out re-check shows "Could not sign out" | edge | low | rejected | Needs the other session to end between page load and click, then the rules to fail. |
| `onFinished` throwing is reported as a password error | edge, blind | low | rejected | The default `leave` only assigns the location; callers are test-only. |
| Any 404 or 409 treated as dead link or conflict | edge | low | rejected | Contract answers exactly those; no other source on these routes. |
| `setPending(false)` skipped on 404, 409, unavailable | blind | false | rejected | Each path unmounts the form (`onUnavailable`, `reread`). |
| Legacy-path cookie never cleared | edge | low | rejected | Accepted in Design Notes; recorded in the ADR. |
| `signInError` imported from `mfa-code-form` | blind | low | rejected | Reuses existing wording; no harm named. |
| Lint directive inconsistent | blind | false | rejected | ESLint run clean. |
| `vi.stubGlobal` cleanup in test body | blind | low | rejected | Cosmetic. |
| `clearOptions` and string builder could drift | blind | low | rejected | Both are built from the same `path`; no drift is demonstrated. |
| Sign-out activity not asserted | blind, verification-gap | false | rejected | Recorded by `auth-session.ts:112` in the shared `DELETE` endpoint. |
| No E2E for signedIn false, 503, retry | blind | low | rejected | Service tests cover each matrix row. |
| Plan status, api-reference tests unchanged, force-dynamic, 429 docs | blind | false | rejected | Plan status is process state; `src/lib/api` and `scripts` tests pass; the rest is cosmetic. |
| Intent alignment | intent-alignment | none | none | Diff implements the web-client reading with behavioural parity; no divergence. |

## Design Notes

The page can no longer read the cookie (the path excludes it), so link status moves to the client and the status endpoint clears a stale cookie itself; that replaces the old redirect through `/account-setup/open` with no token. Sign-out and continue stays client orchestration (status re-check, then the existing `DELETE`, then a full load of `/account-setup`), so `DELETE /api/v1/auth/session` is unchanged. Cookies set under the old `/account-setup` path expire with their links and are read by nothing.

## Verification

**Commands:**

- `npx vitest run src/lib/credential-link-cookie.test.ts src/lib/account-setup-session.test.ts src/lib/services/account-setup.test.ts src/app/account-setup src/app/api/v1/account-setup src/components/arrivo/account-setup src/lib/api scripts` -- expected: pass
- `build-validator` -- expected: lint, TypeScript, coverage, build, affected E2E pass

**Build-validator result:** `build-validator` not run: `--affected` resolves to the full E2E suite for this change (the 13.5 full run took 11.8h), a user-initiated run. Ran instead: ESLint clean; `tsc --noEmit` clean; `npm run build` passes; `npm run test:coverage` passes (97.74% lines, 95.02% branches, 98.04% functions); targeted vitest (components, service, scripts, `src/lib/api`) passes; E2E by feature on the production build passes: account-setup 29, integrated-onboarding 6, password-policy 18, setup-link-regeneration 8, unfinished-account-deletion 6, add-user-dialog 5. Coverage was run before the review patch, which only changed one test file and the ADR.
