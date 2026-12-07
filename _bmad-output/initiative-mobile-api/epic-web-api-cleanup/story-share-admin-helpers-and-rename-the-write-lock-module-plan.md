---
title: "Share admin helpers and rename the write-lock module"
type: "refactor"
ticket: "6"
created: "2026-12-07"
status: "built"
baseline_revision: "c10f14d7e9d12ee178e282c00f0bc6144572f5b3"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: ["{project-root}/AGENTS.md", "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Ten admin components classify `ApiClientError` by hand, two admin services duplicate a revalidate-and-swallow helper, account stores copy `UUID_PATTERN` and the retryable-SQLSTATE walk, `pickSuccessor` sits in the shared deletion core though only admin deletion uses it, the deletion "boundary" test only checks an export list, and the row-lock module is still named for server actions.

**Approach:** Epic 10 and 11 retro follow-ups (AV-2, rename A1) as one behavior-preserving refactor: one shared helper per duplicate, move `pickSuccessor`, replace the export-list test with an import-cycle test, rename `server-action-locks.ts` to `row-locks.ts`.

## Boundaries & Constraints

**Always:** User-visible copy, redirects, refreshes and API answers stay the same for every response the server sends today. Components keep their own copy; the helper only classifies. Every copy of the UUID pattern and the retryable-SQLSTATE walk in `src/lib` is replaced by the shared one. Story branch `story/12-6-share-admin-helpers` from latest `feature/api-v1`; PR base `feature/api-v1`.

**Never:** No new endpoints, contract, schema, env or docs/api-v1 changes. Do not touch non-admin `ApiClientError` call sites. Do not fix the storage-adapter import cycle. Do not rewrite historical `_bmad-output` references.

## I/O & Edge-Case Matrix

| Scenario                                   | Input                                              | `adminFailure` result               |
| ------------------------------------------ | -------------------------------------------------- | ----------------------------------- |
| Lost session / owed MFA                    | code `unauthenticated` / `mfa_enrollment_required` | `signed-out` with path              |
| Access lost                                | 403 `forbidden`                                    | `forbidden`                         |
| Stale write                                | 409 `conflict`, `stale`                            | `stale`                             |
| Other conflict                             | 409 `conflict`                                     | `conflict`                          |
| Missing / invalid                          | 404 `not_found` / 422                              | `not-found` / `invalid`             |
| Busy or unready                            | 503                                                | `unavailable` (caller reads `code`) |
| Anything else from API, including status 0 | other `ApiClientError`                             | `other`                             |
| Not an API error                           | any other throw                                    | `unexpected`                        |

</frozen-after-approval>

## Code Map

- `src/lib/api/auth-redirect.ts` -- `authRedirectPath`; reuse inside the new helper.
- `src/components/arrivo/{delete-account-dialog,password-policy-settings,activity-retention-settings,app-activity-viewer,change-role-dialog,add-user-dialog,reset-password-dialog,regenerate-setup-link-dialog,refreshable-metric,mfa-policy-settings}.tsx` -- the ten call sites. Preserve: `mfa-policy-settings` rethrows non-API errors; `delete-account-dialog` `isLost` is non-API or status 0; reset and setup-link dialogs treat any 409 as changed (so `stale` and `conflict`).
- `src/lib/services/admin-security.ts:34` `revalidateAfterSave`, `admin-users.ts:38` `revalidateUsers`, `admin-activity.ts:95` inline try/catch -- three copies.
- `src/lib/validation-limits.ts:84` `isUuid` -- existing UUID check; reuse, do not add another pattern.
- Retry walk (40P01/40001, cause depth 5): `retryable` in `password-reset-issuance`, `account-deletion-admin`, `admin-recovery-completion`, `admin-recovery-issuance`, `credential-authorizations`, `setup-link-regeneration`; `isRetryable` in `account-role-changes`; `account-creation` `hasSqlState(error, RETRYABLE_SQLSTATES)`, which also checks 23505, so its generic walk must keep working.
- Local `UUID_PATTERN` copies: `account-creation`, `account-role-changes`, `credential-authorizations`, `password-reset-issuance`, `setup-link-regeneration`, `account-deletion-core`.
- `src/lib/account-deletion-core.ts:142` `pickSuccessor` and `SUCCESSOR_TIER`; `compareText` stays (own-account deletion uses it). `account-deletion.ts` also imports the core `UUID_PATTERN`.
- `src/lib/account-deletion.test.ts:428` -- export-list test to delete.
- `src/lib/server-action-locks.ts` (+ test) -- about 40 source importers and 30 test references, including relative `./` imports and `tests/e2e/`; listed in `SHARED_GLOBS` at `tests/e2e/feature-map.mjs:1632`.

## Tasks & Acceptance

**Execution (tests first in each):**

- [x] `src/lib/row-locks.ts`, `row-locks.test.ts` -- `git mv` both, update every import and mock path and the `feature-map.mjs` entry.
- [x] `src/lib/api/admin-failure.ts`, `admin-failure.test.ts` -- `adminFailure(error)` returning the matrix union, API variants carrying the `ApiClientError`; separate from `client.ts` so existing client mocks keep working.
- [x] The ten components -- use `adminFailure`; their colocated tests stay green, adding cases only where a branch is uncovered.
- [x] `src/lib/services/revalidate-safely.ts`, `revalidate-safely.test.ts` -- `revalidateSafely(paths)` that warns and swallows; use in the three admin services; add warning assertions to `admin-security.test.ts` and `admin-activity.test.ts` (`admin-users.test.ts` stays green).
- [x] `src/lib/sql-state.ts`, `sql-state.test.ts` -- `isRetryableTransactionError` and `hasSqlState`; use in all eight modules named in the Code Map.
- [x] Every module with a UUID copy, plus `account-deletion-admin.ts` and `account-deletion.ts` -- use `isUuid`, drop the local and core patterns.
- [x] `account-deletion-core.ts` to `account-deletion-admin.ts` -- move `pickSuccessor`; move its cases to `account-deletion-admin.test.ts` from `account-deletion-core.test.ts`.
- [x] `src/lib/account-deletion-cycle.test.ts` -- walk runtime imports (type-only elided) from the three deletion modules, fail on any cycle; delete the export-list test.
- [x] `tests/e2e/feature-map.mjs` -- map the new lib files to the admin and deletion features that reach them.

**Acceptance Criteria:**

- Given a temporary import from `account-deletion-core.ts` back to `account-deletion-admin.ts`, when the cycle test runs, then it fails and names the cycle.
- Given the finished tree, when searching `src`, `tests` and `scripts`, then `server-action-locks` has no match.
- Given the existing component, service and store tests, when run, then they pass with assertions unchanged apart from import paths and moved cases.
- Given the production build, when affected E2E runs, then it passes.

## Implementation Notes

- Story branch `story/12-6-share-admin-helpers` (at `feature/api-v1` c10f14d7); PR base `feature/api-v1`.
- `activity-queries.ts` held a seventh UUID copy the Code Map missed; replaced too, per "every copy in `src/lib`".
- The cycle test reads sources through `ts.sys`, because lint bans `node:fs` under `src`. Verified red with a temporary core-to-admin import.
- The `UUID_PATTERN` case in `account-deletion-core.test.ts` went with the pattern; `isUuid` is covered in `validation-limits.test.ts`.
- The reset-password and setup-link dialog tests cover the stale 409 the server sends.
- The server-side `adminFailure` in `admin-users.ts` is now `adminRefusalError`, so only the client classifier has that name.

## Plan Change Log

## Review Triage Log

Pass 1: high 0, medium 1, low 10, false 3, maybe-false 0.

- `[medium]` `[patch]` Stale 409 untested in reset-password and setup-link dialogs -- test rows added.
- `[low]` `[patch]` Cycle test passed on a missing entry module -- now throws.
- `[low]` `[patch]` Client and server both exported `adminFailure` -- server one renamed `adminRefusalError`.
- `[low]` `[patch]` Few status/code mismatch cases for the classifier -- three rows added.
- `[low]` `[patch]` Warn spies leaked on a failing assertion -- restored in `afterEach`.
- `[low]` `[reject]` One failing `revalidatePath` skips later paths -- unchanged from the old helper; it throws outside a request, which fails every path alike.
- `[low]` `[reject]` A 409 without code `conflict` no longer reads as "Account changed" -- these endpoints send only `conflict`; matching other codes needs raw status checks.
- `[low]` `[reject]` `unavailable` code checks and the signed-out push stay per component -- the intent has the helper only classify.
- `[false]` `[reject]` `delete-account-dialog` classifies one error more than once -- `adminFailure` is pure, so no outcome differs.
- `[false]` `[reject]` Lock-timeout, statement-cancel and unique-violation walks remain -- none is the retryable walk the intent names.
- `[low]` `[defer]` Non-admin services call `revalidatePath` unguarded after commit -- logged in `deferred-work.md`.
- `[low]` `[reject]` Cycle test does not catch a one-way re-export the export-list test rejected -- the ticket asks for a cycle check.
- `[false]` `[reject]` Users revalidation warning text changed -- nothing reads the log text.
- `[low]` `[reject]` Preservation rests on existing component tests and E2E -- the one gap found is the stale 409 row above.

## Design Notes

The cycle test is scoped to the deletion modules it replaces a test for. A repo-wide check would fail today on `storage-adapter` ↔ `local-filesystem-adapter`.

`adminFailure` matches status and code together. Where a component matched only one of them, the server never sends the other combinations on admin endpoints.

`admin-security` and `admin-activity` swallow silently today; they gain a server warning.

## Verification

**Commands:**

- `npx vitest run src/lib src/components/arrivo scripts/feature-map` -- expected: pass
- `npm run lint` -- expected: pass
- `build-validator` -- expected: all checks pass; affected E2E is the full suite because `SHARED_GLOBS` changes

**Build-validator result:** Lint, TypeScript, production build pass; coverage pass (9431 tests; lines 98.56%, functions 97.98%, branches 95.06%). Affected E2E (full suite): 1443 passed, 1 failed (account security "Removing the current browser", a flake logged since story 12.3); `@feat:api-account-security` then passed 27/27. No single clean run, so no validator pass marker recorded. The user then ran the full E2E suite with no failures.
