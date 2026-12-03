---
title: "Delete the account through the API"
type: "feature"
ticket: 6
created: "2026-12-03"
status: "built"
baseline_revision: "1789a3717eeb8e4ff064045373c936783fac3169"
route: "full"
route_source: "auto"
risk: "high"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent">

## Intent

**Problem:** Self-deletion is tied to a profile server action.
**Approach:** Add authenticated `POST /api/v1/me/delete` and migrate the profile dialog.

## Boundaries & Constraints

**Always:** Keep deletion transaction, lock order, race marker, session-version recheck, password limit, deletion-specific throttle, and post-commit effects. Work on `story/10-6-account-deletion-api` in the main checkout. PR base is `feature/api-v1`; verify before opening.
**Never:** Add replay storage, expose deletion details, enable forced-enrollment access, or change admin deletion.

## I/O & Edge-Case Matrix

| Input or state | Result |
| --- | --- |
| Correct password and current trip choices | 200 `SessionEnded`, cookie cleared, redirect to `/sign-in` |
| Wrong password | 422 password field error and recorded failure |
| Delete throttle locked | 429 `locked_out` with Retry-After, no bcrypt |
| Malformed body or over-limit password | 422 before bcrypt |
| Last completed admin | 409 conflict with existing message |
| Shared trip choices stale | 409 with `error.stale: true`; refresh dialog data |
| Revoked session | 401; route client to sign-in |
| Cross-site POST | 403; account remains |

</frozen-after-approval>

## Code Map

- `src/app/(app)/profile/actions.ts` is the current adapter. Reuse its account throttle, password hash lookup and bcrypt outside the transaction, and `AccountDeleted` event. `src/lib/account-deletion.ts` owns `deleteOwnAccount`, app/user/trip locks and the `arrivo-account-lock` marker.
- `src/lib/services/account-security.ts` has `fieldRefusal`, `revokedSession`, and the shared `endApiSession` path. `src/lib/api/contract/account-security.ts` has bounded `passwordInput`. `src/data/types.ts` supplies `SessionEnded` and `TripDeletionAction`.
- `src/app/api/v1/me/mfa/disable/route.ts` models the default auth and CSRF wrapper. Read the installed Next.js route-handler guide before coding.
- `src/lib/api/errors.ts` and `client.ts` own the error envelope and typed parsing. Add an optional stale flag, emitted only for the stale deletion response.

## Tasks & Acceptance

**Execution**

- [x] Tests first. Add cases in `src/lib/services/account-security.test.ts`, `src/lib/api/contract/account-security.test.ts`, `src/lib/api/errors.test.ts`, `src/lib/api/client.test.ts`, and `src/app/api/v1/me/delete/route.test.ts`. Cover the matrix, exact trip handoff forwarding, Unicode password bounds, effects after commit and before sign-out, and no effects on refusal. Exercise real HTTP error translation and stale round-trip.
- [x] In `src/app/(app)/profile/delete-account-dialog.test.tsx`, cover API submission, password error and lockout reset, stale refresh without sign-out, and success/401 navigation. Remove obsolete action mocks from colocated `account-section.test.tsx` and `page-client.test.tsx`.
- [x] Add cross-site refusal and successful deletion scenarios in `tests/e2e/features/api-account-security.feature` and `tests/e2e/steps/api-account-security.steps.ts` using scenario-owned accounts. Reuse the cookie-expiry and follow-up 401 assertions. Update waits in `profile.steps.ts`, `app-activity.steps.ts`, and `password-reset.steps.ts` for the exact POST, armed before confirmation. Assert 422 for wrong password and 401 in the reset/recovery race, preserving lock-event synchronization.
- [x] Add contract, route and service in the mapped files. Use strict discriminated delete/transfer choices and session actor identity/version. Run existing trip revalidation and deletion effects after commit, then end the session. Wire the stale flag through the envelope and client.
- [x] Switch `src/app/(app)/profile/delete-account-dialog.tsx` to `api()`, auth and session-ended navigation helpers, and stale refresh. Preserve dialog keyboard/Escape behavior, focus handling, field labels, textual errors, and controls. Delete `profile/actions.ts` with its tests and remove the unused profile action result type if unreferenced.
- [x] In `tests/e2e/feature-map.mjs`, replace obsolete paths and register the route for profile, app activity, password reset and API account security. Document body, statuses, stale flag and session ending in `docs/api-v1.md`.

