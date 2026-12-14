---
title: "Settle the deferred contract answers"
type: "feature"
ticket: "14.7"
created: "2026-12-13"
status: "built"
baseline_revision: "27e3b6c47d7c7763466222a4407d4080f7bc5464"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter","edge-case-hunter","verification-gap","intent-alignment"]
review_loop_iteration: 0
context:
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Before the contract freezes (E8), body errors differ by endpoint: account deletion and nine admin routes answer 422 for malformed JSON (`requireJsonBody`), the three routing queries answer 400 for a failed field (a `.catch` on the body), and `requireJsonBody` also stops multipart on only those routes. The security and retention stores answer 403 for an unready app and for a missing MFA target. Profile document fields are not trimmed, loyalty and wishlist rows are uncapped, and companion `username` has no length limit.

**Approach:** One rule in `apiRoute`: malformed JSON or a non-object body is 400 `bad_request`; a failed field is 422 `validation_failed`; multipart is accepted only on endpoints declaring `multipart`. Remove `requireJsonBody` and the routing `.catch`. Stores return `app-unavailable` (503 `app_unavailable`) and `not-found` (404). Add the profile trims and caps. Docs, the routing ADR, self-hosting and the four `deferred-work.md` entries follow.

## Boundaries & Constraints

**Always:** Branch `story/14-7-settle-deferred-contract-answers` from latest `feature/api-v1`; PR base `feature/api-v1`. Tests first. `docs/api-v1.md` and `docs/openapi.json` (`npm run api:openapi`) change with the contracts. Rows already over a new limit stay readable (limits apply on write only). `Idempotency-Key` and `If-Match` header refusals stay 400. Unknown body field on a routing query becomes 422 like every other endpoint.

**Never:** Change admin-guard-before-rate-limit order. Add a migration. Change a read's response shape. Touch `POST /api/v1/setup` hardening. Edit applied ADR history beyond the routing ADR's recorded 400 claim.

## I/O & Edge-Case Matrix

| Scenario                | Input / State                                      | Expected Output / Behavior                      | Error Handling                  |
| ----------------------- | -------------------------------------------------- | ----------------------------------------------- | ------------------------------- |
| Malformed JSON          | Any JSON endpoint, body `{`                        | 400 `bad_request`                               | Nothing written                 |
| Non-object body         | `[]` or `"x"`                                      | 400 `bad_request`                               | Nothing written                 |
| Failed field            | Routing query with unknown field or bad event UUID | 422 `validation_failed` with `fields`           | Nothing read                    |
| Multipart to JSON route | `multipart/form-data` to any non-upload endpoint   | 403 `forbidden`                                 | Same refusal as other types     |
| App not set up          | Policy, retention or MFA-policy save, no app row   | 503 `app_unavailable`                           | Nothing changed                 |
| Missing MFA target      | `mfa-requirement` for a deleted user               | 404 `not_found`                                 | Nothing changed                 |
| Blank document field    | `PATCH /me` `passportNumber: "  "`                 | Stored as null                                  | None                            |
| Over per-user cap       | Add loyalty number at 50, wishlist at 100          | 422 `validation_failed` with limit message      | Nothing written                 |
| Existing row over limit | Companion username longer than 30 already stored   | `GET /me` returns it unchanged                  | None                            |

</frozen-after-approval>

## Code Map

