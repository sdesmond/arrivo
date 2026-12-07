---
title: "Close the epic 11 retrospective's fix-now findings"
type: "bugfix"
ticket: ""
created: "2026-12-06"
status: "built"
baseline_revision: "10882ee4"
route: "full"
route_source: "retrospective"
risk: "medium"
review: "thorough"
review_source: "retrospective"
lenses_ran: []
review_loop_iteration: 0
context: [_bmad-output/initiative-mobile-api/AGENTS.md, _bmad-output/initiative-mobile-api/epic-admin-api/epic-admin-api-retrospective.md]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The epic 11 retrospective (verdict rejected) left seven fix-now findings that no single story could see:

- **AV-4:** Admin account deletion is the only admin write without the request deadline. `runAdminDeletion` (`src/lib/account-deletion-admin.ts:210`) opens up to three lock attempts with no `guardTransactionDeadline`, so a deletion blocked on a lock can commit after the client gave up.
- **L-1:** The origin and content-type refusal (`src/lib/api/csrf.ts:21,27`) answers the same 403 `forbidden` as "not an admin". Four admin component tests pass only because they feed in `forbidden_origin`, a code the server never sends. `app-activity-viewer.tsx:80` treats every 403 as lost admin access.
- **L-2:** `checkAdminSetupLinkTarget` (`src/lib/services/admin-users.ts:269`) compares the path id without lowercasing. The contract's `z.uuid()` accepts uppercase, so an existing account reads as `missing`.
- **AV-6:** 11.9's split left an import cycle: `account-deletion.ts:273` re-exports `account-deletion-admin.ts`, which imports six helpers back from `account-deletion.ts`. `account-deletion.ts:1` also has an empty `import {} from "node:crypto"`.
- **L-8:** `user-mfa-requirement.tsx:25` passes the redirect callback, but no test proves the 401 and `mfa_enrollment_required` redirects.
- **L-10:** `add-user-dialog.tsx:50` replaces the server's 422 username message with a fixed string. `issuePasswordReset` still takes positional `(actorUserId, targetUserId, sessionVersion)`, while its six sibling stores take the `{ id, sessionVersion? }` caller that `adminActor` builds.
- **AV-7:** `docs/decisions/adr-api-contracts.md:26` says every v1 write runs through `runTripWrite`. The admin stores call `guardTransactionDeadline` directly.

The retro's deferred findings (action item 2) have no `deferred-work.md` entries yet. `docs/api-v1.md` was broken by encoding damage three times in this epic, and only review caught it (P-3, action item 5).

**Approach:** Guard the admin deletion transaction. Pin the admin components to the real wire shape of an origin refusal, and match the activity viewer on `code`. Lowercase the setup-link target id. Move the shared deletion helpers into `account-deletion-core.ts`. Add the missing redirect and 422 tests, and switch `issuePasswordReset` to the caller object. Correct the ADR line. Log the deferred findings. Make `api-reference.test.ts` fail on invalid UTF-8.

**L-1 decision (needs approval):** Keep the wire contract: the origin refusal stays 403 `forbidden`. A new code would change the documented `/api/v1` CSRF answer that 23 E2E table rows assert across `api-checklists`, `api-documents-covers` and other features. It would also change every route test and run the full E2E suite through `csrf.ts`, two epics before the epic 14 contract freeze. The misleading "admin access changed" text appears only when a proxy strips the client header, which breaks every page anyway. Instead, the fake fixtures are replaced with the real shape, and the ambiguity is written into `docs/api-v1.md`. If the user picks the split instead, swap this section's L-1 tasks for: add `forbidden_origin` to `csrf.ts`, the error table and `errors.test.ts`/`csrf.test.ts`, and update the 23 E2E rows.

## Boundaries & Constraints

**Always:** Branch `story/11-11-retro-remediation` from the latest `feature/api-v1` (`git switch feature/api-v1 && git pull --ff-only` first). PR base is `feature/api-v1`; verify the base before opening the PR, then switch back to `feature/api-v1`. Tests come first for every runtime change. Public `/api/v1` contracts stay unchanged, except that an admin deletion past its deadline now answers 503 `deadline_exceeded`, as every other admin write already does. Keep the four untracked retro and ADR files out of the code commits, in their own docs commit if the user wants them committed.

