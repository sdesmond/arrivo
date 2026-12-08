---
epic: epic-web-api-cleanup
date: 2026-12-07
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospective: Complete the web API migration (epic 12)

## Epic summary

Epic `epic-web-api-cleanup` (12), initiative `initiative-mobile-api`, covers R6 and R7. Chosen without asking: it was the only epic with no retrospective. No going-in concerns were given.

| Ref | Title | status / state | PR | Range | Commits | Files | +/− |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 12.1 | Read the account menu's admin role through /api/v1 | built / review | #664 | `f16033ff..2306a4d1` | 3 | 15 | +261 / −75 |
| 12.2 | Read the update notice through /api/v1 | built / review | #665 | `2306a4d1..b3677301` | 4 | 13 | +273 / −75 |
| 12.3 | Restrict use-server, enforce v1 route coverage | built / review | #666 | `b3677301..51e7ec74` | 4 | 7 | +176 / −54 |
| 12.4 | Retire non-auth server-action waits | built / review | #667 | `51e7ec74..c10f14d7` | 4 | 10 | +177 / −59 |
| 12.6 | Share admin helpers, rename the write-lock module | built / review | #668 | `c10f14d7..d37ebaf5` | 5 | 102 | +853 / −571 |
| 12.5 | Rewrite AGENTS.md for API conventions | built / review | #669 | `d37ebaf5..d90dcc5e` | 5 | 18 | +93 / −34 |
| 12.7 | Refactor sweep | built / review | #670 | `d90dcc5e..03a0dcab` | 4 | 10 | +1442 / −1287 |
| 12.8 | Verify the web migration end to end | built / review | #671 | `03a0dcab..c6ab9e50` (inferred: last plan, to HEAD) | 4 | 2 | +68 / −2 |

Whole epic: `f16033ff..c6ab9e50`, 33 commits (8 merges, all measured), 160 files, +3,343 / −2,157. Counts come from `git_evidence.py` (non-merge commits). The `+/−` of a row counts that range only.

- `pending_tickets`: empty.
- Still at `built`: all eight.
- Available: epic file with Done when, `tickets.toml`, eight plans, `deferred-work.md`, epic 11 retrospective, the tree.
- Missing: **session logs**, so process findings rest on the plans alone. No `architecture-*/` or `prd-*/`; `docs/plans/mobile-api.md` is the context.

## Findings

Dispositions: **fix now** (action item), **defer**, **accept**. Lens findings came from sub-agents and were re-checked in the tree unless noted.

### Aggregate views

- **AV-1. Architecture delta: clean.** Two legacy routes removed, two v1 routes added, no new migration or environment variable (`story-verify-the-web-migration-end-to-end-plan.md`, audit table). `account-deletion-cycle.test.ts` now guards the deletion modules. The only known cycle left is `storage-adapter` ↔ `local-filesystem-adapter`, predating the epic (12.6 Design Notes). *accept.*
- **AV-2. Duplication: the safe-revalidate helper covers admin services only.** `revalidateSafely` exists, but bare post-commit `revalidatePath` calls remain in `account-password`, `companions`, `packing-templates`, `packing-template-items`, `profile`, `profile-avatar`, `profile-lists`, `sharing`, `trip-write-effects` and `trips`. The `deferred-work.md` entry names only three of these. At `account-password.ts:85` the call follows a committed account deletion. A throw would answer 500; no such failure has been observed. *defer: `revalidatePath` throws only outside a request and has never failed in a route; widen the entry.*
- **AV-3. Duplication: three hand-written SQLSTATE cause walks remain** (`idempotency.ts` `isLockTimeout`, `request-deadline.ts` `isStatementCanceled`, `error-utils.ts` `isUniqueViolation`), with depths 3, 3 and 1 against `hasSqlState`'s 5. 12.6 scoped itself to the retryable walk and rejected this (`[false]` row). *fix now.*
- **AV-4. Size growth: contained.** The one file over 2,000 lines (`day-planning.steps.ts`) was split in 12.7. `tests/e2e/feature-map.mjs` is at 1,819 and `docs/api-v1.md` at 1,460, against a 1,500 trigger. *accept; watch both.*
- **AV-5. Spec reconciliation.**
  - Done when 1: met. `"use server"` appears only in the four auth `actions.ts` files; the one client `fetch` is `src/lib/api/client.ts`.
  - Accepted deviation: `EventSource` streams and `/api/storage/` files stay outside v1, confirmed by the user (12.8 audit), logged for phase 6b.
  - Done when 2 and 3: met (12.8 audit; guard tests re-run below).
  - **Spec drift:** `docs/decisions/adr-api-contracts.md:35` still says upload messages are unchanged "for the server actions that still call them"; only auth actions remain. *fix now.*

