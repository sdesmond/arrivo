---
title: "List browsers and apps together in Profile, Security"
type: "feature"
ticket: "10"
created: "2026-12-10"
status: "built"
baseline_revision: "cc03999266bce1ef246b0a868646e03a81d7c5c6"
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
deferred: []
---

<intent-contract>

## Intent

**Problem:** Profile, Security lists only trusted-device browsers; app bearer sessions (13.7) are invisible and can't be signed out individually, and sign-out of one browser goes through `DELETE /me/devices/:id`.

**Approach:** Add `GET /api/v1/me/sessions` and `DELETE /api/v1/me/sessions/:id` over `user_sessions`; Security shows one list (label, client, last used, current marker) each with Sign out; retire `DELETE /me/devices/:id`, `TrustedDeviceSummary` listing and `trusted-devices-list.tsx`.

## Boundaries & Constraints

**Always:** Branch `story/13-10-unified-session-list`, PR base `feature/api-v1`. Service calls `guarded`/`lockCurrentSecurityVersion` like `removeTrustedDevice`. Current session detected by hashing the request's bearer or `arrivo_session` token (or exposing session id from `resolveSession`). Deleting the current session returns `endApiSession("/sign-in")` (clears cookie; bearer sets none); deleting another deletes only that row, 204. Another user's or unknown id: 404, never touches rows. `trusted_devices` keeps throttle budget and "don't ask for a code"; the `arrivo_device` cookie is NOT cleared on session sign-out; password/MFA changes still forget remembered devices. Update `docs/api-v1.md` (`### METHOD path` headings with `**`Idempotency-Key`** no`), the ADR list, contract and route tests, `group-c-invariants.test.ts`, `feature-map.mjs` (dead paths removed, new route/component mapped).

**Never:** No Auth.js removal (13.11), no change to `DELETE /me/sessions` (sign out everywhere) behavior, no CHANGELOG edit, no hardcoded colors, controls ≥ h-11.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| List | web + app sessions for user | 200 array of `{id,label,client,lastUsedAt,isCurrent}`, newest used first, exactly one current | 401 unauthenticated |
| Sign out other | id of own other session | 204; that session's next request 401 | No error expected |
| Sign out current web | id of own current | 200 `{signedOut,redirectTo}`, session cookie cleared | No error expected |
| Sign out current bearer | current via bearer | 200 signedOut, no Set-Cookie | No error expected |
| Foreign/unknown id | other user's or random uuid | 404, rows untouched | `not_found` |

</intent-contract>

## Code Map

- `src/db/schema.ts` `userSessions` (id,userId,deviceId,client,label,tokenHash,lastUsedAt,expiresAt) -- source of list.
- `src/lib/db-session.ts` -- `hashSessionToken`, `resolveSession`, `endDatabaseSession`; add current-session id lookup + list/delete-by-id helpers (or in a new `src/lib/user-sessions.ts` + test).
- `src/lib/services/account-sessions.ts` -- `removeTrustedDevice` (replace with `removeSession`), `signOutEverywhere`; barrel `src/lib/services/account-security.ts`.
- `src/lib/trusted-devices.ts` -- `listTrustedDevices`, `forgetTrustedDevice` retire/shrink; `src/lib/session-version.ts` joins trustedDevices (check).
- `src/lib/api/contract/account-security.ts` -- replace `removeTrustedDevice` with `listSessions` (GET /api/v1/me/sessions) and `removeSession` (DELETE /api/v1/me/sessions/:id). Types: `src/data/types.ts` ~1475 `TrustedDeviceSummary` -> session summary.
- Routes: `src/app/api/v1/me/sessions/route.ts` (add GET beside DELETE), new `me/sessions/[id]/route.ts`; delete `me/devices/[id]/`. Pattern: `me/route.ts`, `me/sessions/route.test.ts`.
- UI: `src/app/(app)/profile/page.tsx`, `page-client.tsx`, `security-section.tsx` (+tests incl. 14 `trustedDevices={[]}` in page-client.test); replace `trusted-devices-list.tsx` with a sessions list (`useApiMutation(removeSession)`); aria-label "Your sessions"; "This browser" marker for current.
- E2E: `tests/e2e/features/{api-account-security,password-reset,mfa,profile}.feature` + steps (`/me/devices/` DELETE -> `/me/sessions/:id`; `raceEndpoint` password-reset.steps.ts:462; mfa.steps.ts:160; profile.steps.ts:495), `tests/e2e/feature-map.mjs` (lines ~100,341,547,957-958,1333,1346-1353,1382,1412-1416), `docs/api-v1.md` 506-517, `docs/decisions/adr-account-security-endpoints-refuse-idempotency-key.md`, `docs/plans/mobile-api.md`.