**Never:** Touch the deferred findings' code (AV-2, AV-5, L-3, L-4, L-6, L-7, L-9). Change `csrf.ts` behavior (under the recommended L-1 option). Edit `CHANGELOG.md`. Add E2E scenarios for a deadline that cannot be forced on a production build.

## I/O & Edge-Case Matrix

| Scenario                                | Input / State                                    | Expected Output / Behavior                                                              | Error Handling                         |
| --------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------- | -------------------------------------- |
| Admin deletion, deadline already spent  | `runWithRequestDeadline(0, …)`                   | throws `RequestDeadlineError`; no statement executed; transaction rolled back           | route maps to 503 `deadline_exceeded`  |
| Admin deletion, budget left             | `runWithRequestDeadline(60_000, …)`              | first statement sets `statement_timeout`, then the app/users lock                       | —                                      |
| Admin deletion, lock wait outlasts it   | statement cancelled (57014) inside an attempt    | `RequestDeadlineError`, not `Retry`; no further attempt                                 | not swallowed by `retryable()`         |
| Preview outside an API request          | no deadline context                              | unchanged behavior                                                                      | —                                      |
| Origin refusal reaches an admin dialog  | `ApiClientError(403, "forbidden", "Request origin is not allowed.")` | same handling as lost admin access (documented ambiguity)                | —                                      |
| Activity viewer, other 403              | 403 with a code other than `forbidden`           | generic failure state, not "no longer have administrator access"                        | `setFailed(true)`                      |
| Setup-link check, uppercase UUID        | `checkAdminSetupLinkTarget("ABCD…")` for an existing user | `state` is `unfinished`/`completed`; `userId` echoes the lowercased id           | —                                      |
| Add user, server 422                    | `fields.username: ["Usernames use letters…"]`    | dialog shows the field message; falls back to `error.message`, then to the fixed text   | —                                      |
| Per-user MFA save, signed out           | 401 `unauthenticated`                            | `router.push("/sign-in")`                                                               | —                                      |
| Per-user MFA save, enrollment pending   | 403 `mfa_enrollment_required`                    | `router.push("/mfa-enrollment")`                                                        | —                                      |
| `docs/api-v1.md` damaged                | invalid UTF-8 byte or U+FFFD in the file         | `api-reference.test.ts` fails, naming the byte offset                                   | —                                      |

</frozen-after-approval>

## Code Map

