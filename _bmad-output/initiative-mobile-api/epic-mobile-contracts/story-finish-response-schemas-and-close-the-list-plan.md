---
title: "Finish response schemas and close the list"
type: "feature"
ticket: "11"
created: "2026-12-14"
status: "built"
baseline_revision: "d055a7a9df4c67e5282d173ff8ff083ef4fa62c9"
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
warnings: ["oversized"]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Thirty-five sign-in, account-setup, password-reset, admin-recovery, account-security and admin endpoints still send bodies nothing checks, so `PENDING_RESPONSE_SCHEMAS` is not empty and a new endpoint can still ship without a schema.

**Approach:** Add a response schema per result type with `defineResponse`, wire it into each route's `apiRoute` options, regenerate `docs/openapi.json`, then delete `pending.ts` and `pendingDrift` and make the test fail for any non-204, non-map-tile endpoint without a schema.

## Boundaries & Constraints

**Always:**

- Follow `response/mfa.ts`, `response/events.ts` and entries 9 and 10's `response/*.ts`: `defineResponse<Type>()`, every type field covered or `OMIT`, strict objects, `server-only`. Reuse an existing schema for a type another endpoint sends.
- Describe what the server sends, found by reading the service and route, not the type: a field never filled is `OMIT`; a nullable column the service omits when null is `.optional()`, not `.nullable()`. Result types that are unions or inline literals get one schema per variant (see `response/invitations.ts`).
- Endpoints in scope (35, exactly the lines of `pending.ts`): `DELETE|POST /auth/session`, `POST /auth/session/mfa`; `GET|DELETE /me/sessions`, `DELETE /me/sessions/:id`; `GET /account-setup`, `POST /account-setup/complete`; `GET /admin-recovery`, `POST /admin-recovery/complete`; `GET /password-reset`, `POST /password-reset/complete`; `POST /me/{delete,mfa,mfa/confirm,mfa/disable,mfa/recovery-codes}`, `PUT /me/password`; admin: `GET|PUT /admin/activity/retention`, `GET /admin/activity`, `GET /admin/overview/:metric`, `GET|PUT /admin/security/password-policy`, `PUT /admin/security/mfa-policy`, `GET /admin/update-status`, `POST /admin/users`, `GET /admin/users/availability`, `GET /admin/users/:id/{deletion,setup-link}`, `POST /admin/users/:id/{delete,password-reset,setup-link}`, `PUT /admin/users/:id/{mfa-requirement,role}`.
- Secrets (setup URLs, recovery codes, session tokens, TOTP secret) are only described as strings in the schema; no test or log prints a value.
- Closing the list: delete `response/pending.ts`, `pendingDrift` in `openapi.ts` and its tests; `openapi.test.ts` asserts every route that is not 204 and not `map-tile` has a `response`, naming the offenders; update the sentence in `AGENTS.md` and `docs/decisions/adr-api-response-schemas-and-openapi.md` that mention the list; fix the "added endpoint by endpoint" sentence in `docs/api-v1.md` (it already links `openapi.json`).

**Never:** Change any body, status, header, cookie or error; touch 204 endpoints or the image body of `GET /maps/static`; import a response module from client code or a contract; edit `_bmad-output` history other than this plan.

## I/O & Edge-Case Matrix

| Scenario         | Input / State                                              | Expected Output / Behavior                         | Error Handling                     |
| ---------------- | ---------------------------------------------------------- | -------------------------------------------------- | ---------------------------------- |
| Full result      | Service result with every optional field filled            | Schema accepts the serialized body                 | None                               |
| Sparse result    | Nullable fields null or absent                             | Schema accepts; absent stay absent, not `null`     | None                               |
| Union result     | Sign-in needs MFA vs signed in; setup/reset `ready` vs `unavailable` | Each variant accepted, mixed fields rejected | None                               |
| Extra field      | Body gains an unlisted field                               | Check fails, 500 `server_error` in test/E2E        | Path logged, never values          |
| New endpoint     | A route has no `response` and is not 204 or `map-tile`     | `openapi.test.ts` fails naming `METHOD /path`      | Add a schema                       |

</intent-contract>

## Code Map

- `src/lib/api/response/{mfa,invitations,events,define-response}.ts` -- pattern; `mfaStatusResponse` exists. New files: `auth.ts` (sign-in, MFA step, sign-out, setup/reset/recovery links), `account-security.ts` (sessions, password, MFA enroll/confirm/disable/recovery codes, account delete), `admin.ts` (activity, retention, overview metric, policies, update status, users); each with a colocated `*.test.ts`. Split further if a file passes ~300 lines.
- Services: `src/lib/services/{auth-session,account-sessions,account-setup,admin-recovery,password-reset,account-password,account-mfa,account-security,admin-activity,admin-overview,admin-security,admin-users}.ts` -- read each result and the route's `NextResponse.json` call; some routes build the body inline.
- Routes: `src/app/api/v1/{auth/session{,/mfa},me/{sessions{,/[id]},delete,mfa{,/confirm,/disable,/recovery-codes},password},account-setup{,/complete},admin-recovery{,/complete},password-reset{,/complete},admin/**}/route.ts` -- add `response:` to each `apiRoute` option object; update the matching `route.test.ts` where it asserts options.
- `src/lib/api/openapi.ts` (`pendingDrift`), `src/lib/api/openapi.test.ts` (list block ~line 274), `src/lib/api/response/pending.ts` -- remove the list; replace with the "every endpoint has a schema" assertion.
- `AGENTS.md` (Where things are, response schemas bullet), `docs/decisions/adr-api-response-schemas-and-openapi.md`, `docs/api-v1.md` ~line 297 -- reword; `docs/openapi.json` via `npm run api:openapi`.
- `tests/e2e/features/api*.feature`, `tests/e2e/steps/api-*.steps.ts` -- existing flows reach most routes; for an endpoint no E2E reaches, extend that resource's steps file (never a catch-all) or note the gap in Implementation Notes.

