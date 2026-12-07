---
epic: epic-admin-api
date: 2026-12-06
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospective: Administration through the API (epic 11)

## Epic summary

Epic `epic-admin-api` (11), initiative `initiative-mobile-api`, covers R5 and R7. Selected by the user from the offer (the only finished epic without a retrospective). No going-in concerns were raised.

| Ref | Title | status / state | PR | Range (baseline → next baseline) | Commits | Files | +/− |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 11.1 | Refresh overview metrics through the API | built / review | #651 | `18db559f..a85ac975` | 7 | 43 | +802 / −318 |
| 11.2 | Delete an account as admin through the API | built / review | #652 | `a85ac975..452141e5` | 5 | 23 | +1165 / −394 |
| 11.3 | Manage security policies through the API | done / done | #653 | `452141e5..56378546` | 5 | 23 | +1189 / −253 |
| 11.4 | Read activity and set retention through the API | built / review | #654 | `56378546..c2fca0c1` | 2 | 28 | +1022 / −354 |
| 11.5 | Record MFA changes in the activity feed | built / review | #655 | `c2fca0c1..dd1e7497` | 3 | 10 | +212 / −20 |
| 11.6 | Add a user through the API | built / review | #656 | `dd1e7497..e44ba736` | 4 | 25 | +946 / −274 |
| 11.7 | Change a user's role and MFA requirement through the API | built / review | #657 | `e44ba736..b3274f5f` | 5 | 23 | +840 / −300 |
| 11.8 | Issue password resets and setup links through the API | built / review | #658 | `b3274f5f..5d8dbddb` | 5 | 22 | +1190 / −381 |
| 11.9 | Refactor sweep | built / review | #659 | `5d8dbddb..d450eac8` | 15 | 79 | +8154 / −6556 |
| 11.10 | Verify administration end to end | built / review | #660 | `d450eac8..10882ee4` (inferred: last plan, cut at its own merge, HEAD) | 4 | 5 | +417 / −0 |

Whole epic: `18db559f..10882ee4`, 55 commits (10 merges, all measured), 183 files, +15,937 / −8,850. Each story landed as one PR merged into `feature/api-v1`, in build order, so the per-plan ranges do not overlap. Counts come from `git_evidence.py` (non-merge commits only).

- `pending_tickets`: empty, so every ticket is finished.
- Still at `built` (finished by the build, never marked done): 11.1, 11.2, 11.4–11.10. Only 11.3 is `done` (11.9 marked it, `story-refactor-sweep-plan.md:137`).

**Evidence inventory**

- Available: the epic file with a declared Done when; `tickets.toml`; all ten plans (none pulled into a story file; `story_file` is null for every ticket); per-range `git_evidence.py` output; `deferred-work.md`; the epic 10 retrospective; `docs/decisions/`; and the current tree.
- Missing: **session logs**. No conversation records were captured for the epic's tickets, so the process-lesson analysis rests on the plans' Review Triage Logs and Verification sections alone, not on what the sessions tried and abandoned.
- Initiative architecture and PRD: the initiative folder has no `architecture-*/` or `prd-*/`. The epic's source is `docs/plans/mobile-api.md`, which is used as the context instead.

## Findings

Every finding below was checked against the current tree at `10882ee4`. Lens findings came from sub-agents and were re-verified before routing; the ones that did not hold up were dropped (listed at the end). Dispositions: **fix now** (an action item), **defer** (a `deferred-work.md` entry), **accept** (a recorded deviation).

### Aggregate views

**AV-1. The same defect classes were re-fixed story by story, because each story built only from its own plan.** 11.2's review patched an unhandled 401 in the dialog, status-only error matching and an unprotected `revalidatePath` (`story-delete-an-account-as-admin-through-the-api-plan.md:197-201`). 11.3's review found the same 401 and status problems again (`story-manage-security-policies-through-the-api-plan.md:322`). 11.9 then had to fix four more components, five stores missing the session-version recheck, six transactions without the deadline guard and five unprotected `revalidatePath` calls (`story-refactor-sweep-plan.md:22,61-66`; commits `50acb57a`, `3388e9ee`, `5a1e0ee2`). The sibling sweep worked as a backstop, but every story from 11.3 to 11.8 shipped the old pattern first. *Instance:* accept (resolved in 11.9, apart from AV-2 and L-1). *Prevention:* when a review patches a pattern, add it to the epic file's Notes as a convention later stories must follow; better, give it a shared helper (AV-2).

