---
title: "Issue password resets and setup links through the API"
type: "feature"
ticket: "8"
created: "2026-12-05"
status: "built"
baseline_revision: "b3274f5f9115f6b7fec01a308281bf937c43b41f"
route: "full"
route_source: "auto"
risk: "medium"
review: "quick"
review_source: "pinned"
lenses_ran: ["quick"]
review_loop_iteration: 0
followup_review_recommended: false
context: ["{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
warnings: ["oversized"]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Issuing a password-reset link, regenerating a setup link and reading a setup-link target run through server actions (`issuePasswordResetAction`, `regenerateSetupLinkAction`, `checkSetupLinkTargetAction`), so a native client cannot do them.

**Approach:** Move all three into `src/lib/services/admin-users.ts` behind `GET`/`POST /api/v1/admin/users/:id/setup-link` and `POST /api/v1/admin/users/:id/password-reset`, reusing the `admin: true` guard, `adminFailure` and `requireLinkOrigin`. Switch both dialogs to `api()`, move E2E waits, document and register, delete `users/actions.ts` and its tests, and drop its nine feature-map paths.

## Boundaries & Constraints

**Always:** Branch `story/11-8-password-reset-setup-link-api` (created from latest `feature/api-v1`); PR base `feature/api-v1`; switch back after opening. Tests first. Both POSTs refuse `Idempotency-Key` (no `idempotent` option; response carries a secret link): a keyed request is 400. Origin is resolved with `requireLinkOrigin()` before any write (503 `origin_unavailable`). Reset: `issuePasswordReset(db, actor.userId, id, actor.sessionVersion)`, then `PasswordResetLinkGenerated` activity (identities only), no revalidate on success. Regenerate: `regenerateSetupLink(db, actor.userId, id)`, then `revalidatePath("/admin/users")`, then `SetupLinkRegenerated` activity. Store failures map through `adminFailure`: `forbidden`→403, `changed-state`→409 `conflict` `stale:true`, `app-unavailable`/`retry`→503. GET setup-link answers `{userId, state: "unfinished"|"completed"|"missing", setupExpiresAt?}`; `missing` is a 200 state, never 404. `:id` is `z.uuid()`; non-admin 403 `forbidden` without `requiredRole`.

**Never:** Change `password-reset-issuance.ts`, `setup-link-regeneration.ts` or `link-origin.ts`. Return the token alone or log/record any link. Leave any `actions.ts` under `src/app/(app)/admin`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Reset | admin, completed member | 200 `{userId, username, resetUrl, expiresAt}`, one activity event | — |
| Reset self / pending / unknown target | store `changed-state` | 409 `conflict`, `stale:true` | dialog "changed" phase + `router.refresh()` |
| Regenerate | admin, pending target | 200 `{userId, username, setupUrl, expiresAt}`, Users revalidated, one event | — |
| Regenerate completed or missing | store `changed-state` | 409 `conflict`, `stale:true` | dialog "changed" phase + refresh |
| Target state | admin, pending / completed / absent uuid | 200 `unfinished` (+`setupExpiresAt`) / `completed` / `missing` | — |
| Origin unavailable | no `NEXTAUTH_URL` | 503 `origin_unavailable`, nothing written | dialog shows server message |
| Admin lost / not ready | store `forbidden`/`app-unavailable`/`retry` | 403 `forbidden` / 503 `app_unavailable` / `retry_later` | 403 refreshes Users; 503 generic message |
| Keyed request | `Idempotency-Key` on either POST | 400 `bad_request` | — |
| Non-admin / signed out | member; no session | 403 no `requiredRole`; 401 | — |
| Lost response | network failure / 5xx on issue | — | dialog `uncertain`; "Check account" reads GET state |

</intent-contract>

## Code Map

- `src/app/(app)/admin/users/actions.ts` + `actions.test.ts` -- delete both (only the three actions live there). Nothing else under `src/app/(app)/admin` is an `actions.ts`.
- `src/lib/services/admin-users.ts` + `.test.ts` -- add `issueAdminPasswordReset(actor, id)`, `regenerateAdminSetupLink(actor, id)`, `checkAdminSetupLinkTarget(id)` (uses `listAppUsers`, logic as the old action). Reuse `adminFailure(reason)` by mapping store reasons: `forbidden`→`AdminDeletionFailure.Forbidden`, `changed-state`→`Changed`, `app-unavailable`→`AppUnavailable`, `retry`→`Retry`. Reuse `requireLinkOrigin`, `recordActivity`, `ActivityEventType`. Setup url: `${origin}/account-setup/open?token=…`; reset url `${origin}/account-reset/open?token=…` (both `encodeURIComponent`).
- `src/lib/api/contract/admin.ts` + `admin.test.ts` -- `getSetupLinkTarget` (GET `/api/v1/admin/users/:id/setup-link`, result `SetupLinkTargetState`), `issuePasswordReset` (POST `…/password-reset`), `regenerateSetupLink` (POST `…/setup-link`); params `{id: z.uuid()}`, body `z.strictObject({})`. Doc comments say POSTs refuse `Idempotency-Key`. Pattern: `addAdminUser`.
- `src/app/api/v1/admin/users/[id]/password-reset/route.ts`, `setup-link/route.ts` (GET + POST) + `route.test.ts` each -- `apiRoute(..., {admin: true})`; no `idempotent`. Patterns: `users/route.ts`, `[id]/deletion/route.ts`, `[id]/role/route.test.ts`.
- `src/components/arrivo/reset-password-dialog.tsx` + `.test.tsx` -- `api(issuePasswordReset)` / `api(getSetupLinkTarget)`. Map `ApiClientError`: `authRedirectPath` first (`router.push`); 409 or 403 `forbidden` → error "Could not generate a link. Refresh Users and try again." + phase `changed` + `router.refresh()`; 503 `origin_unavailable` → `error.message`; 503 `app_unavailable`/`retry_later` → generic message, stay `ready`; anything else → phase `uncertain`. Result uses `resetUrl`. Drop `unstable_rethrow`. Pattern: `add-user-dialog.tsx`.
- `src/components/arrivo/regenerate-setup-link-dialog.tsx` + `.test.tsx` -- same mapping; 409 → "Account changed. Users has been refreshed; no further link can be generated here." + `changed` + toast + refresh; 403 → "Admin access changed. Users has been refreshed." + `changed`; 503 `origin_unavailable` → message; other 503 → "Couldn't generate a link. Try again."; any other failure → `checkAccount()`. `checkAccount` uses `api(getSetupLinkTarget)`; auth redirect pushes sign-in. Mocks switch to `@/lib/api/client`.
- `src/components/arrivo/app-users-list.test.tsx:10` -- already mocks `@/lib/api/client`; confirm it needs no action mock, adjust only if a dialog call path changed.
- `src/data/types.ts:331-347` -- remove `RegenerateSetupLinkResult`/`PasswordResetLinkResult` if nothing imports them after the switch (`grep` first, including tests); keep outcome types and `SetupLinkTargetState`.
- `tests/e2e/steps/password-reset.steps.ts:123`, `setup-link-regeneration.steps.ts:82,184-220` -- replace `waitForServerActionResponse` with `waitForApiResponse` (`POST /api/v1/admin/users/${id}/password-reset`, `…/setup-link`; check-again waits `GET …/setup-link`). The lost-response route (`**/admin/users`) becomes `**/api/v1/admin/users/*/setup-link`: first POST fetched then aborted, first GET aborted, rest continue; assert one POST and one GET at that point.
- `tests/e2e/features/api-admin.feature` + `steps/api-admin.steps.ts` -- scenarios: admin issues reset for a member (200, `resetUrl`, no token in activity) and for self (409 stale); setup-link GET unfinished/completed/missing; regenerate pending (200) vs completed (409 stale); keyed request on both POSTs is 400; non-admin 403 on all three.
- `tests/e2e/feature-map.mjs` -- remove the nine literal `"src/app/(app)/admin/users/actions.ts"` lines (224, 325, 342, 357, 392, 404, 547, 648, 663; entries mfa-policy, setup-link-regeneration, unfinished-account-deletion, add-user-dialog, password-reset, account-creation, app-activity, integrated-recovery-and-deletion, admin-account-deletion). Ensure `password-reset` and `setup-link-regeneration` entries still include `src/lib/services/admin-users.ts`, `src/app/api/v1/admin/users/**`, the two dialogs. `scripts/feature-map.test.mjs` must pass.
- `docs/api-v1.md` -- under `## Admin` after `POST /users/:id/delete`: `GET`/`POST …/users/:id/setup-link` and `POST …/users/:id/password-reset`; note keyed requests are 400 and `missing` is a 200 state. `api-reference.test.ts` checks routes are registered.

## Tasks & Acceptance

**Execution:**

- [ ] `admin-users.test.ts`, `contract/admin.test.ts`, three route tests, both dialog tests -- failing tests for the matrix and dialog API paths -- tests first
- [ ] `admin-users.ts`, contract, routes -- services and endpoints
- [ ] both dialogs -- switch to `api()`; delete `actions.ts` and `actions.test.ts`; prune unused types
- [ ] E2E steps, `api-admin.feature` + steps, `feature-map.mjs` -- waits, API scenarios, nine paths removed
- [ ] `docs/api-v1.md` -- endpoints

**Acceptance Criteria:**

- Given `password-reset.feature` (admin issuance) and `setup-link-regeneration.feature` on the production build, when the dialogs run, then all scenarios pass waiting on API responses.
- Given a stale or completed regeneration target, when regenerated through the API, then 409 `conflict` with `stale: true` and nothing is issued.
- Given a target uuid with no row, when the setup-link state is read, then 200 with `state: "missing"`.
- Given no configured origin, when either POST is called, then 503 `origin_unavailable` and no authorization is written.
- Given an `Idempotency-Key` header, when either POST is called, then 400.
- Given a member, when any of the three endpoints is called, then 403 `forbidden` without `requiredRole`.
- Given `scripts/feature-map.test.mjs`, then it passes and no `actions.ts` remains under `src/app/(app)/admin`.

## Implementation Notes

## Plan Change Log

## Review Triage Log

### 2026-12-05 — Review pass

- verdicts: 5 findings — high 0, medium 1, low 2, false 1, maybe-false 0 (1 rejected low)
- findings:
  - `[medium]` `patch` docs/api-v1.md new Auth lines held lone 0xb7 bytes, invalid UTF-8 — re-encoded as `·`, file decodes as UTF-8
  - `[medium]` `patch` api-admin steps read Activity once right after the response while `recordActivity` writes in `after()` — reset-event step now polls; absence step narrowed to the reset event type
  - `[low]` `patch` reset-password-dialog test name said "unfinished" but mocks `missing` — renamed
  - `[low]` `reject` setup-link-regeneration steps use a local status-agnostic wait instead of `waitForApiResponse` — intentional, the helper throws on the 409 stale scenarios
  - `[false]` `reject` `recordActivity` throwing loses the committed link — it wraps scheduling in try/catch and never throws (`src/lib/activity.ts`)

## Design Notes

Branch `story/11-8-password-reset-setup-link-api` (base `feature/api-v1`). Commits: service+contract+routes, UI switch and action deletion, E2E and feature-map, docs. Keep `unstable_rethrow` out: `api()` throws `ApiClientError`, not Next control-flow errors.

## Verification

**Commands:**

- `npx vitest run src/lib/services/admin-users.test.ts src/lib/api src/components/arrivo/reset-password-dialog.test.tsx src/components/arrivo/regenerate-setup-link-dialog.test.tsx src/components/arrivo/app-users-list.test.tsx "src/app/api/v1/admin" scripts/feature-map.test.mjs` -- expected: pass
- `npm run test:e2e:affected` -- expected: password-reset, setup-link-regeneration, api-admin and other mapped features pass
- `build-validator` -- expected: lint, TypeScript, build, coverage, affected E2E pass

**Build-validator result:** PASS before review patches (lint, TypeScript, build, coverage 577 files / 9281 tests, affected E2E 1047 passed). Review patches touched docs, one e2e step file and a test name; lint and tsc re-run clean.
