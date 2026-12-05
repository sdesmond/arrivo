---
title: "Add a user through the API"
type: "feature"
ticket: "6"
created: "2026-12-05"
status: "built"
baseline_revision: "dd1e749719d5aa96da0c910d4b7a4c2524a50a25"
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

**Problem:** Adding a user runs through server actions (`checkAddedUserAction`, `addUserAction`), so a native client cannot check a username or create an account and get its setup link. The trusted-link-origin check and its message are copied across actions that stories 7-8 will also move.

**Approach:** Move both actions into `src/lib/services/admin-users.ts` behind `GET /api/v1/admin/users/availability?username=` and `POST /api/v1/admin/users`, reusing the `admin: true` guard and the admin failure mapping. Extract the origin check into one helper (503 `origin_unavailable`) for story 8, switch the dialog and E2E waits to the API, and delete both actions.

## Boundaries & Constraints

**Always:** Branch `story/11-6-add-user-api` from latest `feature/api-v1`; PR base `feature/api-v1`; switch back after opening. Tests first. Refuse origin before any write (`requireLinkOrigin()` first). POST returns `{userId, username, setupUrl, expiresAt}` and never accepts `Idempotency-Key` (default 400 `bad_request`; the response carries a secret link). Post-commit: `revalidatePath("/admin/users")`, then `AccountCreated` and `SetupLinkGenerated` activity with identities only, never the token or link. Username availability compares the normalized name. Non-admin 403 `forbidden`, no `requiredRole`.

**Never:** Change `src/lib/account-creation.ts`. Move the password-reset or setup-link-regeneration actions (stories 7-8; they may import the shared message only). Log or store the link.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Availability | admin, `username=" Alex.Q "` | 200 `{available:false}` if `alex.q` exists, else `true` | missing `username` 422 |
| Add | admin, free username | 200 setup link and expiry; pending account; two events | — |
| Duplicate | existing username, any case | 409 `conflict`, nothing written | dialog "already taken" |
| Invalid | `"!"` | 422 `validation_failed`, `fields.username` | dialog "Enter a valid username." |
| Origin missing | no `NEXTAUTH_URL`/`AUTH_URL` | 503 `origin_unavailable`, nothing written | dialog shows message |
| Admin lost / app not ready | store `forbidden` / `app-unavailable` / `retry` | 403 `forbidden` / 503 `app_unavailable` / `retry_later` | dialog refreshes Users |
| Response lost | network failure or 5xx on POST | — | dialog checks availability, reports found/absent/uncertain as today |
| Keyed / non-admin / signed out | `Idempotency-Key`; member; no session | 400 `bad_request`; 403; 401 | — |

</intent-contract>

## Code Map

- `src/app/(app)/admin/users/actions.ts:84-110` -- delete both actions and the local `ORIGIN_UNAVAILABLE_MESSAGE`; the password-reset/setup-link actions (:29-82) import the shared message instead. Drop now-unused imports (`addUser`, `normalizeUsername`, `AddUserFailure`, `AddUserResult`). `actions.test.ts:208-290, 385-406` and their mocks deleted.
- `src/lib/account-creation.ts` -- `addUser(db, actorId, {username})` → `AddUserOutcome` (token, expiresAt, actor identity); reuse unchanged. Types `AddUserFailure`, `AddUserResult` in `src/data/types.ts:309-358`; `AddUserResult` becomes unused in the app once the dialog switches: remove it if nothing else imports it.
- `src/lib/link-origin.ts` (new) + `.test.ts` -- `ORIGIN_UNAVAILABLE_MESSAGE`, `requireLinkOrigin(): string` (wraps `trustedLinkOrigin()` from `src/lib/request-origin.ts`, throws `OriginUnavailableError`).
- `src/lib/api/errors.ts` + `errors.test.ts` -- add `OriginUnavailableError`, mapped in `errorResponse` to 503 `origin_unavailable` with the message (pattern: `AdminUnavailableError`, :52).
- `src/lib/services/admin-users.ts` + `.test.ts` -- add `checkUsernameAvailable(username)` and `addAdminUser(actor, username)`. Failure map: `InvalidUsername` → `ValidationFailedError(message, {username:[message]})`; `UsernameTaken` → `ConflictError`; `Forbidden` → `AdminForbiddenError`; `AppUnavailable`/`Retry` → `AdminUnavailableError`. Follows `deleteAdminAccount` (:66).
- `src/lib/api/contract/admin.ts` + `admin.test.ts` -- `checkUsernameAvailability` (GET `/api/v1/admin/users/availability`, body `{username: z.string().min(1)}`, result `{available: boolean}`) and `addAdminUser` (POST `/api/v1/admin/users`, body `z.strictObject({username: z.string()})`).
- `src/app/api/v1/admin/users/route.ts`, `availability/route.ts` (+ `route.test.ts` each) -- `apiRoute(..., {admin: true})`, POST with `requireJsonBody: true`. Pattern: `users/[id]/delete/route.ts`.
- `src/components/arrivo/add-user-dialog.tsx` + `.test.tsx` -- replace actions with `api()`; map `ApiClientError` (`authRedirectPath` first; 409 taken; 422 invalid; 503 `origin_unavailable` message; 403/`app_unavailable`/`retry_later` generic plus `router.refresh()`; anything else, incl. status 0 and 5xx, runs `checkAccount`). Drop `unstable_rethrow`; keep phases and copy. Pattern: `delete-account-dialog.tsx:157-200`.
- `tests/e2e/steps/add-user-dialog.steps.ts` (:28, 78, 105 waits; :99-123 `**/admin/users` route), `integrated-onboarding.steps.ts:157` -- wait on `/api/v1/admin/users` via `waitForApiResponse` (throws on non-2xx, so the duplicate waits use `page.waitForResponse`); lost-response step aborts the first POST and gates the availability GET.
- `tests/e2e/features/api-admin.feature` + `steps/api-admin.steps.ts` -- scenarios: admin adds a user (setupUrl, pending row) then availability false in other case; duplicate 409; keyed POST 400; non-admin 403 on both.
- `tests/e2e/feature-map.mjs` -- map `link-origin.ts`, `admin-users.ts`, contract and `api/v1/admin/users/**` to `add-user-dialog`, `integrated-onboarding`, `api-admin`, `account-creation` (:293-385, 467, 514-522, 616-638); `scripts/feature-map.test.mjs` verifies.
- `docs/api-v1.md` -- two headings under `## Admin`; `origin_unavailable` row in the 503 table (:62). `docs/decisions/adr-account-security-endpoints-refuse-idempotency-key.md` -- add a paragraph extending the refusal to admin endpoints whose response carries a secret link.