**Acceptance criteria**

- Given the profile deletion scenarios, when the password is wrong the account remains, and when valid shared-trip choices are submitted the selected handoff or deletion persists.
- Given successful API deletion, when the response arrives, then the session cookie is expired, the browser lands on sign-in, and app activity records one deletion.
- Given reset completion wins the lock race, when queued deletion resumes, then it returns 401 and the account, trip, and fresh authentication survive.
- Given an authenticated cross-site deletion request, when submitted, then it gets 403 and the account survives.

## Implementation Notes

- Story branch is `story/10-6-account-deletion-api`. PR base is `feature/api-v1`.
- Review fixes cover deadline rollback before a late commit, session revocation before bcrypt, the JSON content type, and profile feature-map coverage.

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| Blind: API transaction deadline | high | patch | API client timeout can precede a late commit while waiting for a lock. Apply the existing deadline guard to self-deletion. |
| Blind: cleanup delays session expiry | medium | defer | Both old and new adapters await best-effort cleanup after commit. A slow storage backend can delay the response, and changing effect ordering exceeds this migration. |
| Blind: stale authentication before password lookup | medium | patch | The password lookup originally read only the hash. Check the actor's session version before bcrypt. |
| Blind: stale-choice discovery | low | patch | The current profile refresh is the supported discovery path. The APIs expose neither a self-deletion preview nor every collaborator's account ID. Clarify the documented flow without expanding the API. |
| Blind: multipart on deletion route | low | patch | Shared CSRF validation permits multipart for uploads. Enforce JSON on the new route. |
| Blind: resubmission during stale refresh | low | reject | The unchanged transaction revalidates choices on every submit. A repeat with old choices yields the same conflict and cannot delete on stale choices. |
| Blind: malformed successful response | false | reject | The route only returns the typed endApiSession payload on success. There is no alternate 2xx response shape. |
| Blind: route authentication coverage | low | patch | The existing route mock exercised successful auth. Verify missing and enrollment-restricted sessions stop before service invocation. |
| Blind: standalone stale and transfer scenario | low | reject | The service and route verify the stale mapping, the dialog verifies refresh, and the profile E2E sends real handoff choices through this route. A duplicate standalone scenario adds another fixture path without covering a new implementation branch. |
| Blind: duplicate plain sign-in assertion | low | patch | Use the shared session-ended assertion if it supports an exact plain path. |
| Edge: stale authentication before password lookup | medium | patch | Same pre-bcrypt version check as the blind finding. |
| Edge: API transaction deadline | high | patch | Same lock-wait risk as the blind finding. |
| Edge: cleanup delays session expiry | medium | defer | Same awaited effect path as the blind finding. |
| Edge: deleted effect failure-injection coverage | false | reject | account-deletion-effects.test.ts injects recorder, notification and cleanup failures. The service test verifies sign-out follows the shared helper. |
| Edge: missing profile map entry | medium | patch | The route itself was missing from the profile entry, allowing route-only changes to skip browser deletion scenarios. |
| Verification: throttle reads the correct budget | low | patch | The lockout mock returned locked without checking its argument. Assert the deletion key in the service test. |
| Verification: uppercase trip choices | low | patch | Digit-only fixture IDs did not prove normalization. Assert normalized route forwarding. |

Intent alignment confirmed that the browser now uses the authenticated API, while stale response and refresh coverage span route, service and dialog tests.

## Verification

- Run targeted Vitest files named above and `scripts/feature-map.test.mjs`.
- Run affected E2E for profile, app activity, password reset and API account security.
- Build-validator result: PASS. Lint, TypeScript, and production build passed. Coverage passed 9,039 tests (98.46% lines, 98.00% functions, 94.90% branches). Affected E2E passed 1,039 scenarios.