- `src/lib/account-deletion-admin.ts` -- wrap the transaction body at :210 in `guardTransactionDeadline(transaction, async () => …)`, the shape at `account-deletion.ts:51-52`. `retryable()` (:33) checks only `40P01`/`40001`, so `RequestDeadlineError` already propagates; a test pins that. The guard's own `remaining <= 0` check stops further attempts.
- `src/lib/account-deletion-admin.test.ts` -- uses `tests/support/account-deletion-database.ts`'s fake. Add the deadline cases following `account-creation.test.ts:306-322` (`executed`, `wasRolledBack`).
- `src/lib/account-deletion-core.ts` (new) -- move `AccountDeletionDatabase`, `OwnedTrip`, `TripMember`, `AccountRemoval`, `selectOwnedTrips`, `selectMembers`, `removeAccount`, `compareText`, `pickSuccessor` and `UUID_PATTERN` out of `account-deletion.ts` (:19, :123-270) unchanged. `account-deletion.ts` and `account-deletion-admin.ts` both import from it. Delete `export * from "@/lib/account-deletion-admin"` (:273) and the empty crypto import (:1).
- Importers to repoint: `src/lib/services/admin-users.ts:22` (to `@/lib/account-deletion-admin`), `tests/support/account-deletion-database.ts:6` (to `@/lib/account-deletion-core`). `account-password.ts:16` keeps `deleteOwnAccount` from `account-deletion.ts`.
- `src/lib/account-deletion.test.ts` -- :8 imports `type AccountDeletionDatabase` from `./account-deletion`; repoint it to `./account-deletion-core`. Add one case that `import * as module from "./account-deletion"` exposes no `deleteAccountAsAdmin`/`previewAccountDeletionAsAdmin`, so the cycle-making re-export can't return unnoticed.
- `src/lib/account-deletion-core.test.ts` (new) -- direct cases for `compareText`, `pickSuccessor` ordering and ties, and `UUID_PATTERN` case-insensitivity. `removeAccount`/`select*` stay covered through `account-deletion.test.ts` and `account-deletion-admin.test.ts`.
- `tests/e2e/feature-map.mjs` -- add `src/lib/account-deletion-core.ts` beside `account-deletion.ts` in all three entries (:387, :421, :473).
- `src/lib/services/admin-users.ts` -- :269 `const targetId = targetUserId.toLowerCase()` for the find and the echoed `userId`. :230 becomes `issuePasswordReset(db, adminActor(actor), targetUserId)`.
- `src/lib/services/admin-users.test.ts` -- :488 expectation becomes `(db, { id: "admin-1", sessionVersion: 3 }, "user-2")`, plus a no-`sessionVersion` case. Add an uppercase-id case to the `checkAdminSetupLinkTarget` describe at :493.
- `src/lib/password-reset-issuance.ts` -- :40 signature `(database, caller: { id: string; sessionVersion?: number }, targetUserId, clock = realClock)`, body reads `caller.id`/`caller.sessionVersion`, the same as `setup-link-regeneration.ts:37-43`.
- `src/lib/password-reset-issuance.test.ts` -- ten call sites (:85-165) switch to `{ id: ADMIN, sessionVersion: 2 }`; :125 (stale version) becomes `{ id: ADMIN, sessionVersion: 1 }`. Add a missing-`sessionVersion` case refusing `forbidden`, matching the siblings.
- `src/components/arrivo/app-activity-viewer.tsx` -- :80 add `&& error.code === "forbidden"`. Test: add a case where a 403 with a different code shows the failure state.
- L-1 fixtures: each `forbidden_origin` case becomes the real origin refusal `(403, "forbidden", "Request origin is not allowed.")` and asserts the same outcome as that file's `forbidden` row (the "admin access changed" message and refresh). This pins that the component cannot tell the two apart, as documented.
  - `activity-retention-settings.test.tsx:141`
  - `change-role-dialog.test.tsx:154` (the expected refresh count goes from 0 to 1)
  - `mfa-policy-settings.test.tsx:21` and the `csrf` case at :55
  - `password-policy-settings.test.tsx:28` and the `csrf` case at :382