## Tasks & Acceptance

**Execution:**

- [ ] `link-origin.test.ts`, `errors.test.ts`, `admin-users.test.ts`, `contract/admin.test.ts`, both `route.test.ts`, `add-user-dialog.test.tsx` -- failing tests: matrix above, mapper codes, dialog API paths -- tests first
- [ ] `link-origin.ts`, `errors.ts`, `admin-users.ts`, contract, two routes -- helper, error, service, endpoints
- [ ] `add-user-dialog.tsx`, `actions.ts`, `actions.test.ts` -- switch to `api()`; delete both actions and their tests
- [ ] E2E steps, `api-admin.feature` + steps, `feature-map.mjs` -- waits, API scenarios, registration
- [ ] `docs/api-v1.md`, ADR -- endpoints, error code, idempotency note

**Acceptance Criteria:**

- Given `add-user-dialog.feature` and `integrated-onboarding.feature` on the production build, when the dialog checks and creates, then all scenarios pass waiting on API responses, and `account-creation.feature` still passes.
- Given an existing username in other casing, when `POST /api/v1/admin/users`, then 409 `conflict` and no second account.
- Given `GET .../availability?username= Alex.Q `, then availability reflects the normalized name.
- Given no trusted origin, when added, then 503 `origin_unavailable` and no account row.
- Given a member, when either endpoint is called, then 403 `forbidden` without `requiredRole`.
- Given an `Idempotency-Key` on POST, then 400 `bad_request`.

## Implementation Notes

Full route: subagent implemented per plan on `story/11-6-add-user-api` (PR base `feature/api-v1`). The branch was created from latest `feature/api-v1` (`dd1e7497`). `AddUserResult` removed as unused.

## Plan Change Log

## Review Triage Log

### 2026-12-05 — Review pass

- verdicts: 6 findings — high 0, medium 1, low 1, false 2, maybe-false 0 (2 more low, rejected)
- findings:
  - `[medium]` `patch` Lone Latin-1 byte 0xB7 in the two new `docs/api-v1.md` Auth lines — re-saved as UTF-8; file decodes, `api-reference.test.ts` passes
  - `[false]` `reject` Setup URL shape differs from `setupUrlFor` — both are `${origin}/account-setup/open?token=${encodeURIComponent(token)}`
  - `[low]` `reject` Password-reset and regenerate actions still call `trustedLinkOrigin()` — plan limits them to importing the message; stories 7-8 move them
  - `[low]` `reject` Lost-response step aborts every POST — the scenario issues one POST and the found state hides retry; unreachable
  - `[low]` `reject` No E2E for `origin_unavailable` — E2E env sets the origin; route and service tests cover it, per the plan's scenario list
  - `[low]` `patch` ADR said the link can be regenerated with no API endpoint — reworded to the Users tab, no API endpoint yet

## Design Notes

Availability returns `{available}` (inverse of the action's boolean); the dialog maps `exists = !available`. Error code `origin_unavailable` comes from the ticket. Commits: helper+service+contract+routes, dialog switch and action deletion, E2E, docs.

## Verification

**Commands:**

- `npx vitest run src/lib/link-origin.test.ts src/lib/services/admin-users.test.ts src/lib/api src/components/arrivo/add-user-dialog.test.tsx "src/app/api/v1/admin" "src/app/(app)/admin/users"` -- expected: pass
- `npm run test:e2e:affected` -- expected: add-user-dialog, integrated-onboarding, account-creation, api-admin pass
- `build-validator` -- expected: lint, TypeScript, build, coverage, affected E2E pass

**Build-validator result:** PASS. Lint, TypeScript and production build passed. Coverage passed on rerun (9231 tests; lines 98.49%, branches 94.96%; one unrelated `trip-notes-sortable` failure passed alone and on rerun). Affected E2E expanded to the full suite (`errors.ts` is shared): 1037 scenarios passed. Review patches were docs-only; `api-reference.test.ts` passes.

## Auto Run Result

- Summary: `GET /api/v1/admin/users/availability` and `POST /api/v1/admin/users` replace `checkAddedUserAction` and `addUserAction`; shared `requireLinkOrigin()` and 503 `origin_unavailable`; dialog uses `api()`; actions, tests and `AddUserResult` deleted; docs and ADR updated.
- Review: 1 medium and 1 low patched, 4 rejected (see Review Triage Log). Follow-up review recommended: false.
- Verification: see Build-validator result.
- Residual risks: the deleted action test for a recorder that cannot schedule its write has no service-level equivalent.
