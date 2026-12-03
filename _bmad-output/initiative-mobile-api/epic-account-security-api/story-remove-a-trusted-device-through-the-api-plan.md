---
title: "Remove a trusted device through the API"
type: "feature"
ticket: "2"
created: "2026-12-02"
status: "built"
baseline_revision: "f600e45bc34b4a4ee4d492b09cf43890f3c53aab"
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

**Problem:** Removing a trusted browser is a server action (`removeTrustedDevice`), so the mobile client cannot use it. It also ends the session through a redirecting `signOut`, which a route handler cannot do.

**Approach:** `DELETE /api/v1/me/devices/:id` removes the caller's own device under the version lock. Removing the current browser deletes `arrivo_device` and ends the session through `endApiSession`; any other id answers 204. The web list calls it through the API client; the action and its tests are deleted.

## Boundaries & Constraints

**Branch:** build on `story/10-2-remove-trusted-device-api` (from the updated `feature/api-v1`); PR base `feature/api-v1`, verified before opening; switch back to `feature/api-v1` after.

**Always:** Scope the delete to `actor.userId` (`forgetTrustedDevice`). A missing, already-removed or foreign id is 204 and touches nothing, so the answer never shows who owns an id. A session revoked after authentication returns 401 `unauthenticated` and removes nothing. Only `endApiSession` ends a session. No `Idempotency-Key`. Document and register the endpoint in `docs/api-v1.md` in the same change.

**Never:** Other group C flows (MFA, recovery codes, password, deletion), group A/B actions, `user_sessions`, native UI. Do not weaken `requireApiUser` checks or change `forgetTrustedDevice` semantics.

## I/O & Edge-Case Matrix

| Scenario        | Input / State                                   | Expected Output / Behavior                                                                                  | Error Handling                        |
| --------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Other browser   | Own device id, not the one making the request   | 204, device row deleted, caller's session stays                                                             | No error expected                     |
| Current browser | Own device id matching the `arrivo_device` token | 200 `{ signedOut: true, redirectTo: "/sign-in" }`, `arrivo_device` and session cookies expired, row deleted | No error expected                     |
| Foreign id      | Another user's or unknown device id             | 204, nothing deleted                                                                                        | No error expected                     |
| Version race    | Session version bumped between auth and lock    | 401 `unauthenticated`, nothing deleted                                                                      | `lockCurrentSecurityVersion` false → 401 |
| Anonymous       | No session                                      | 401 `unauthenticated`                                                                                       | Existing `apiRoute` path              |

</frozen-after-approval>

## Code Map