## Tasks & Acceptance

**Execution:**

- [ ] Tests first: colocated tests for session lib/service/contract/routes/list component/security-section/page-client; E2E scenarios.
- [ ] `src/lib/**` + contract + routes + service -- implement list/remove-by-id; retire devices route.
- [ ] UI -- unified list in Security; delete `trusted-devices-list.tsx` and its test.
- [ ] E2E features/steps -- profile: signing out another browser (next request 401) and an app session created via the API appears in the list; move api-account-security, mfa, password-reset to session endpoints.
- [ ] `feature-map.mjs`, `docs/api-v1.md`, ADR, plans doc -- update.

**Acceptance Criteria:**

- Given web and app sessions, when GET /api/v1/me/sessions, then each appears with label, client, lastUsedAt and exactly one isCurrent.
- Given another session id, when DELETE, then 204 and that session gets 401.
- Given current session id, when DELETE, then caller is signed out and redirected to sign-in.
- Given the repo, then no reference to `/me/devices` or `trusted-devices-list` remains and `feature-map.test.mjs` passes.

## Implementation Notes

`arrivo_device` cookie is left in place on session sign-out, so `mfa.feature` last step now expects the trips page. `password-reset` race scenario renamed "session removal". A `password-reset` flake seen only while two E2E runs overlapped did not reproduce alone (12/12) or in the final full run.

## Auto Run Result

Added `GET /api/v1/me/sessions` and `DELETE /api/v1/me/sessions/:id`, a unified "Browsers and apps" list, and retired the devices endpoint and `trusted-devices-list.tsx`. Review: 4 patches (stale text), 3 rejected. Verification: see Build-validator result. Follow-up review not recommended. Upgrade note: users' "Remove browser" is now "Sign out"; signing out a browser keeps its "don't ask for a code" trust.

## Plan Change Log

## Review Triage Log

### 2026-12-10 — Review pass

- verdicts: 7 findings — high 0, medium 0, low 5, false 1, maybe-false 1
- findings:
  - `[low]` `patch` stale `docs/self-hosting.md` browsers bullet — reworded to sign-out of sessions
  - `[low]` `patch` stale `docs/plans/mobile-api.md:363` row — reworded
  - `[low]` `patch` stale comments in `src/db/schema.ts`, `src/lib/authorize-credentials.ts` (x2) — reworded
  - `[low]` `reject` orphaned `trusted_devices` rows — plan keeps device rows for throttle/MFA remember; stale cleanup already exists
  - `[false]` `reject` legacy Auth.js cookie has zero `isCurrent` — Auth.js fallback sessions have no `user_sessions` row, so nothing to mark
  - `[low]` `reject` plan bookkeeping — Build-validator result recorded below
  - `[maybe-false]` `reject` bearer-current has no E2E — unit tests cover current-hash for bearer; E2E bearer+cookie conflict returns 400, so cookie-less client path exists in unit coverage

## Verification

**Commands:**

- `npx vitest run` on touched files -- expected: pass
- `npm run lint`, `npx tsc --noEmit` -- expected: clean
- `npx vitest run scripts/feature-map.test.mjs src/lib/api/api-reference.test.ts` -- expected: pass
- `npm run test:e2e:affected` -- expected: profile, api-account-security, mfa, password-reset pass

**Build-validator result:** lint PASS; tsc PASS; build PASS; coverage PASS (608 files, 9768 tests; lines 97.77%, branches 95.08%, functions 98.06%); affected E2E PASS (full suite selected, 1460/1460).