**AV-2. Duplication map: every admin component maps `ApiClientError` by hand.** Ten components each carry their own `instanceof ApiClientError` / `authRedirectPath` / code-to-message mapping: `delete-account-dialog`, `password-policy-settings`, `activity-retention-settings`, `app-activity-viewer`, `change-role-dialog`, `add-user-dialog`, `reset-password-dialog`, `regenerate-setup-link-dialog`, `refreshable-metric` and `mfa-policy-settings` (grep counts at `10882ee4`). Two services each wrote their own revalidate-and-log helper: `admin-security.ts:34` `revalidateAfterSave` and `admin-users.ts:38` `revalidateUsers`. This duplication is why AV-1 needed a sweep: there was no single place to fix. *Instance:* defer to epic 12 (web API cleanup). *Prevention:* one `adminErrorMessage(error, copy)` / `handleApiFailure` helper in `src/lib/api/client` and one `revalidateSafely(paths)` in services.

**AV-3. God-class / size growth: contained.** Largest net source growth: `admin-users.ts` +275 (now 275 lines), `account-deletion-admin.ts` +254 (moved out of `account-deletion.ts`), `account-mfa.ts` +253 (moved out of `account-security.ts`) and `contract/admin.ts` +198 (`git_evidence.py`, `ev-all.json`). 11.9 split the three files flagged as oversized: `account-deletion.ts` from 506 to 273 lines, `account-security.ts` from 456 lines to a barrel, and `api.feature` from 3,086 lines to a 157-line cross-cutting file plus per-domain files. It also split `api-admin.steps.ts` (691 lines) and recorded a table of size candidates (`story-refactor-sweep-plan.md:150-159`). Watch: `docs/api-v1.md` is at 1,443 lines against its own 1,500 trigger, and `tests/e2e/feature-map.mjs` is at 1,741 (logged, not split). *Instance:* accept. *Prevention:* none needed; the "oversized-file check" in the sweep ticket worked.

**AV-4. Pattern divergence: one store left out of 11.9's deadline sweep.** `runAdminDeletion` opens `database.transaction` without `guardTransactionDeadline` (`src/lib/account-deletion-admin.ts:210`), and it can retry up to `MAX_LOCK_ATTEMPTS` transactions. Its sibling `deleteOwnAccount` is guarded (`account-deletion.ts:51-52`), and so is every other admin store after `50acb57a`. 11.9's matrix promised "Any of the six stores … 503 `deadline_exceeded`", but its Code Map listed six stores and left out deletion, the most destructive one (`story-refactor-sweep-plan.md:62`). As a result, an admin delete stuck on a lock wait can commit after the client's 30-second timeout, and the admin is told it could not be confirmed. Found independently by the adversarial and edge-case lenses. *Instance:* **fix now**. *Prevention:* the sweep listed siblings by hand. A source-scan invariant ("every `database.transaction` reached from an `/api/v1` route goes through `guardTransactionDeadline` or `runTripWrite`") would find them mechanically, the way `admin-routes-invariant.test.ts` does for the admin guard.

**AV-5. Pattern divergence: one condition, two answers.** When the app is not set up (`!scope.appLocked`), the security and retention stores return `forbidden`, giving 403 (`password-policy-store.ts:97`, `activity-retention.ts:53`, `mfa-policy.ts:58,64`). The user stores return `AppUnavailable`, giving 503 `app_unavailable` (`account-creation.ts:67`). That contradicts `AdminUnavailableError`'s role as the shared admin failure from 11.2. The split falls on the boundary between 11.3/11.4 and 11.2/11.6-11.8. The condition is near-impossible on a running instance (the app row is created at setup). *Instance:* defer (contract change: a new answer on three endpoints; take it with epic 14's contract freeze). *Prevention:* covered by AV-1.