- `src/lib/api/route.ts:133-142,170-172,212-221` -- `invalidJson` and the `requireJsonBody` option (`:27,:38`); make 400 unconditional, derive multipart allowance from `endpoint.multipart`.
- `src/lib/api/csrf.ts:23-35` -- `allowMultipart` parameter; callers pass `!!endpoint.multipart`.
- `src/app/api/v1/{me/delete,admin/**}/route.ts` -- ten routes pass `requireJsonBody: true`; drop it.
- `src/app/api/v1/trips/[tripId]/routing/{day-summary,distance,conflicts}/route.ts` -- drop `contract.body.catch(...)` so Zod errors reach `errorResponse` as 422. Client hooks `use-schedule-conflicts.ts`, `use-day-route-summary.ts`, `use-route-for-event.ts` (in `src/components/arrivo/`) treat 400 as "no result"; extend each colocated test to cover 422 the same way.
- `src/lib/activity-retention.ts:53`, `src/lib/password-policy-store.ts:97`, `src/lib/mfa-policy.ts:58,64-69` -- split `forbidden` into `app-unavailable` (no app row) and, in `mfa-policy`, `not-found` (target user not locked). Map in `src/lib/services/admin-security.ts` and `admin-activity.ts` to `AdminUnavailableError("app-unavailable")` and a 404 `ApiError`. Reuse `AdminUnavailableError` (`src/lib/api/errors.ts:50`). `src/lib/api/admin-failure.ts` already classifies 404 and 503; confirm components (`mfa-policy-settings.tsx`, `password-policy-settings.tsx`) show sensible text.
- `src/lib/api/contract/profile.ts:58-66,126-140` -- trim and blank-to-null for `passportNumber`, `passportNationality`, `knownTravelerNumber` (reuse `limitedCompanionText` shape); companion `username` `.max(USERNAME_MAX_LENGTH)`.
- `src/lib/services/profile-lists.ts:60-100,170-200` -- count inside `mutate` after the replay lookup and `refuseRecentlyDeleted`, as `companions.ts:100-111` does; throw `ValidationFailedError`.
- `src/lib/validation-limits.ts:79` -- add `MAX_LOYALTY_NUMBERS = 50`, `MAX_WISHLIST_DESTINATIONS = 100` beside `MAX_COMPANIONS`.
- `src/lib/api/api-reference.test.ts`, `admin-routes-invariant.test.ts`, `route.test.ts`, `csrf.test.ts` -- pattern for source scans and route tests.
- `docs/api-v1.md:21,49,447-525`, `docs/decisions/adr-routing-reads-are-post-queries-without-idempotency.md`, `docs/self-hosting.md:~150`, `_bmad-output/initiative-mobile-api/deferred-work.md:608-611,567-569,580-583,693-696` -- docs and entries.
- `tests/e2e/features/{api-profile,api-admin,api-account-security,locations-routing,api}.feature`, `tests/e2e/feature-map.mjs`.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/api/route.test.ts`, `csrf.test.ts` -- failing tests: malformed and non-object bodies are 400 with and without the old option; multipart to a JSON endpoint is 403 for web and bearer; upload endpoints still accept it
- [ ] `src/lib/api/json-body-errors.test.ts` (new) -- walk every non-GET, non-multipart JSON endpoint from the contracts, send `{`, expect 400 `bad_request`; fail if a route file is missing a handler
- [ ] `src/lib/api/route.ts`, `csrf.ts`, ten route files -- unconditional 400; drop `requireJsonBody`
- [ ] `src/app/api/v1/trips/[tripId]/routing/*/route.test.ts` then the three routes -- body failures 422; header and membership answers unchanged
- [ ] `src/lib/{activity-retention,password-policy-store,mfa-policy}.test.ts`, `services/admin-security.test.ts`, `admin-activity.test.ts`, `admin-users.test.ts` then source -- 503 `app_unavailable` and 404 MFA target
- [ ] `src/lib/api/contract/profile.test.ts`, `services/profile-lists.test.ts`, `validation-limits` then source -- trims, caps, username limit; over-limit existing row read by `getProfile`
- [ ] `use-schedule-conflicts.test.ts`, `use-day-route-summary.test.ts`, `use-route-for-event.test.ts` then hooks -- a 422 answer is handled like the former 400
- [ ] `src/lib/validation-limits.test.ts` -- new caps exported and positive
- [ ] E2E: `api.feature` malformed JSON over HTTP on an admin route and account deletion; `api-profile.feature` blank document field, loyalty cap; `api-admin.feature` missing MFA target 404; `locations-routing.feature` 422; steps in the matching `api-*.steps.ts`
- [ ] `docs/api-v1.md`, ADR, `docs/self-hosting.md` (lost MFA confirmation: sign in, regenerate through `POST /me/mfa/recovery-codes`), `deferred-work.md` -- four entries marked `completed:`; `npm run api:openapi`

**Acceptance Criteria:**

- Given any JSON endpoint, when the body is malformed or not an object, then the answer is 400 `bad_request`, and a failed field anywhere is 422 `validation_failed`.
- Given a JSON endpoint, when sent multipart, then 403; avatar, cover and document uploads still accept it.
- Given `docs/api-v1.md`, then no endpoint is listed as an exception to the body-error rule.
- Given the four deferred-work entries, then each carries `completed:`.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Evidence |
| --- | --- | --- |
| 503 not handled in password-policy/retention settings (edge, gap) | low, rejected | Both fall to generic "Could not save ... Try again"; text is sensible and fix only adds branches. |
| Legacy long companion username 422 on edit (edge) | false | Matrix limits apply on write only; no UI sends username; PATCH is partial. |
| `resetIndividuals` returns forbidden when another account vanishes (edge) | low, rejected | Pre-existing result for that race; unchanged by this story. |
| E2E `missing` insert with empty array (edge) | false | Scenario user is fresh per scenario, never at 50. |
| `refusesData` accepts 401 on any path (edge, blind) | low, rejected | Test-only; fix adds branching. |
| No test that upload endpoints still accept multipart (edge) | false | `route.test.ts` `uploadRoute(multipartRequest())` cases parse multipart. |
| Mocked `getUserById` over-limit read (edge) | low, rejected | Read path untouched by diff; mapper unchanged. |
| Route test status from `it.each` label (blind, gap) | low, rejected | Rename fails loudly, not silently. |
| ADR rewritten in place (blind) | false | Plan Never-list allows editing the routing ADR's recorded 400 claim. |
| Self-hosting recovery-codes doc unrelated (blind) | false | Required by plan task and ticket description. |
| Other admin routes keep 409 for missing target (blind) | low, rejected | Intent scopes 404 to `mfa-requirement`. |
| Thin routing E2E, wishlist cap unit-only, helper names, magic floor, cosmetics (blind, intent) | low, rejected | Coverage exists at unit level; fixes are rewrites, not corrections. |
| Plan names `api.feature` for malformed-JSON E2E (edge claim) | false | Scenarios live in api-admin and api-account-security features; coverage present. |
| Intent audit: some rows proven at unit level only | low, rejected | Matrix rows each have a covering test that ran. |

## Design Notes

Caps (50 loyalty numbers, 100 wishlist destinations, username 30 = `USERNAME_MAX_LENGTH`) are chosen here; the ticket left the values open. Multipart on a JSON route becomes 403 (the existing content-type refusal) rather than 400, so a browser form post cannot probe the route differently from any other wrong type. `GET /me` stays unpaginated.

## Verification

**Commands:**

- `npx vitest run src/lib/api src/lib/services src/app/api/v1 src/lib/api/contract` -- expected: pass
- `npm run api:openapi` -- expected: no diff after commit
- `npm run test:e2e:affected` -- expected: pass

**Build-validator result:** PASS. Lint PASS, tsc PASS, build PASS, coverage PASS (10051 tests; lines 98.59%, functions 98.04%, branches 95.08%), affected E2E PASS (1527 passed, full suite because `route.ts` is shared). Six E2E assertions left stale by `ee757241` (`/api/storage`, `/api/users/me/events` now answer 401/403, not redirects) were updated here.

**Pending:** none

**Plan-reviewer:** 0 blocking, 2 warnings (hooks unnamed, limits test unlisted); both fixed in this plan.