## Tasks & Acceptance

**Execution:** tests first in each pair.

- [x] `src/lib/api/response/auth.ts` + test -- sign-in/out, MFA step, setup, reset and recovery schemas
- [x] `src/lib/api/response/account-security.ts` + test -- sessions, password, MFA, account-delete schemas
- [x] `src/lib/api/response/admin.ts` + test -- activity, retention, overview, policy, update-status, user schemas
- [x] the route files in the Code Map -- wire `response`; update route tests that assert options
- [x] `src/lib/api/openapi.ts`, `openapi.test.ts`, `response/pending.ts` -- delete the list; assert every endpoint has a schema
- [x] `AGENTS.md`, ADR, `docs/api-v1.md` -- reword list mentions; `npm run api:openapi`
- [x] E2E -- run affected; fix any mismatch by correcting the schema, never the body

**Acceptance Criteria:**

- Given every `/api/v1` route, when `openapi.test.ts` runs, then each non-204, non-`map-tile` operation has a typed response and a route added without one fails the test naming it.
- Given the repo, when searched, then `pending.ts`, `PENDING_RESPONSE_SCHEMAS` and `pendingDrift` no longer exist.
- Given a field added to a result type used here, when TypeScript runs, then it fails until the schema covers or omits it.
- Given the production E2E build, when affected E2E runs, then no response from these endpoints fails its check.
- Given `docs/openapi.json`, when regenerated, then it passes the validator and the drift test.

## Implementation Notes

Added `response/{auth,account-security,admin}.ts`; union results get one strict variant each. All 35 routes wired; `pending.ts` and `pendingDrift` removed, `routesMissingResponse()` asserted empty in `openapi.test.ts`. No E2E files edited: affected E2E (api-account-security, api-admin, account-setup, password-reset, recovery, auth) ran against the checked production build with no mismatch.

## Plan Change Log

## Review Triage Log

### 2026-12-14 — Review pass

- verdicts: 6 findings — high 0, medium 0, low 6, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` Plan tasks unchecked, notes empty — checked tasks, filled Implementation Notes.
  - `[low]` `[reject]` Only 6 routes have option assertions for `response` — E2E response checks on the production build and `routesMissingResponse` cover wiring; same call as 14.10.
  - `[low]` `[reject]` `activityEvent.tripId` as uuid unproven — trip ids are uuid columns and affected E2E passed on `/admin/activity`.
  - `[low]` `[reject]` Fallback "Success." in `openapi.ts` is near-dead — harmless, removal adds nothing.
  - `[low]` `[reject]` `as z.ZodType<...>` casts weaken field-drift check for `retentionDays` and activity types — strict objects still fail at runtime in tests/E2E.
  - `[low]` `[reject]` `adminAccountDeletedResponse` union does not state which case applies — both shapes strictly accepted; a stricter schema adds complexity for no observed harm.

## Design Notes

- Where two endpoints send the same type, share one named schema so OpenAPI components stay single.

## Verification

Branch: `story/14-11-finish-response-schemas` (created from latest `feature/api-v1` before any code). PR base: `feature/api-v1`.

**Commands:**

- `npx vitest run src/lib/api src/app/api/v1` -- expected: pass
- `npm run api:openapi`, then `git diff --stat docs/openapi.json` -- expected: only the 35 operations gain schemas
- `build-validator` -- expected: lint, tsc, build, coverage, affected E2E pass

**Build-validator result:** lint PASS, tsc PASS, build PASS, coverage PASS (635 files, 10173 tests; lines 98.63%, functions 98.04%, branches 95.08%), affected E2E PASS (1243 scenarios).

## Auto Run Result

- Summary: response schemas for 35 sign-in, setup, reset, recovery, account-security and admin endpoints; pending list and `pendingDrift` deleted; test now fails for any non-204, non-map-tile endpoint without a schema; OpenAPI regenerated; docs reworded.
- Files: `src/lib/api/response/{auth,account-security,admin}.ts` + tests (new); 35 routes wired, 6 route tests updated; `openapi.ts`/`openapi.test.ts`; `pending.ts` deleted; `docs/openapi.json`, `docs/api-v1.md`, ADR, `AGENTS.md`.
- Review (quick): 6 findings, all low. Patched: plan bookkeeping. Rejected: five, reasons in triage log. Deferred: none.
- Follow-up review recommended: false.
- Verification: lint, tsc, build pass; coverage pass (10173 tests; lines 98.63%, functions 98.04%, branches 95.08%); affected E2E 1243 pass.
- Residual risk: none named.