**AV-6. Architecture delta: one import cycle introduced by the split.** `account-deletion.ts:273` re-exports `@/lib/account-deletion-admin`, and that module imports `UUID_PATTERN`, `removeAccount`, `selectMembers` and other helpers back from `account-deletion.ts`. It works only because the bindings are read inside functions. The same split also left an empty `import {} from "node:crypto";` at `account-deletion.ts:1` (commit `c9407395`). No layering violations were found otherwise: components reach the server only through `api()`, services stay in `src/lib/services`, and all 13 admin routes go through `apiRoute` with `admin: true`. *Instance:* fix now, folded into the small polish story (move the shared helpers to an `account-deletion-core.ts` and drop the empty import). *Prevention:* a barrel split should move shared helpers into a leaf module, not import back from the barrel.

**AV-7. Spec-to-implementation reconciliation.**
- Done when 1, "admin operations and overview metric reads use /api/v1": met. No `actions.ts` or `"use server"` remains under `src/app/(app)/admin`. `admin-routes-invariant.test.ts` (`879a8ca9`) fails on either. 13 route files exist, all with `admin: true`.
- Done when 2, "non-admin 403, pages keep concealment": met. There is a contract-enumerated 403 sweep plus a `/admin` 404 scenario (`api-admin.feature`, `e9b9b136`), each mutation-checked (`story-verify-administration-end-to-end-plan.md:122-129`).
- Done when 3, "replaced ADR linked": met. `adr-api-overview-metrics.md:5` supersedes and links the per-metric ADR, which links back at its `:3`.
- **Spec drift:** `docs/decisions/adr-api-contracts.md:26` still says the request deadline covers "API writes through `runTripWrite`, which is every v1 write today". Since `50acb57a`, the admin stores (and account-security before them) call `guardTransactionDeadline` directly. *Instance:* fix now (spec reconciliation: the ADR scope line). *Prevention:* none beyond the action.
- **Accepted deviation:** the epic file's Notes say the `account-security.ts` duplication (A2) "stays with epic 12". 11.9 did it at the user's decision (`story-refactor-sweep-plan.md:27`, commits `2e9bbd70`, `e619bea1`), and `deferred-work.md` records it as completed. Epic 12 should not plan it again.
- **Accepted deviation:** last-admin 409 and 503 deletion paths stay on route tests, not E2E: the E2E database always has the baseline admin (`deferred-work.md`, 11.2 entry completed 2026-12-06).

### Diff-scope review (bmad-review: adversarial, edge-case-hunter, verification-gap)

The diff was staged as `src/**` production source for `18db559f..10882ee4` (5,345 lines), with the unit-test diff given to the verification-gap lens. All three lenses ran as independent sub-agents. Where lenses overlap, that is noted.