- `src/app/(app)/profile/security-actions.ts:204` -- `removeTrustedDevice` to move and delete; drop imports it alone used (`cookies`, `redirect`, `signOut`, `forgetTrustedDevice`, `DEVICE_COOKIE`).
- `src/lib/trusted-devices.ts:157` -- `forgetTrustedDevice(userId, deviceId, currentToken, executor)` returns `{ wasCurrent }`; reuse unchanged.
- `src/lib/services/account-security.ts` -- add `removeTrustedDevice(actor, deviceId)` beside `signOutEverywhere`: lock, forget, then on `wasCurrent` `(await cookies()).delete(DEVICE_COOKIE)` + `endApiSession("/sign-in")`; otherwise `null`.
- `src/lib/api/contract/account-security.ts` -- add endpoint, path `/api/v1/me/devices/:id`, params `{ id }` like `listItemParams` in `contract/profile.ts`, strict `{}` body.
- `src/lib/api/endpoint.ts`, `src/lib/api/route.ts:119`, `src/lib/api/client.ts:107` -- status is fixed per endpoint (200 or 204), but this one answers either. Add an opt-in flag (e.g. `noContentWhenNull`): route sends 204 when the handler returns `null`; client returns `null` on 204 instead of throwing. Existing endpoints unchanged.
- `src/app/api/v1/me/companions/[id]/route.ts` -- pattern for a `[id]` DELETE route; new `src/app/api/v1/me/devices/[id]/route.ts`.
- `src/app/(app)/profile/trusted-devices-list.tsx` -- `startTransition(() => removeTrustedDevice(id))` becomes `useApiMutation` (as `security-section.tsx:38`); `signedOut` already navigates (`use-api-mutation.ts:103`), otherwise the hook refreshes.
- `tests/e2e/steps/mfa.steps.ts:114`, `profile.steps.ts:495` -- remove-browser steps; profile waits via `waitForServerActionResponse` and must wait on the DELETE response. `password-reset.steps.ts:~410` -- device-removal race waits on a 303 server action; switch to the API wait it uses for global sign-out.
- `tests/e2e/features/api-account-security.feature`, `steps/api-account-security.steps.ts` -- extend with device scenarios.
- `tests/e2e/feature-map.mjs` -- entries `api-account-security`, `mfa-policy`, `password-reset`, `profile`, `mfa` list the sessions route and account-security files; add the devices route.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/services/account-security.test.ts` -- I/O matrix: other browser (`null`, no cookie delete, no `endApiSession`), current (cookie deleted, `endApiSession("/sign-in")`), foreign id, false lock → 401 with no delete -- tests first; use the global `next/headers` mock from `vitest.setup.mts`, do not re-mock; also add `src/lib/api/endpoint.test.ts` if the flag touches `defineEndpoint`
- [ ] `src/lib/api/route.test.ts`, `src/lib/api/client.test.ts`, `src/lib/api/contract/account-security.test.ts`, `src/app/api/v1/me/devices/[id]/route.test.ts`, `src/app/(app)/profile/trusted-devices-list.test.tsx`, `security-actions.test.ts`, `security-section.test.tsx`, `page-client.test.tsx` -- flag behavior (204 on null, 200 otherwise, client null on 204), contract, route wiring without idempotency, list via API (other device refreshes, current navigates), action tests and mocks removed
- [ ] `src/lib/api/endpoint.ts`, `route.ts`, `client.ts` -- opt-in 204-when-null -- one endpoint answers 200 or 204
- [ ] `src/lib/services/account-security.ts` -- `removeTrustedDevice` -- service layer
- [ ] `src/lib/api/contract/account-security.ts`, `src/app/api/v1/me/devices/[id]/route.ts` -- `DELETE /api/v1/me/devices/:id` -- endpoint
- [ ] `src/app/(app)/profile/trusted-devices-list.tsx`, `security-actions.ts` -- switch to the API, delete the action -- web consumes it
- [ ] `docs/api-v1.md` -- section `### DELETE /api/v1/me/devices/:id` under Account security (200 vs 204, 401, foreign id)
- [ ] `tests/e2e/features/api-account-security.feature`, `steps/api-account-security.steps.ts` -- foreign id 204 and untouched row; current-device removal clears both cookies and the next call is 401; anonymous 401
- [ ] `tests/e2e/steps/profile.steps.ts`, `mfa.steps.ts`, `password-reset.steps.ts` -- wait on the DELETE response instead of the server action
- [ ] `tests/e2e/feature-map.mjs` -- register the route under `api-account-security`, `mfa-policy`, `password-reset`, `profile`, `mfa`

**Acceptance Criteria:**

- Given mfa.feature "remove this browser", profile.feature "Removing a browser signs it out" and the password-reset device-removal race, when run on the production build, then all pass.
- Given another user's device id, when `DELETE /api/v1/me/devices/:id` runs, then the answer is 204 and that user's device remains.
- Given the current browser's device id, when the request runs, then both cookies are expired and a follow-up API call is 401.
- Given an unauthenticated request, when it runs, then it is 401 `unauthenticated`.

## Implementation Notes

## Plan Change Log

## Review Triage Log

Self-review by the implementing agent (no review subagents were authorized for this run). Read the full diff; no finding survived.

| Finding | Verdict | Evidence |
| --- | --- | --- |
| `cookies()` is read before the transaction and the cookie deleted after commit | false | Same ordering as the removed action; the commit-failure unit test proves no cookie delete or session end on failure. |
| 204-or-200 flag could alter existing endpoints | false | Flag is opt-in (`noContentWhenNull`); route and client tests cover flagged and unflagged `null`. |
| Non-UUID id would reach Postgres | false | Contract params validate `z.uuid()` first, so it is a 422 before the service runs. |

## Design Notes

A 200-or-204 endpoint is the only reason `route.ts` and `client.ts` change; both are shared, so affected E2E is likely the full suite. Keep the flag explicit so every existing endpoint keeps its fixed status. The path param is named `id` to reuse `listItemParams`.

## Verification

**Commands:**

- `npx vitest run src/lib/services/account-security.test.ts src/lib/api "src/app/(app)/profile" src/app/api/v1/me` -- expected: pass
- `npm run test:e2e:affected` -- expected: pass

**Build-validator result:** PASS. Lint pass; TypeScript pass; production build pass; coverage pass (8993 tests, lines 98.47%, functions 97.92%, branches 94.85%); affected E2E pass (950 scenarios). Branch `story/10-2-remove-trusted-device-api`, PR base `feature/api-v1` (not yet opened).
