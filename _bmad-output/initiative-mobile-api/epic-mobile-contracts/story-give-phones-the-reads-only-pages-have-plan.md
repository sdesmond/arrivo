---
title: "Give phones the reads only pages have"
type: "feature"
ticket: "8"
created: "2026-12-13"
status: "built"
baseline_revision: "20c9284a3801d3178b865f1d472f45576268b607"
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

**Problem:** A phone client cannot read the caller's pending invitations, two-factor status or cross-trip expenses: only server-rendered pages load them (`getMyPendingInvitations`, `getMfaStatus`, `listExpensesForUserInRange`).

**Approach:** Add three `GET` endpoints whose services call those same functions, each with a contract and a response schema; document them and regenerate OpenAPI.

## Boundaries & Constraints

**Always:**

- Services call the page functions unchanged, so a viewer's trips stay out of expenses (join in `listExpensesForUserInRange`) and invitations stay limited to the caller.
- Response schemas are server-only `defineResponse` modules, strict, with every type field covered or `OMIT`.
- New endpoints are not in `pending.ts`. Reads: no `Idempotency-Key`, no `ifMatch`.
- Branch `story/14-8-reads-only-pages-have`, PR base `feature/api-v1`.

**Never:** An admin user list; filtering expenses by date (the range selects trips, as the page does); changing existing routes, the page functions or their callers; `"use server"`.

## I/O & Edge-Case Matrix

| Scenario            | Input / State                                        | Expected Output / Behavior                                          | Error Handling                                  |
| ------------------- | ---------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------- |
| Invitations         | `GET /api/v1/invitations`; two pending, one expired  | 200 `{ invitations }` = `getMyPendingInvitations`, no expired       | None                                            |
| Other users' rows   | Another user has pending invitations                 | Never in the caller's list                                          | None                                            |
| MFA off / on        | `GET /api/v1/me/mfa`                                 | 200 `MfaStatus`: `{enabled:false,recoveryCodesRemaining:0}` or with `enabledAt` | None                                |
| Expenses            | `GET /api/v1/expenses?startDate=…&endDate=…`         | 200 `{ trips, expenses }` of trips overlapping the range, caller owner or editor | None                               |
| Viewer trip         | Caller is viewer on an overlapping trip              | Trip and its expenses absent                                        | None                                            |
| Bad range           | Missing, malformed, or `startDate` after `endDate`   | 422 `validation_failed` with `fields`                               | Nothing read                                    |
| Auth                | No session; session owing MFA enrollment             | 401 `unauthenticated`; 403 `mfa_enrollment_required`                | Service not called                              |

</intent-contract>

## Code Map

- `src/lib/invitations.ts` `getMyPendingInvitations`; `src/lib/mfa-store.ts` `getMfaStatus`; `src/lib/queries.ts:297` `listExpensesForUserInRange` -- reuse as is (page callers: `(app)/trips/page.tsx`, `profile/page.tsx`, `travel-history/page.tsx`).
- `src/app/api/v1/me/app-role/route.ts` + `src/lib/api/contract/profile.ts:30` -- pattern for a no-body `GET`; `contract/locations.ts:34` -- pattern for `GET` query fields (`body: z.strictObject`).
- `src/app/api/v1/me/mfa/route.ts` -- exports only `POST` (`allowEnrollment`); add `GET` without `allowEnrollment`. `contract/account-security.ts` -- add `getMfaStatus` contract.
- `src/app/api/v1/invitations/` has only `[invitationId]/*`; no `expenses/route.ts` either (only `[expenseId]`). Create both `route.ts`.
- `src/lib/api/response/{events,meta,define-response}.ts` -- schema pattern; `Trip` (`types.ts:1021`) and `Expense` (`:685`) fields; `dbTripToType`/`dbExpenseToType` show what is sent (no `packingProgress`, `collaborators`, `docs`, `createdAt`, `updatedAt`, `accessRole`, today/`inDays` fields; `dayTotal` is always set).
- `src/lib/validation-schemas.ts:32` `isoDate`; `src/lib/spending.ts` -- bounds helpers (do not change).
- `src/lib/api/openapi.test.ts`, `api-reference.test.ts`, `handler-coverage.test.ts` -- pick up new routes; `docs/openapi.json` regenerates via `npm run api:openapi`.
- `tests/e2e/feature-map.mjs` (`entry`, `API_CORE`), `tests/e2e/steps/api-account-security.steps.ts` -- app/web API client pattern (`apiClient`, `scenario.signIn`); `src/lib/services/sharing.test.ts` -- mocking pattern.

## Tasks & Acceptance

**Execution:** tests first in each pair.