- **L-1. The tests prove a code that never occurs (verification-gap; the adversarial lens raised the same issue for the activity viewer).** The "another 403 is not lost admin access" tests feed in `forbidden_origin` (`activity-retention-settings.test.tsx:141`, `change-role-dialog.test.tsx:154`, `mfa-policy-settings.test.tsx:21`, `password-policy-settings.test.tsx:28,382`). The origin/CSRF refusal actually answers 403 `forbidden` (`src/lib/api/csrf.ts:21,27`), the same code as `AdminForbiddenError`. In production, an origin refusal (a proxy stripping `Origin` or `X-Arrivo-Client`) therefore shows "admin access changed / required", and `app-activity-viewer.tsx:80` treats any 403 as lost access. *Instance:* fix now: give the origin refusal its own code (contract change, documented in `docs/api-v1.md`), or at minimum make the fixtures use the real wire shape. *Prevention:* test fixtures for error codes should come from the server's error constructors, not string literals.
- **L-2. Setup-link target lookup is case-sensitive (adversarial, edge-case).** `checkAdminSetupLinkTarget` compares `user.id === targetUserId` without lowercasing (`admin-users.ts:269`). The route param is `z.uuid()` (`contract/admin.ts:44`), which accepts uppercase. Every write path lowercases. As a result, a native client sending an uppercase UUID sees an existing account as `missing`. *Instance:* fix now (one line plus a test). *Prevention:* normalize ids at the contract (a `z.uuid().transform(toLowerCase)` shared param).
- **L-3. A deleted target reads as lost admin access (adversarial).** `saveMfaPolicy` with a `targetUserId` that no longer exists cannot lock the row and returns `forbidden` (`mfa-policy.ts:61-67`). That surfaces as 403 "Your admin access changed" on the per-user MFA switch. 11.7's plan documented it as a residual: "unknown MFA target answers 403" (`story-change-a-user-s-role-and-mfa-requirement-through-the-api-plan.md`, Auto Run Result). Role change answers 404 for the same case. *Instance:* defer (a contract change, with the same reasoning as AV-5). *Prevention:* covered by AV-1.
- **L-4. The admin guard runs before the rate limit (adversarial, edge-case).** `route.ts:101-102`: `requireApiAdmin`, a database read, runs before `assertWithinRateLimit`, so a signed-in non-admin's refused calls never use up their budget. This was a plan decision ("check after origin check, before rate limit", `story-refresh-overview-metrics-through-the-api-plan.md:49`), and it is tested (`route.test.ts:464`), but no reason is recorded. *Instance:* defer to a decision: swapping the order is one line, but changes what a member's 403 costs them. *Prevention:* record the reason with a decision like this.
- **L-5. Read-only admin GETs rely only on the route guard (adversarial).** `requireApiAdmin` checks `role === admin` only (`auth.ts` → `isAppAdmin`). The three read-only GETs (overview, availability, setup-link state) have no under-lock recheck, while the writes now also check `session_version` (11.9). The session itself is still validated by `requireApiUser`, so this is a difference in strictness between layers, not a bypass. *Instance:* accept. *Prevention:* none.
- **L-6. Error after a committed self-deletion (edge-case).** If `endApiSession` throws after the commit, the route returns 500. `isLost` is false for a 500, so the dialog says "Couldn't delete the account. Try again." for an account that is already gone. 11.2 wrapped effects failures (`plan:200`), but the session end is deliberately left throwing (epic 10 disposition, `deferred-work.md`). *Instance:* defer to epic 13 (unified sessions reworks session ending), as with F4.
- **L-7. Activity deep links can 422 on the next page (adversarial, edge-case).** `admin/activity/page.tsx` keeps unreadable `from`/`to` and an unchecked `actor` for the first render. The `getActivity` contract rejects them (`contract/admin.ts:166,175`), so the next filter change or page shows the generic failure state. 11.4's review partly handled this ("Normalize tolerated inputs … invalid actor and unreadable date filters remain invalid by contract", plan Review Triage Log). *Instance:* defer (low; recoverable by editing the URL).
- **L-8. Untested caller path (verification-gap).** `UserMfaRequirement`'s sign-in callback (`user-mfa-requirement.tsx:25`) is never exercised. The 401 and enrollment redirects are tested only through `MfaPolicySettings`. *Instance:* fix now, in the polish story (two component cases).
- **L-9. The under-lock recheck is proven only against in-memory fakes (verification-gap).** The fakes return whole rows for any select (`account-creation.test.ts:52-80`). No real-database test calls the five 11.9 stores with a mismatched `session_version`; only the deletion stores have one (`admin-account-deletion-fixture.ts`). The risk is narrow: a missing alias fails closed and the happy paths catch it. *Instance:* defer (one real-database mismatch case in an existing fixture). *Prevention:* when a store gains a security check, at least one real-database case should exercise it.
- **L-10. Minor contract/UI polish (adversarial).**
  - `add-user-dialog.tsx:50` replaces the server's specific username 422 message with "Enter a valid username."
  - `issuePasswordReset` keeps a positional `(actorUserId, targetUserId, sessionVersion)` signature, unlike the `caller` object every other store took in 11.9 (`admin-users.ts:230`).
  - On redirect, `mfa-policy-settings.tsx:121-123` returns `unavailable`, which briefly flashes an error.

  *Instance:* fix now, in the polish story (the first two); the third is defer.

