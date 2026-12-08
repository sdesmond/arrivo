---
title: "Fix the epic 12 retrospective findings"
type: "bugfix"
ticket: ""
created: "2026-12-07"
status: "in-progress"
baseline_revision: "c6ab9e50"
route: "full"
route_source: "retrospective"
risk: "low"
review: "thorough"
review_source: "retrospective"
lenses_ran: []
review_loop_iteration: 0
context: [_bmad-output/initiative-mobile-api/AGENTS.md, _bmad-output/initiative-mobile-api/epic-web-api-cleanup/epic-web-api-cleanup-retrospective.md]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The epic 12 retrospective found defects in tests, guards, one admin dialog and some stale text. The user's rule: fix unless there is a good reason to defer.

**Approach:** One small story that fixes each finding below. No contract, schema, environment or UI layout change.

- **RT-1:** "Removing the current browser" fails intermittently. The test is wrong, not the product: `scenario.signIn` puts the real device id in the session token, and the step `this browser is a trusted device` then inserts a second device and overwrites the cookie. Removing that one leaves the token's device active, so a cookie re-issued by an in-flight request stays valid. In production the removed device is the token's, and `isTokenRevoked` refuses it.
- **L-2:** The admin delete dialog says "Couldn't delete" after a 500 or an unreadable response, when the deletion may have committed.
- **L-3:** Nothing pins the eight auth server actions; lint allows any function in the four files.
- **L-4:** Features whose steps import `tests/e2e/api-response.ts` do not all list it.
- **L-5:** `tests/e2e/server-action.ts` still runs the full suite, though only auth steps may import it.
- **AV-3:** Three hand-written SQLSTATE cause walks remain beside `hasSqlState`.
- **L-6, AV-5:** Stale comments, test titles and one ADR line.
- **P-4:** One unused E2E step, and one step that does not await its PATCH.
- **P-1, P-3:** No rule for a repeated E2E failure or for pinning a review.
- **Phase 6b:** The plan document does not list the streams and stored files the phone app needs.

## Boundaries & Constraints

**Always:** Branch `story/12-9-retro-remediation` from latest `feature/api-v1`; PR base `feature/api-v1`. Tests first. The retrospective and this plan go in their own docs commit.

**Never:** Change session, sign-out or device-revocation behavior. Change an `/api/v1` answer. Edit `CHANGELOG.md`. Guard non-admin `revalidatePath` calls or add a retry to own-account deletion (deferred, see Design Notes).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error handling |
| --- | --- | --- | --- |
| Admin delete answers 500 | `ApiClientError(500, "server_error")` | "could not be confirmed" path, same as status 0 | Users refreshed |
| Proxy 502/504 or unreadable 2xx | code `server_error` | same | Users refreshed |
| Admin delete answers 503 `deadline_exceeded` or `retry_later` | known refusal | unchanged: failure message, dialog stays | nothing committed |
| Ninth export in an auth `actions.ts` | any new exported function | test fails naming it | — |
| Step file imports `api-response` | its feature entry lacks the helper | feature-map test fails naming the entry | — |
| Current browser removed, old cookie replayed | token's own device deleted | `/api/v1/me` answers 401 | — |

</frozen-after-approval>

## Code Map

