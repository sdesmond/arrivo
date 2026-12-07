---
title: "Read the account menu's admin role through /api/v1"
type: "refactor"
ticket: "1"
created: "2026-12-06"
status: "built"
baseline_revision: "f16033ff243cc48b978d393dfaac5af2cf21b801"
route: "full"
route_source: "auto"
risk: "medium"
review: "quick"
review_source: "pinned"
lenses_ran: ["quick"]
review_loop_iteration: 0
followup_review_recommended: false
context: ["{project-root}/AGENTS.md", "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** `account-menu.tsx` still reads admin authority from the legacy `GET /api/users/me/app-role`, a client read outside `/api/v1`.

**Approach:** Add a dedicated no-store `GET /api/v1/me/app-role` returning `{ isAdmin }`, read it through the API client, and delete the legacy route.

## Boundaries & Constraints

**Always:** Stays a GET read (never a server action), keyed on pathname plus search parameters. Menu hides "Manage app" on any failed or malformed read. Server-side admin guards unchanged. Docs, ADR and feature map move in the same change.

**Never:** No field added to `GET /api/v1/me`. No `allowEnrollment` on the new route. No redirect triggered by the background role read. No change to `api()` in `client.ts`, no schema change, no change to `/api/admin/update-status` (entry 2).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Admin | signed in, current row is admin | `200 { isAdmin: true }`, `Cache-Control: no-store`; menu shows "Manage app" | No error expected |
| Member | signed in, not admin | `200 { isAdmin: false }`; item hidden | No error expected |
| Signed out | no session | `401 unauthenticated`; item hidden | role never read |
| Enrollment pending | session owes MFA | `403 mfa_enrollment_required`; item hidden, no navigation | role never read |
| Bad response | network error, 5xx, non-JSON, `null`, non-boolean flag | item hidden | swallowed |

</intent-contract>

## Code Map

- `src/data/types.ts` -- home for the result type.
- `src/lib/api/contract/profile.ts` -- `getProfile` is the `defineEndpoint` GET pattern (`params: z.object({})`, `body: z.strictObject({})`).
- `src/app/api/v1/me/route.ts` -- `apiRoute` GET pattern; `apiRoute` already sends `Cache-Control: no-store`, enforces 401/403 and web-origin headers.
- `src/lib/app-roles.ts` -- `isAppAdmin(userId)`; call it with `actor.userId`.
- `src/components/arrivo/account-menu.tsx` -- `useEffect` with raw `fetch`; keep the `active` flag and `navigationIdentity` keying.
- `src/lib/api/client.ts` -- `api(endpoint, { params: {}, body: {} })`; does not validate the result, so keep the strict `=== true` check.
- `src/app/api/users/me/app-role/` -- legacy `route.ts` and test, delete. `src/app/api/users/me/events/` stays.
- `docs/api-v1.md` -- add the section after `### GET /api/v1/me`; `api-reference.test.ts` requires the heading and `**`Idempotency-Key`** no`.
- `docs/decisions/adr-account-menu-role-refresh-uses-get-route.md` -- names the old path and client `cache: "no-store"`.
- `tests/e2e/feature-map.mjs` -- `account-menu` entry lists the legacy route.
- `tests/e2e/steps/account-menu.steps.ts` -- three legacy path uses; `waitForApiResponse` lives in `tests/e2e/api-response.ts`.
- `tests/e2e/steps/mfa-policy.steps.ts` -- legacy path sits in the proxy-redirect list; v1 routes answer 403 instead (see the "enrollment endpoints of the API" step).

## Tasks & Acceptance

**Execution (tests first):**

- [x] `src/app/api/v1/me/app-role/route.test.ts` -- new; real `apiRoute`, mocked `@/auth` and `@/lib/app-roles`; covers admin, member, 401, 403 enrollment, no-store, and a failed role lookup answering 500.
- [x] `src/lib/api/contract/profile.test.ts` -- cover the new endpoint's method, path and empty strict inputs.
- [x] `src/components/arrivo/account-menu.test.tsx` -- expect the v1 GET with the web client header; add 401 and 403 enrollment cases to the "hides management" table.
- [x] `tests/e2e/steps/account-menu.steps.ts` -- use the v1 path; wait with `waitForApiResponse`, armed before the gesture.
- [x] `tests/e2e/steps/mfa-policy.steps.ts` -- drop the legacy path from the redirect list; assert the v1 role read answers 403 `mfa_enrollment_required`.
- [x] `src/data/types.ts`, `src/lib/api/contract/profile.ts`, `src/app/api/v1/me/app-role/route.ts` -- add type, `getAppRole` endpoint, GET route.
- [x] `src/components/arrivo/account-menu.tsx` -- read through `api(getAppRole, ...)`.
- [x] `src/app/api/users/me/app-role/` -- delete route and test.
- [x] `docs/api-v1.md`, ADR, `tests/e2e/feature-map.mjs` -- document the endpoint, update the ADR path, register the new route and contract under `account-menu`.

**Acceptance Criteria:**

- Given an admin demoted in another session, when they navigate client-side, then the account menu no longer offers "Manage app".
- Given role reads still pending, when the user opens Settings and the reads then resolve, then they stay on `/profile`.
- Given the finished change, when the repo is searched, then `src/app/api/users/me/app-role` does not exist and no source or test requests that path.

## Implementation Notes

- Story branch: `story/12-1-admin-role-api-v1`. PR base: `feature/api-v1`.
- Review patch: the Travel History query step waits on `page.waitForRequest`, not `waitForApiResponse`, which can match a pre-demotion read already in flight. The delayed-response step still uses `waitForApiResponse`.
- The `mfa-policy` feature-map entry also lists the new route.

## Plan Change Log

## Review Triage Log

### 2026-12-06 — Review pass

- verdicts: 2 findings — high 0, medium 0, low 2, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` Query-navigation E2E wait can catch a stale in-flight role read — `waitForResponse` matches responses to earlier requests and two menus are mounted; restored the `waitForRequest` form with the v1 path.
  - `[low]` `[patch]` New route not mapped to `mfa-policy`, whose steps exercise it — added to that feature-map entry.

## Design Notes

Enrollment-limited sessions never render the menu: the `(app)` layout's `requireUser()` redirects them. A session that starts owing enrollment while a page is open gets 403, which hides the item like any other failure.

## Verification

**Commands:**

- `npx vitest run src/app/api/v1/me/app-role src/components/arrivo/account-menu src/lib/api scripts/feature-map` -- expected: pass
- `build-validator` -- expected: lint, TypeScript, coverage, build and affected E2E pass

**Build-validator result:** PASS. Lint pass; TypeScript pass; production build pass; coverage pass (9367 tests; lines 98.54%, functions 98.05%, branches 95.09%); affected E2E pass (1022 scenarios). First TypeScript and build run failed only on stale generated `.next/dev/types` naming the deleted route; removed that cache and reran.

## Auto Run Result

**Summary:** The account menu reads admin authority from the new `GET /api/v1/me/app-role` through the API client; the legacy `/api/users/me/app-role` route is gone.

**Files changed:**

- `src/app/api/v1/me/app-role/route.ts` (+ test): new endpoint.
- `src/lib/api/contract/profile.ts` (+ test), `src/data/types.ts`: `getAppRole` contract and `AppRoleStatus`.
- `src/components/arrivo/account-menu.tsx` (+ test): reads through `api()`.
- `src/app/api/users/me/app-role/`: route and test deleted.
- `docs/api-v1.md`, role-refresh ADR: new path documented.
- `tests/e2e/feature-map.mjs`, `account-menu.steps.ts`, `mfa-policy.steps.ts`: mapping and v1 assertions.

**Review:** 2 patches applied (both low), 0 deferred, 0 rejected.

**Follow-up review recommended:** false (patched: high 0, medium 0, low 2).

**Verification:** after the review patches, lint, TypeScript, production build, coverage (9367 tests) and affected E2E (1022 scenarios) all passed.

**Residual risks:** the role read now has the API client's 30s timeout; a timeout hides "Manage app".