### Diff-scope review (adversarial, edge-case-hunter, verification-gap)

Input: production source of `f16033ff..c6ab9e50` without pure `row-locks` rename files.

- **L-1. Own-account deletion has no retry mapping.** `account-deletion.ts` never calls `isRetryableTransactionError`, unlike admin deletion and the other account stores, so a deadlock there surfaces as 500. Predates the epic (adversarial). *defer: needs a lock cycle during a one-off action; nothing is written and a retry works.*
- **L-2. Admin delete dialog reads a 500 or unreadable response as a definite failure.** `delete-account-dialog.tsx` `isLost` counts only non-API errors and status 0, so "Couldn't delete" can show for a committed deletion. Predates the epic; 12.6 preserved it (adversarial, edge-case). *fix now.*
- **L-3. The `"use server"` allowlist is per file.** A new non-auth function in one of the four files passes lint, and nothing pins the eight names the epic calls the boundary (adversarial). *fix now.*
- **L-4. `account-menu` is not selected when `tests/e2e/api-response.ts` changes,** although 12.1 made its steps depend on it (verification-gap; `mapChangedFilesToTags` returns 18 tags without it). Other importers may be missing too. *fix now.*
- **L-5. `tests/e2e/server-action.ts` is still in `SHARED_GLOBS`** (`feature-map.mjs:1765`) though 12.4 limited it to auth steps, so editing it runs the full suite (adversarial). *fix now.*
- **L-6. Comment accuracy.** The new `src/proxy.ts` comment says routes use `requireApiUser()`, but the storage and two event routes use `requireUser()`. Three non-auth tests still say "server action" (`trip-events.test.ts:644`, `trip-share-dialog.test.tsx:185`, `use-trip-share-invite-form.test.ts:366`). *fix now (small).*
- **L-7. Dynamic `import()` bypasses the wait-helper restriction** (adversarial, edge-case). 12.4 saw and rejected this. *accept.*
- **L-8. Also accepted:** one `try` around all paths in `revalidateSafely` (12.6 rejected it); no unmount guard in `update-notice.tsx` (12.2 removed it as untestable); stale tabs calling the two removed URLs lose "Manage app" until reload.

### Runtime

- **RT-1. The "Removing the current browser" failure is a test defect.** It failed again in this run (`GET /api/v1/me` answered 200, `api-account-security.steps.ts:86`), as in 12.3, 12.4 and 12.6. The step `this browser is a trusted device` inserts a second device and swaps the cookie, while the session token keeps the device id from the real sign-in. Removing the inserted device leaves the token's device active, so a cookie re-issued by an in-flight request stays valid. In production the removed device is the token's, and `isTokenRevoked` (`session-policy.ts:30`) refuses it. An earlier version of this finding called it a product defect; that was wrong. The race itself is inferred, not captured. *fix now.*
- **RT-2. Plain sign-out has the same cookie race and leaves the device active** (`(auth)/actions.ts` `signOutAction`). Not observed. *defer: narrow window; phase 6a database sessions remove it.*

### Process (from plans)