- `tests/e2e/steps/api-account-security.steps.ts:139-144` -- `this browser is a trusted device`; used only by `api-account-security.feature:35`.
- `src/components/arrivo/delete-account-dialog.tsx` `isLost` -- add `failure.error.code === "server_error"`. `src/lib/api/errors.ts:151` and `client.ts:104,123` produce that code.
- `scripts/auth-boundary.test.mjs` (new) -- pin exports of the four files: `signInAction`, `verifyMfaAction`, `setupAdminAction`, `signOutAction`, `completeAdminRecoveryAction`, `completePasswordResetAction`, `completeAccountSetupAction`, `signOutAndContinueSetupAction`.
- `scripts/feature-map.test.mjs`, `tests/e2e/feature-map.mjs` -- helper-import clause; `server-action.ts` at `:1765` moves from `SHARED_GLOBS` to the `auth`, `app-bootstrap`, `account-setup`, `integrated-onboarding` and `password-reset` entries.
- `src/lib/api/idempotency.ts:88` `isLockTimeout`, `src/lib/request-deadline.ts:32` `isStatementCanceled`, `src/lib/error-utils.ts:59` `isUniqueViolation` -- implement with `hasSqlState`; map `src/lib/sql-state.ts` wherever the new importers are reached.
- `src/proxy.ts:23-25` -- storage and event routes use `requireUser()`, `/api/v1` uses `requireApiUser()`.
- `src/lib/trip-events.test.ts:644`, `src/components/arrivo/trip-share-dialog.test.tsx:185`, `src/components/arrivo/use-trip-share-invite-form.test.ts:366` -- "server action" wording.
- `docs/decisions/adr-api-contracts.md:35` -- "server actions that still call them".
- `tests/e2e/steps/day-planning-trip-dates.steps.ts` -- delete the unused `I change the trip date range to {string} through {string}` (`:362`); `I delete the displaced events` (`:460`) awaits `waitForTripPatchResponse` like `:437`.
- `_bmad/custom/bmad-build.toml` `persistent_facts` -- two rules.
- `docs/plans/mobile-api.md:408` (6b) -- streams and `/api/storage/` item.

## Tasks & Acceptance

**Execution (tests first):**

- [ ] `tests/e2e/steps/api-account-security.steps.ts` -- the step reads the device row sign-in created for the user (exactly one) instead of inserting one and swapping the cookie; add a replay of the pre-removal session cookie answering 401 to the scenario (existing step `the session I had before is refused by the API`) in `api-account-security.feature`.
- [ ] `src/components/arrivo/delete-account-dialog.test.tsx`, then the dialog -- 500 and `server_error` rows; 503 refusals unchanged.
- [ ] `tests/e2e/features/admin-account-deletion.feature` and its steps -- scenario: the delete request is answered 500 (`page.route`), and the admin sees "Couldn't confirm the deletion. Review Users." on a refreshed Users list.
- [ ] `scripts/auth-boundary.test.mjs` (new) -- the exports of the four files are exactly the eight names.
- [ ] `scripts/feature-map.test.mjs` -- clause: an entry whose step files import `api-response` lists it; then fix the entries and move `server-action.ts`.
- [ ] `src/lib/error-utils.test.ts`, `src/lib/api/idempotency.test.ts`, `src/lib/request-deadline.test.ts` -- a code nested two causes deep is recognized; then use `hasSqlState`.
- [ ] Comments, test titles, ADR line, E2E step cleanup.
- [ ] `bmad-build.toml`: "A pinned review records its reason in the plan." and "An E2E scenario that has failed before and fails again is investigated, not deferred again."
- [ ] `docs/plans/mobile-api.md` 6b: make live-update streams and stored files answer 401 and accept app bearer sessions.
- [ ] `_bmad-output/initiative-mobile-api/deferred-work.md` -- mark the fixed entries completed; widen the revalidate entry to all ten services; add the own-deletion retry and sign-out race entries with their reasons.

**Acceptance Criteria:**

- Given the fixed step, when the current-browser scenario runs ten times, then it passes every time.
- Given a temporary extra export in `src/app/(auth)/actions.ts`, when the boundary test runs, then it fails.
- Given the production build, when affected E2E runs, then it passes.

## Design Notes

Deferred, each with its reason:

- **Unguarded `revalidatePath` outside admin services:** it throws only outside a request; never observed in a route.
- **Own-account deletion has no deadlock retry:** needs a lock cycle during a one-off action; nothing is written and a second click works.
- **Plain sign-out can be undone by a request answering after it** (same cookie race as RT-1, device row stays active; not observed): narrow window, and phase 6a's database sessions remove it. Fixing now would mean deleting the device, which also forgets "don't ask for a code".
- **Three one-off E2E failures** (MFA stale save, budget conversion, packing label): seen once each; the new repeat rule covers them.
- **Phone access to streams and files:** no phone app yet.

## Verification

**Commands:**

- `npx vitest run src/components/arrivo/delete-account-dialog src/lib scripts` -- expected: pass
- `node scripts/run-e2e.mjs --server=kill --grep="Removing the current browser"`, ten times in a loop (the runner does not forward `--repeat-each`) -- expected: ten passes
- `build-validator` -- expected: lint, TypeScript, coverage, build and affected E2E pass

**Build-validator result:** Pending.
