---
title: "Refresh overview metrics through the API"
type: "feature"
ticket: "1"
created: "2026-12-04"
status: "built"
baseline_revision: "18db559f538339058111f20ea128d022aaa6f355"
route: "full"
route_source: "auto"
risk: "high"
review: ""
review_source: ""
lenses_ran: []
review_loop_iteration: 0
context: ["{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Admin overview metrics refresh through 11 per-metric server actions, so a native client cannot read them. `/api/v1` has no admin guard. `ApiError` takes eight positional arguments, and this epic adds many more callers.

**Approach:** Convert `ApiError` to an options object first. Add an `admin: true` `apiRoute` option and `GET /api/v1/admin/overview/:metric` over the existing readers. Switch the web UI and E2E waits to it, delete the actions, and update docs and ADRs.

## Boundaries & Constraints

**Always:** Branch `feat/admin-overview-api` from latest `feature/api-v1`; PR base `feature/api-v1`. Non-admin signed-in API caller gets 403 `forbidden` with no `requiredRole`. `/admin` pages keep `notFound()`. Reader failure returns 200 with `{status:"unavailable", checkedAt}`. Nothing persists. `checkedAt` stays real-clock. Reuse `overview-readers.ts` unchanged. Tests first.

**Never:** Add other admin endpoints or touch `src/app/api/admin/update-status` or `users/me/app-role`. Change `requireAdmin` page behavior. Edit applied migrations (none needed). Cache overview responses.

## I/O & Edge-Case Matrix

| Scenario           | Input / State               | Expected Output / Behavior                           | Error Handling       |
| ------------------ | --------------------------- | ---------------------------------------------------- | -------------------- |
| Admin reads metric | admin, `users`              | 200 `Metric<number>` `{status:"ok",value,checkedAt}` | —                    |
| Reader fails       | admin, storage probe throws | 200 `{status:"unavailable",checkedAt}`               | UI keeps stale value |
| Unknown metric     | admin, `bogus`              | 404 `not_found`                                      | —                    |
| Non-admin          | signed-in member            | 403 `forbidden`, no `requiredRole`                   | `/admin` still 404   |
| Signed out         | no session                  | 401 `unauthenticated`                                | —                    |

</frozen-after-approval>

## Code Map

- `src/lib/api/errors.ts` -- `ApiError` ctor to `{status, code, message, fields?, requiredRole?, confirmation?, policy?, stale?}`; add `AdminForbiddenError` (like `LockedOutError`) mapped to 403 `forbidden`; 15 internal `new ApiError` calls. `errors.test.ts` has the positional cases.
- `src/lib/api/auth.ts` -- add `requireApiAdmin(actor)` using `isAppAdmin` (`src/lib/app-roles.ts`).
- `src/lib/api/route.ts` -- add `admin?: true` to `ApiRouteOptions`; check after origin check, before rate limit; 10 `new ApiError` calls.
- Other `new ApiError(` callers: `csrf.ts`, `idempotency.ts`, `services/account-security.ts` (positional with `undefined` gaps at :111, :145), `app/api/v1/maps/static/route.ts`, three `routing/*/route.ts`, plus ~25 in `*.test.ts(x)` (cover-images, locations, maps, me/avatar, me/companions, me/delete, routing, route.test.ts). Find all with `grep -rn "ApiError(" src`.
- `src/lib/overview-readers.ts`, `src/lib/overview-metric.ts` -- readers return `Metric<T>`; unchanged. `readUserCounts` feeds users/admins/pending.
- `src/lib/api/contract/admin.ts` (new) -- `getOverviewMetric` GET `/api/v1/admin/overview/:metric`, params `{metric: z.string()}` (unknown is 404, not 422), body `z.strictObject({})`, plus `OVERVIEW_METRICS` ids: `version database storage upload-bytes users admins pending trips documents failed-sign-ins admin-actions`.
- `src/lib/services/admin-overview.ts` (new) -- `readOverviewMetric(id)` maps id to reader; unknown throws `ApiError` 404.
- `src/app/api/v1/admin/overview/[metric]/route.ts` (new) -- `apiRoute(getOverviewMetric, ..., {admin: true})`.
- `src/components/arrivo/overview-metrics.tsx` + `.test.tsx` -- replace action imports with `api(getOverviewMetric, ...)`; test mocks `@/lib/api/client`.
- `src/app/(app)/admin/overview/actions.ts` + `actions.test.ts` -- delete. `page.tsx` there keeps SSR readers.
- `tests/e2e/steps/admin-overview.steps.ts` (waits at :320, :363, :376, route intercept `**/admin/overview` at :314) -- switch to API response waits and intercept `**/api/v1/admin/overview/*`.
- `tests/e2e/features/api-admin.feature` + `steps/api-admin.steps.ts` (new), pattern from `api-profile.*`; non-admin via `scenario.ensureCurrentUser({user:{role:"member"}})`, `apiClient(page)`.
- `tests/e2e/feature-map.mjs` -- add `api-admin` entry listing `src/app/api/v1/admin/**`, `contract/admin.ts`, `services/admin-overview.ts`, `api-admin.steps.ts`; add the same route, contract and service paths to `admin-overview` so its refresh scenarios run on change. `feature-map.test.mjs` fails on any unclassified `src/lib/**` or `src/app/api/**` file, so verify with it.
- `docs/api-v1.md` -- add `## Admin` section with the endpoint; extend 403 `forbidden` row and `### Roles` with admin. `api-reference.test.ts` enforces route headings.
- `docs/decisions/adr-api-overview-metrics.md` -- Status implemented, drop "remains unchanged" text. `adr-overview-metrics-refresh-through-per-metric-server-actions-without-persistence.md:3` -- update "Existing runtime stays unchanged until the admin API slice."

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/api/errors.test.ts`, `route.test.ts`, `auth.test.ts`, `src/lib/services/admin-overview.test.ts`, `src/lib/api/contract/admin.test.ts`, `src/app/api/v1/admin/overview/[metric]/route.test.ts` -- write failing tests: options-object ctor, `AdminForbiddenError` 403 without `requiredRole`, `admin` option, route matrix above (404/200-unavailable/401/403) -- tests first
- [ ] `src/lib/api/errors.ts` and every `new ApiError(` caller listed (including `csrf.ts`, `idempotency.ts`, `services/account-security.ts` and their colocated `*.test.ts`) -- convert to options object -- no behavior change; run existing route tests
- [ ] `src/lib/api/auth.ts`, `route.ts` -- `requireApiAdmin`, `admin: true` option
- [ ] `contract/admin.ts`, `services/admin-overview.ts`, route file -- new endpoint
- [ ] `overview-metrics.tsx` and test -- switch to `api()`; delete `actions.ts` and `actions.test.ts`
- [ ] `api-admin.feature`, `api-admin.steps.ts`, `admin-overview.steps.ts`, `feature-map.mjs` -- E2E and registration
- [ ] `docs/api-v1.md`, both ADRs -- documentation

**Acceptance Criteria:**

- Given admin-overview.feature on the production build, when metrics refresh, then scenarios pass waiting on API responses.
- Given a signed-in member, when `GET /api/v1/admin/overview/users`, then 403 `forbidden` without `requiredRole`, and `/admin` still returns not found.
- Given `errors.test.ts` and all existing route tests, when run after the options-object change, then they pass.
- Given a failed refresh with a prior value, when the endpoint returns `unavailable`, then `RefreshableMetric` shows the stale value.

## Implementation Notes

## Plan Change Log

## Review Triage Log

## Design Notes

Branch and PR base: `story/11-1-admin-overview-api` → `feature/api-v1` (the planned `feat/admin-overview-api` is blocked by the `feat/*` ruleset); verify base before opening PR, then switch back to `feature/api-v1`. Ship `ApiError` conversion as its own commit (mechanical), then guard, then endpoint, then client switch, then docs.

`admin: true` lets stories 2-8 reuse the guard; store-level `{status:"forbidden"}` results map to `AdminForbiddenError` there.

## Verification

**Commands:**

- `npx vitest run src/lib/api src/lib/services/admin-overview.test.ts src/components/arrivo/overview-metrics.test.tsx "src/app/api/v1/admin"` -- expected: pass
- `npm run test:e2e:affected` -- expected: `admin-overview` and `api-admin` features pass
- `build-validator` -- expected: lint, TypeScript, build, coverage, affected E2E pass

**Build-validator result:** lint PASS, tsc PASS, build PASS, coverage PASS (9090 tests; lines 98.5%, branches 94.93%), affected E2E PASS (branch-wide set, 13 features, run explicitly because the clean-tree detection saw only the docs commit). Branch story/11-1-admin-overview-api (renamed from feat/admin-overview-api, which the feat/* ruleset blocks), PR #651, base feature/api-v1.

**Manual checks (if no CLI):**

- Open `/admin` as admin; refresh one metric; confirm request goes to `/api/v1/admin/overview/<id>`.