Dropped after re-checking:
- `checkUsernameAvailable` exact-case compare (adversarial #10): usernames are stored lowercased (`src/db/schema.ts:51`, `account-creation.ts:57`), so the case gap needs a pre-normalization legacy row. Logged as accept, not a finding.
- The "deletion `holdsNewerPreview` skips revalidation" claim (adversarial #15): the double read is 11.2's documented design (`plan:212`). It produced no defect.

### Process (from plans; no session logs)

- **P-1. Two stories ran no review, including the biggest one.** 11.1, the high-risk tracer that added the admin guard and changed `ApiError` for every caller, has `review: ""` and `lenses_ran: []` and an empty Review Triage Log (`story-refresh-overview-metrics-through-the-api-plan.md:12-14,86`). 11.9, at +8,154/−6,556 across 79 files with behavior changes in seven stores, is the same (`story-refactor-sweep-plan.md:11-14`). AV-4 and AV-6 are exactly what a review of 11.9 would have caught. This happened even though the team override sets `review = "auto"` (`_bmad/custom/bmad-build.toml`). *Prevention:* a plan cannot be marked `built` with an empty `lenses_ran` unless it records why.
- **P-2. 11.6-11.8 used a pinned "quick" review on full-route medium-risk stories** (`review_source: "pinned"` in all three), overriding `auto`. The quick passes still caught real defects (encoding, an E2E race in 11.8). Who pinned it is not recorded. *Prevention:* record the reason when pinning.
- **P-3. Three stories corrupted `docs/api-v1.md` encoding:** U+FFFD in 11.3 (`plan:320`) and lone 0xB7 bytes in 11.6 and 11.8 (Review Triage Logs). Each was caught only by review. The file is clean now (decodes as UTF-8, 0 U+FFFD at `10882ee4`), but no test guards it. *Prevention:* `api-reference.test.ts` asserts the file decodes as strict UTF-8 with no U+FFFD.
- **P-4. Affected-E2E selection under-selects on a committed branch.** 11.1 and 11.9 both found `test:e2e:affected` saw a clean tree and selected only the last commit, so they ran E2E by tag by hand (`story-refresh-overview…-plan.md:102`, `story-refactor-sweep-plan.md:170`). *Prevention:* let `affected-e2e.mjs` diff against the merge base with the base branch when the tree is clean.
- **P-5. 11.8's validator ran before its review patches,** which included an E2E step change. Only lint and tsc were re-run (`story-issue-password-resets-…-plan.md`, Build-validator result). This repeats epic 10's P3/P4 lesson; see follow-through item 6.
- **P-6. 11.4 shipped as a single 28-file commit** (`7bbdeafd`: service, UI, E2E and docs), against AGENTS.md's split-by-concern rule. Its plan also omits the Design Notes and PR record the other plans carry. *Prevention:* none beyond the existing rule.
- **P-7. Nine of ten tickets were never marked done** (11.1, 11.2, 11.4-11.10 at `built/review`, all merged). This is the third epic in a row (see follow-through item 1).

### Re-run: review of the remediation (`10882ee4..fb0f4ca7`, PR #661)

Same day, resumed after PR #661 merged into `feature/api-v1`. All of action item 1 landed and was re-checked in the tree: the admin deletion transaction is guarded (`account-deletion-admin.ts:212-213`), no `forbidden_origin` remains under `src/`, the deletion import cycle and empty import are gone, the setup-link target is lowercased (`admin-users.ts:270`), and the ADR scope line is rewritten. L-1 kept one 403 code, by the user's approval of the remediation plan. The remediation plan records `lenses_ran: []` (plan-reviewer only), so its diff got the three code lenses here. Findings verified against the tree:

Fixed on `story/11-12-retro-follow-up`:
- **R-1.** `swapImage` (avatar upload and removal) ran its transaction without `guardTransactionDeadline` (`profile-avatar.ts`), while the new ADR scope line and `docs/api-v1.md` Deadlines said such writes are covered. Predates epic 11. Guarded, with three tests.
- **R-2.** `@feat:api-admin` did not map `account-deletion-admin.ts` or `account-deletion-core.ts`, so an edit to either skipped the API deletion scenarios (`feature-map.mjs`). Mapped, with a test.
- **R-3.** The deletion preview can now answer 503 `deadline_exceeded` but its reference section did not say so, and the error row spoke only of writes (`docs/api-v1.md`).
- **R-4.** `docs/api-v1.md` said a correct web client never gets the origin refusal; `csrf.ts` refuses it when the address check fails without `Sec-Fetch-Site`.
- **R-5.** The session-version ADR said all read-only admin GETs rely on the route guard, though the deletion preview rechecks under the lock; the fingerprint ADR still pointed at `account-deletion.ts`.

Deferred, logged in `deferred-work.md`: weak deadline tests for admin deletion; the export-list boundary test and `pickSuccessor` placement; duplicated `UUID_PATTERN` and retry checks; the encoding guard covering only the API reference.

## Behavior verification

- `npx vitest run` over the admin services, the 13 admin route tests, `admin-routes-invariant.test.ts` and the seven admin stores: **426 passed** at `10882ee4`.
- `node scripts/run-e2e.mjs --server=kill --grep=@feat:api-admin` on the production build: **32 passed** (54.1 s). This includes 11.10's combined admin flow (overview, add, role, MFA requirement, reset, setup link, both policies, activity and retention, self-deletion with reload) and the contract-enumerated member 403 sweep.
- Not exercised here: the UI-level admin features (`admin-overview`, `admin-account-deletion`, `app-users`, `password-policy`, `mfa-policy`, `app-activity`, `activity-retention`, `add-user-dialog`, `password-reset`, `setup-link-regeneration`). Their last recorded runs are in the plans (11.9: 167 of 168, then fixed; 11.10: affected PASS). The deadline path for admin deletion (AV-4) is untested by construction.

Re-run:
- Targeted Vitest at `fb0f4ca7`: 4,274 passed. Admin E2E on the production build: 154 passed.
- `build-validator` on `story/11-12-retro-follow-up`: lint, TypeScript and build passed; coverage 9,363 tests passed (lines 98.57%, branches 95.09%, functions 98.05%); affected E2E (`api-admin`, `api-profile`, `profile`) 74 passed.

## Previous-retro follow-through

From `epic-account-security-api-retrospective.md`, Action items 1-6:

1. **Process owner: mark 10.1-10.8 done.** Landed: `6accdbfd` (#646), `2a9353c3` (#649). The recurrence fix ("mark done when the PR merges" in `bmad-build` or the PR template) has **no evidence**: `_bmad/custom/bmad-build.toml` has no such step, and epic 11 repeated the gap (P-7).
2. **Developer: account security API polish (F1, F8, F3, F5, F9, A5).** Landed in PR #647 (`a74bfa0e`):
   - F1/F8: `3acb264a`.
   - F3: `06f72e4b`.
   - F5: `88235106`.
   - F9: `54e774c2`.
   - A5: `0e961081`; the stores appear in `feature-map.mjs` (`auth-throttle.ts:77`, `mfa-store.ts:80`, `trusted-devices.ts:81`).
3. **Developer: deferred-work entries (F7, A2, A4/F2, F4, F6).** Landed: each is in `deferred-work.md`.
   - F7: completed on `chore/close-epic-10-final`.
   - A2, security part: completed in #648.
   - A2, cleanup part: completed by 11.9.
   - A4: completed by 11.1 (`6ecefaeb`).
   - F4: deferred to epic 13.
   - F6: deferred to epic 12.
   - The `requireJsonBody` default decision (F2) has an entry at `deferred-work.md:607`.
4. **Developer: rerun the trip-notes, trip-sharing and trip-tabs E2E.** **No evidence found**: no commit or plan records the rerun.
5. **Process owner: decide on epic 8's carried items.** **No evidence found**: no drop or schedule decision in `initiative-mobile-api.md`, and the `deferred-work.md:503-508` entries are unchanged. This is now the fourth retro to carry them.
6. **Process lesson: Verification is incomplete while an E2E failure is un-rerun or the build predates the last patch.** Landed partly: `_bmad/custom/bmad-build.toml` `persistent_facts` now requires the Build-validator result and a Pending field, and 11.9 used Pending. The "build predates the last patch" half is not enforced: 11.8 repeated it (P-5).

## Action items

These are proposals. Nothing here has been applied, except the three ADRs the user approved (see Decision records).

1. **Developer: one "admin API polish" story (fix-now findings).** This is the work that clears the rejected verdict.
   - AV-4: wrap `runAdminDeletion`'s transaction in `guardTransactionDeadline` (`account-deletion-admin.ts:210`) and stop retrying a lock attempt once `remainingRequestMs()` is spent. Test first, in `account-deletion-admin.test.ts`: a zero budget throws `RequestDeadlineError` without taking a lock, as the other seven stores' tests do.
   - L-1: give the origin/CSRF refusal its own 403 code in `csrf.ts` (documented in the `docs/api-v1.md` error table), so `forbidden` means only "not an admin". Change the five component fixtures from `forbidden_origin` to the real codes, and match `app-activity-viewer.tsx:80` on `code`. (Alternative if a new code is unwanted: keep `forbidden`, fix the fixtures to the real wire shape, and accept the ambiguity in writing.)
   - L-2: lowercase `targetUserId` in `checkAdminSetupLinkTarget` (`admin-users.ts:269`), with an uppercase-UUID test.
   - AV-6: move the shared deletion helpers into `account-deletion-core.ts` to break the import cycle, and drop `import {} from "node:crypto"` (`account-deletion.ts:1`).
   - L-8: add 401 and `mfa_enrollment_required` cases to `user-mfa-requirement.test.tsx`.
   - L-10: show the server's username 422 message in `add-user-dialog.tsx:50`, and give `issuePasswordReset` the `{ id, sessionVersion }` caller shape.
   - AV-7 spec reconciliation: correct the scope line in `docs/decisions/adr-api-contracts.md:26`. The deadline covers `runTripWrite` and every store that calls `guardTransactionDeadline`, not "every v1 write through `runTripWrite`".
2. **Developer: `deferred-work.md` entries** (deferred findings, each with its source above):
   - AV-2: shared admin `ApiClientError` mapping and a single safe-revalidate helper (epic 12).
   - AV-5 and L-3: `app_unavailable` instead of 403 for an unready app, and 409/404 instead of 403 for a missing MFA target (epic 14 contract freeze).
   - L-4: decide the guard/rate-limit order.
   - L-6: a dialog message after a committed self-deletion whose session end fails (epic 13).
   - L-7: activity deep links that fail the contract.
   - L-9: one real-database `session_version` mismatch case for the 11.9 stores.
   - The `mfa-policy-settings.tsx:121` redirect flash.
   - The 11.10 push-down checklist (remove scenarios 2, 8, 9, 14, 17, 18, 23, 27 and 28 once the sweep is green; `story-verify-administration-end-to-end-plan.md:131`), which has no owner yet.
3. **Process owner: mark 11.1, 11.2 and 11.4-11.10 done** through `bmad-ticket` once the user confirms (P-7). For the third epic running, add "mark the ticket done when its PR merges" to `bmad-build`'s finish step (`_bmad/custom/bmad-build.toml`) or the PR template.
4. **Process owner: make review non-optional (P-1, P-2).** A plan is not `built` while `lenses_ran` is empty unless it records why, and a pinned `review` records its reason. Consider a retro-time review of 11.9's full diff if the polish story does not cover it.
5. **Developer: guard `docs/api-v1.md` encoding (P-3).** Have `api-reference.test.ts` fail when the file does not decode as strict UTF-8 or contains U+FFFD.
6. **Developer: affected-E2E on committed branches (P-4).** When the tree is clean, have `scripts/affected-e2e.mjs` diff against the merge base with the base branch (here `feature/api-v1`), not just the last commit. Update `scripts/affected-e2e` tests to match.
7. **Process lesson (AV-1, AV-4), owner: process owner.** When a review patches a pattern, add the convention to the epic file's Notes for the stories that follow. Prefer a mechanical invariant over a hand-listed sibling sweep (for example, a source scan that every `/api/v1` transaction is deadline-guarded).
8. **Carried from epic 10 (follow-through 4, 5):** rerun the trip-notes, trip-sharing and trip-tabs E2E, and record a schedule-or-drop decision for epic 8's items in `initiative-mobile-api.md`. Epic 8's items are now on their fourth retro.

**After the re-run.** Item 1 landed (#661), item 2 landed (eight `deferred-work.md` entries), item 5 landed (`4f741b8e`). Still open:
- Item 3: 11.1, 11.2 and 11.4-11.10 are still `built`; no merge-time step was added.
- Item 4: no change to `bmad-build.toml`, and the remediation plan itself reached `built` with `lenses_ran: []`.
- Item 6: `affected-e2e.mjs` is unchanged, and the remediation had to select E2E by hand again.
- Item 7: no convention added; R-1 is the same defect class as AV-4, so the source-scan invariant is still worth building.
- Item 8: no evidence found.
- New: **Developer:** commit, push and open the PR for `story/11-12-retro-follow-up` into `feature/api-v1`.

## Decision records

The user approved all three proposals on 2026-12-06, and each was written to `docs/decisions/`. None was covered by an existing ADR. The idempotency extension for secret-link responses is already in `adr-account-security-endpoints-refuse-idempotency-key.md:7`, the MFA activity events follow `adr-activity-recording-is-post-response-best-effort-without-retry.md`, and the overview supersession is in `adr-api-overview-metrics.md`.

1. **The admin API answers 403 while `/admin` pages stay concealed, using one `apiRoute` `admin: true` guard plus store rechecks under the lock.** Epic Decision 2026-12-04, plan 11.1, `7d93a08c`. Written: `docs/decisions/adr-admin-api-answers-403-while-admin-pages-stay-concealed.md`. The ADR states that neither the epic nor the plan gives a reason for the 403/404 split or for the guard running before the rate limit.
2. **Admin deletion answers one 409 `stale` for a missing or changed target, with no 404 and no preview in the body.** Epic Decision 2026-12-04, plan 11.2, `00fc20e9`. Written: `docs/decisions/adr-admin-deletion-answers-one-stale-conflict-for-missing-or-changed-targets.md`.
3. **Admin stores recheck `session_version` under the lock.** Plan 11.9, `50acb57a`, `3388e9ee`. Written: `docs/decisions/adr-admin-stores-recheck-session-version-under-the-lock.md`.

The ADRs are not committed; committing them is the user's call.

**Re-run.** One more decision passed the test and the user approved it: origin refusals share the 403 `forbidden` code (remediation plan, L-1; `835591bb`). Written: `docs/decisions/adr-origin-refusals-share-the-forbidden-code.md`.

## Acceptance verdict

**accepted-with-open-items**, criteria **declared**, by human decision.

- All three Done-when criteria are met (AV-7), every ticket is finished, and the fix-now set landed in PR #661.
- First pass, 2026-12-06: machine verdict accepted-with-open-items, overridden by the user to **rejected** until fixed.
- Re-run, 2026-12-06: asked for a verdict with R-1 to R-5 open, the user chose to fix them so the epic can be accepted. They are fixed and validated on `story/11-12-retro-follow-up`, which is not yet merged.
- Open items: the deferred findings in `deferred-work.md` and action items 3, 4, 6, 7 and 8.

## Open questions

- L-4: should the admin guard run after the rate limit? Neither the plan nor the code records why it runs first, and the answer decides whether a member's refused admin probes count against their budget.
- P-2: who pinned `review = "quick"` for 11.6-11.8, and why? Session logs would answer this; none were captured.
- Should 11.9's full diff get a retroactive review (P-1), or is this retro's three-lens pass over `src/**` enough?