- `docs/api-v1.md` -- :49 `forbidden` row: add that clients cannot tell an origin refusal from an admin refusal by code, and that a web client that sends `X-Arrivo-Client: web` same-origin never gets the origin refusal. No other doc change (deletion's 503 is already covered by the generic `deadline_exceeded` row at :60 and Deadlines at :90). Check the admin deletion section and add `deadline_exceeded` to its listed 503s if it enumerates them.
- `src/components/arrivo/add-user-dialog.tsx` -- :50 return `error.fields?.username?.[0] ?? error.message ?? "Enter a valid username."`. `add-user-dialog.test.tsx`: a 422 with `fields.username` shows that message, and a 422 without fields shows `error.message`.
- `src/components/arrivo/user-mfa-requirement.test.tsx` -- two cases: the save rejects with 401 `unauthenticated` and with 403 `mfa_enrollment_required`; assert the `next/navigation` mock's `push` got `/sign-in` and `/mfa-enrollment`. Uses the global mock in `vitest.setup.mts`. Test-only; `saveRequirement` already routes through `authRedirectPath`.
- `docs/decisions/adr-api-contracts.md:26` -- Scope line: "API writes through `runTripWrite` and every store that calls `guardTransactionDeadline` directly (the admin and account stores). Server actions run without a deadline."
- `src/lib/api/api-reference.test.ts` -- read the file as bytes, decode with `new TextDecoder("utf-8", { fatal: true })`, and assert no `�`. Mutation-check once by inserting a lone `0xC3` byte in a temp copy (do not commit the damage).
- `_bmad-output/initiative-mobile-api/deferred-work.md` -- append one entry per deferred finding in the file's existing `source_plan / summary / evidence / disposition` shape, `source_plan` pointing at the retro: AV-2 (epic 12), AV-5 and L-3 (epic 14 contract freeze), L-4 (undecided), L-6 (epic 13), L-7, L-9, the `mfa-policy-settings.tsx:121` redirect flash, and the 11.10 push-down checklist (`story-verify-administration-end-to-end-plan.md:131`).

## Tasks & Acceptance

**Execution:**

- [x] Branch: `git switch feature/api-v1 && git pull --ff-only && git switch -c story/11-11-retro-remediation`.
- [x] Tests first (each should fail before its fix): `account-deletion-admin.test.ts` deadline cases (zero budget, budget left, cancelled lock wait is not `Retry`, and no deadline context runs with no `statement_timeout` statement); `account-deletion.test.ts` import repoint and no-re-export case; `admin-users.test.ts` uppercase setup-link id and caller-object reset call; `password-reset-issuance.test.ts` caller-object sites plus the missing-`sessionVersion` case; `app-activity-viewer.test.tsx` non-`forbidden` 403; `add-user-dialog.test.tsx` 422 field message and `error.message` fallback; `user-mfa-requirement.test.tsx` 401 and enrollment redirects (expected to pass immediately; they lock existing behavior in); `api-reference.test.ts` UTF-8 guard.
- [x] AV-4: guard `runAdminDeletion`'s transaction.
- [x] L-2 and L-10: lowercase in `checkAdminSetupLinkTarget`; `issuePasswordReset` caller object; add-user 422 message.
- [x] L-1: viewer `code` match; replace the four fake `forbidden_origin` fixtures; `docs/api-v1.md` forbidden row.
- [x] AV-6: create `account-deletion-core.ts` and its test, move the helpers, drop the re-export and the empty import, repoint the importers, and register the file in `feature-map.mjs`. This is a behavior-neutral move, so commit it on its own.
- [x] AV-7: ADR scope line.
- [x] Action item 2: `deferred-work.md` entries.
- [x] Targeted Vitest run (Verification), then `build-validator` once.
- [x] Record the Build-validator result and set `status: "built"`.
- [ ] Re-run `/bmad-retrospective` on epic 11 to flip the verdict (after merge).

**Acceptance Criteria:**

- Given an admin deletion inside an API request whose deadline has passed, when it runs, then it throws `RequestDeadlineError`, executes no statement and commits nothing.
- Given `src/lib/account-deletion*.ts`, when `grep -n "@/lib/account-deletion\"" src/lib/account-deletion-admin.ts src/lib/account-deletion-core.ts` runs, then it prints nothing (no cycle), and `account-deletion.ts` no longer re-exports the admin module.
- Given an existing pending user and its id in uppercase, when `GET /api/v1/admin/users/:id/setup-link` resolves the target, then the state is `unfinished`, not `missing`.
- Given the admin component tests, when searched with `grep -rn forbidden_origin src`, then there are no matches.
- Given `docs/api-v1.md` with a single invalid UTF-8 byte, when `api-reference.test.ts` runs, then it fails.
- Given `deferred-work.md`, when read, then each deferred retro finding has an entry with a disposition or target epic.
- Given the affected E2E set (`api-admin`, `admin-account-deletion`, `unfinished-account-deletion`, `integrated-recovery-and-deletion`, `password-reset`, `setup-link-regeneration`, `add-user-dialog`, `app-activity`, `mfa-policy`, and whatever else `feature-map.mjs` selects), when run on the production build, then it passes.

## Out of scope (retro action items left for their owners)

- 3: mark 11.1, 11.2 and 11.4-11.10 done through `bmad-ticket` (needs user confirmation), and the merge-time ticket step.
- 4: make review non-optional in `bmad-build` plans.
- 6: `affected-e2e.mjs` merge-base diff on a clean tree. This is a separate script change with its own tests; it can be a follow-up plan.
- 7: process lesson; no code.
- 8: the epic 10 carryover E2E rerun (user-initiated) and the epic 8 schedule-or-drop decision.

## Plan Change Log

- 2026-12-06: the user approved the plan with L-1 kept as 403 `forbidden`, on branch `story/11-11-retro-remediation`.
- L-10: the add-user 422 fallback is the fixed "Enter a valid username." text, not `error.message`. The server's top-level message is the generic "Check the submitted fields.", and the specific reason is in `fields.username`.
- L-1: each component keeps a branch test for "a 403 with another code" using `future_refusal`, a code the API does not send today and is labeled as such, beside the real origin-refusal case. Dropping those tests would leave the `code === "forbidden"` false branch untested.
- AV-6: more importers than the code map listed. The two admin deletion route tests and `admin-users.test.ts` mocked `@/lib/account-deletion` for the admin functions; they now mock `@/lib/account-deletion-admin`. Six E2E files import the type or functions from the new homes. There is no shim. The `pickSuccessor` tests moved from `account-deletion-admin.test.ts` to `account-deletion-core.test.ts`. The core went into all nine feature-map entries that list the admin module.
- AV-7: the ADR line names every service that calls `guardTransactionDeadline` itself (profile, packing templates, sharing, account security, the admin stores), not only the admin stores.
- Item 5: Vite's `?raw` decodes an invalid byte to U+FFFD, so the guard checks the imported string for U+FFFD and names the line. Mutation-checked with a lone 0xB7 byte.

## Review Triage Log

- 2026-12-06 plan-reviewer (scope, architecture, component, accessibility, test). Scope, architecture, component and accessibility passed; there is no new UI, only copy and handler branches in existing components. Test found 1 blocking issue: `account-deletion.ts` was modified with no colocated test edit, though its test imports the moved type. Fixed with the import repoint and a no-re-export case. Warnings fixed: the L-1 fixture wording was vague ("or removed"), so each case now has an exact expected outcome; and the "preview outside an API request" matrix row had no test, so a no-deadline case was added.

## Design Notes

Commit order: (1) tests + AV-4 deadline guard; (2) L-2 + L-10 store/service changes; (3) L-1 viewer, fixtures and docs row; (4) AV-6 behavior-neutral module move plus the feature-map registration; (5) docs: ADR line, UTF-8 guard, deferred-work. The retro and the three approved ADRs go in a separate docs commit only if the user wants them on this branch.

The deadline guard wraps each attempt, not the loop. Each attempt is its own transaction and needs its own `statement_timeout`, and a spent budget then ends the loop at the next attempt's entry check.

No new E2E. A spent deadline cannot be forced on the production build without a test hook, and the 11.9 siblings rely on unit coverage for the same guard. The other changes are covered by the existing admin features, which the affected run selects.

## Verification

**Commands:**

- `npx vitest run src/lib/account-deletion src/lib/services/admin-users.test.ts src/lib/password-reset-issuance.test.ts src/components/arrivo/app-activity-viewer.test.tsx src/components/arrivo/add-user-dialog.test.tsx src/components/arrivo/user-mfa-requirement.test.tsx src/components/arrivo/activity-retention-settings.test.tsx src/components/arrivo/change-role-dialog.test.tsx src/components/arrivo/mfa-policy-settings.test.tsx src/components/arrivo/password-policy-settings.test.tsx src/lib/api "src/app/api/v1/admin" scripts/feature-map.test.mjs` -- expected: pass
- `grep -rn "forbidden_origin" src` -- expected: no output
- `build-validator` -- expected: lint, TypeScript, build, coverage, affected E2E pass

**Build-validator result:** lint PASS, tsc PASS, build PASS, coverage PASS (582 files, 9359 tests; lines 98.54%, branches 95.08%, functions 98.04%), affected E2E PASS (204 scenarios). E2E ran explicitly on the branch-wide set (16 features from `git diff feature/api-v1...HEAD` through `feature-map.mjs`), because tree detection saw only untracked docs and selected none (retro P-4). Branch `story/11-11-retro-remediation`, PR base `feature/api-v1`, not yet pushed.