- **P-1. A recurring failure stayed "flake, revisit if it fails again" after it had failed again** (`deferred-work.md`, 12.4 entry; RT-1). *Prevention:* a second occurrence of the same E2E failure opens an investigation instead of renewing the deferral.
- **P-2. 12.4 and 12.6 were marked `built` without a clean validator pass,** because of that flake and others. Both recorded it, and the user later ran the full suite clean. *accept.*
- **P-3. Pinned `review = "quick"` with no reason** on 12.1–12.3, including the two `plan_checkpoint` medium-risk stories. Same as epic 11's P-2.
- **P-4. Two 12.7 `deferred-work.md` entries have no disposition** (unused date-range step; delete-displaced-events step not awaiting its PATCH).
- **P-5. Went well:** every plan ran a review, a hand-listed sweep was replaced by mechanical guards (lint allowlists, route-coverage and cycle tests), and no epic 11 style cross-story rework appeared.

## Behavior verification

- `run-e2e.mjs` on the production build, `api-account-security`, `account-menu`, `update-notice`, `mfa-policy`, `app-activity`, `auth`: **84 passed, 1 failed** (RT-1).
- Account menu and bootstrap "Manage app" scenarios by title: **10 passed**.
- Guard tests (`eslint-use-server`, `eslint-server-action-wait`, `feature-map`, `account-deletion-cycle`, `admin-failure`, both new routes): **84 passed**.
- Not run here: the full suite (user-run in 12.8: 1,444 passed) and coverage.

## Previous-retro follow-through

From `epic-admin-api-retrospective.md`:

| Item (owner) | Landed | Source |
| --- | --- | --- |
| 1. Admin API polish story (developer) | Yes | PR #661 |
| 2. `deferred-work.md` entries (developer) | Yes | entries present; AV-2 and two others completed by 12.6 |
| 3. Mark epic 11 tickets done; add a merge-time step (process owner) | Marking yes; step no | `tickets.py status`; `bmad-build.toml` unchanged, all of epic 12 is `built` |
| 4. Make review non-optional (process owner) | Partly | no `bmad-build.toml` change; all epic 12 plans have `lenses_ran`, pins still lack reasons |
| 5. Guard `api-v1.md` encoding (developer) | Yes | `4f741b8e` |
| 6. Affected-E2E on committed branches (developer) | No | `affected-e2e.mjs:160-165` states it deliberately does not use a merge base |
| 7. Carry review conventions in epic Notes; prefer mechanical invariants (process owner) | Partly | epic 12 added guards; no deadline source-scan found |
| 8. Rerun trip E2E; decide epic 8 items (developer, process owner) | Rerun covered by the 12.8 full pass; decision: no evidence found | 12.8 Verification |
| New: PR for `story/11-12-retro-follow-up` (developer) | Yes | PR #662 |

## Action items

1. **Developer: build `plan-epic-12-retrospective-remediation.md`** (RT-1, L-2 to L-6, AV-3, AV-5, P-1, P-3, P-4, the phase 6b note and the `deferred-work.md` updates). Not started.
2. **Process owner: mark 12.1–12.8 done** through `bmad-ticket`.
3. **Process owner: decide or drop:** epic 8's carried items, a merge-time "mark done" step, and merge-base affected-E2E (the script argues against it).

## Decision records

Proposed, **awaiting approval**, not written:

- `adr-live-update-streams-and-stored-files-stay-outside-api-v1-until-phase-6b.md`: the web migration counts the two `EventSource` routes and `/api/storage/` as streams and file serving, not client reads; the phone app will need them changed. Source: `story-verify-the-web-migration-end-to-end-plan.md`, commit `a54ab2ad` and `7d41c21b`.

## Acceptance verdict

**accepted-with-open-items**, criteria **declared**. Accepted by the user on 2026-12-08, who closed the epic after PR #672 merged. The closure check found Done when 1-3 met at `f534929d`.

All three Done-when criteria are met and every ticket is finished. The open items are the remediation plan and the reasoned deferrals.

## Open questions

- Approve the decision record?