- [x] `src/lib/api/contract/{sharing,account-security,expenses}.ts` + tests -- `listMyInvitations`, `getMfaStatus`, `listExpensesInRange` contracts; range schema: both dates `YYYY-MM-DD`, start not after end.
- [x] `src/data/types.ts` -- `CrossTripExpenses { trips: Trip[]; expenses: Expense[] }`, `MyInvitations { invitations: PendingInvitation[] }`.
- [x] `src/lib/api/response/{invitations,mfa,expenses}.ts` + tests -- three schemas (`PendingInvitation`, `MfaStatus`, trip-in-expenses with omits, `Expense`); delete nothing from `pending.ts` (entries are new).
- [x] `src/lib/services/page-reads.ts` + `page-reads.test.ts` -- three thin functions delegating to the page functions; tests for matrix rows incl. delegating args.
- [x] `src/app/api/v1/{invitations/route.ts,me/mfa/route.ts,expenses/route.ts}` + `route.test.ts` each -- wire `apiRoute(contract, handler, { response })`; test auth rows, 422 range rows, no-store, schema check.
- [x] `tests/e2e/features/api-phone-reads.feature` (`@feat:api-phone-reads`), `tests/e2e/steps/api-phone-reads.steps.ts`, `tests/e2e/feature-map.mjs` -- scenarios: invitations (own vs other user's, expired), MFA status, expenses (viewer trip excluded, bad range 422), each body matching its page's data; scenario-owned fixtures; register entry with the three routes, `page-reads.ts`, `invitations.ts`, `mfa-store.ts`, `queries.ts`, `spending.ts`.
- [x] `docs/api-v1.md`, `docs/openapi.json` -- three endpoint sections (auth, success shape, query table, 422, viewer rule); `npm run api:openapi`.

**Acceptance Criteria:**

- Given the production build and an app bearer session, when each read is called, then it returns what its page shows and the body matches its schema in the file.
- Given another user's pending invitations or a viewer's trip, when the caller reads, then neither appears.
- Given a bad or reversed date range, when expenses are read, then 422 and no query runs.
- Given `npm run api:openapi` was run, when the drift test runs, then it passes.

## Implementation Notes

Deviation: `dayTotal` is optional in the trip schema (unset for a trip with no days); the Code Map's "always set" was wrong. E2E steps use the web session client.

## Plan Change Log

## Review Triage Log

### 2026-12-13 — Review pass

- verdicts: 4 findings — high 0, medium 0, low 1, false 2, maybe-false 0
- findings:
  - `[low]` `[patch]` trip status enum accepted `draft`, which `getTripStatus` never returns — removed from the enum, OpenAPI regenerated, tests pass.
  - `[low]` `[reject]` plan says `dayTotal` always set — code, schema and docs agree it is optional; fix would edit the plan; recorded in Implementation Notes.
  - `[false]` `[reject]` E2E never asserts schema match — the E2E build checks every response server-side and answers 500 on mismatch, and scenarios passed.
  - `[false]` `[reject]` unchecked task boxes / pending validator field — bookkeeping, filled in at finalize.

## Design Notes

- Expenses range selects trips that overlap it (or have no dates), then returns all their expenses, exactly as the spending page does; a client filters by `date` itself.
- `GET /me/mfa` is a normal signed-in route: a session owing enrollment already gets the enrollment answer from `POST`.

## Verification

Branch: `story/14-8-reads-only-pages-have` (created from latest `feature/api-v1`). PR base: `feature/api-v1`.

**Commands:**

- `npx vitest run src/lib/api src/lib/services/page-reads.test.ts src/app/api/v1/invitations src/app/api/v1/me/mfa src/app/api/v1/expenses` -- expected: pass
- `npm run api:openapi` then `git diff --exit-code docs/openapi.json` -- expected: no change
- `npm run test:e2e:affected` -- expected: pass

**Build-validator result:** lint PASS, tsc PASS, build PASS, coverage PASS (621 files, 10104 tests), affected E2E PASS (1125 scenarios). Review: quick; 1 low patched, 3 rejected.

## Auto Run Result

- Summary: `GET /api/v1/invitations`, `GET /api/v1/me/mfa`, `GET /api/v1/expenses?startDate&endDate` added, each calling the page's own function, with contracts, response schemas, docs and OpenAPI.
- Files: contracts (`sharing`, `account-security`, `expenses`), `response/{invitations,mfa,expenses}.ts`, `services/page-reads.ts`, three routes, `types.ts`, `docs/api-v1.md`, `docs/openapi.json`, E2E feature, steps and feature-map entry, with colocated tests.
- Review: 1 patch (low), 3 rejected, 0 deferred. Follow-up review recommended: false.
- Verification: targeted Vitest, OpenAPI drift, lint, tsc, build, coverage and affected E2E all pass.
- Residual: E2E uses the web session client, not an app bearer token.
