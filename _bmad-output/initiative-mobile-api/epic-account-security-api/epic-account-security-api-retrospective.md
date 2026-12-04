---
epic: epic-account-security-api
date: 2026-12-04
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospective: Signed-in account security through the API (epic 10)

## Epic summary

Epic `epic-account-security-api` (epic 10, initiative `initiative-mobile-api`), covers R5 and R7. Eight tickets, built in a single chain on `feature/api-v1`:

| Ticket | Title | Status (`status` / `state`) | PR |
| --- | --- | --- | --- |
| 10.1 | Sign out everywhere through the API | built / review | #633 |
| 10.2 | Remove a trusted device through the API | built / review | #634 |
| 10.3 | Change password through the API | built / review | #636 |
| 10.4 | Enroll in MFA through the API | **in-review / review** | #639 (merged) |
| 10.5 | Regenerate recovery codes and turn off MFA through the API | built / review | #641 |
| 10.6 | Delete the account through the API | built / review | #643 |
| 10.7 | Refactor sweep | built / review | #644 |
| 10.8 | Verify account security end to end | built / review | #645 |

- **Unfinished ticket accepted by the user:** `pending_tickets` = [10.4]. Its plan and ticket row say `in-review`, but PR #639 merged into `feature/api-v1` (`3520921e`) and later tickets build on it. The user chose to retro the epic and treat 10.4 as done (interactive answer, 2026-12-04).
- **Still at `built`, not yet done:** 10.1, 10.2, 10.3, 10.5, 10.6, 10.7, 10.8.

### Ranges (from each plan's `baseline_revision`)

| Ticket | Range | Commits / merges |
| --- | --- | --- |
| 10.1 | `2ec5a495..f600e45b` | 4 / 1 |
| 10.2 | `f600e45b..5f741fbb` | 4 / 1 |
| 10.3 | `5f741fbb..5fb72cfe` | 6 / 1 |
| 10.4 | `5fb72cfe..3520921e` | 6 / 1 |
| 10.5 | `3520921e..1789a371` | 18 / 8, **cut**: the range includes the unrelated dependency chores #626, #635, #637, #640 and the main sync #642 (`ac8d1aff`, `ca2676f6`, `3f429889`, `3f7b3f1f`, merge `2d83ae15`). These are excluded from the epic's churn and review. 10.5's own commits are `9adfeeaa`, `e262da5f`, `4f919418`, `95488883`, `6ee91bc5`, `488884a7`. |
| 10.6 | `1789a371..70c3be0a` | 2 / 1 |
| 10.7 | `70c3be0a..9e8fed11` | 5 / 1 |
| 10.8 | `9e8fed11..984d8eb2` (HEAD), inferred | 4 / 1 |

The baselines chain cleanly: each is the merge of the previous ticket's PR. Across the epic there are 34 non-merge commits, 30 of them story commits once the four chores are removed, touching 105 files (+6,178 lines including the chore lockfile churn). `merges_measured` 9 of `merge_count` 15 overall: the six unmeasured merges are the chore and sync merges inside 10.5's range.

### Evidence inventory

- Available: epic file with declared Done when (3 items) and 7 dated Decisions; initiative Requirements R5/R7; all 8 plans with baselines, Review Triage Logs, Verification sections; `deferred-work.md`; previous retro (`epic-profile-api-retrospective.md`); full git history.
- Missing: story files (all tickets were built from entries; `story_file` null for every ticket). No plan cites a session log. Local transcripts exist but are not attributed to tickets and were not read, so process lessons rest on the plans' own logs.

## Findings

Scope: the aggregate views and the three review lenses (adversarial, edge-case, verification-gap; run through `bmad-review` by a delegated reviewer, sequentially inside one agent) covered the epic's 30 story commits in `2ec5a495..984d8eb2`, excluding the chore files listed in Epic summary. Test bodies of the profile client components were not reviewed. Before routing, the lead re-checked F1, F3, F5, F9, the docs claim behind F1 and the `endApiSession` redirect values against the source.

### Done when

- **D1 met.** No group C server action remains under `src/app`. `profile/actions.ts` (154 lines), `security-actions.ts` (231) and their tests are deleted. All 8 `/api/v1/me/**` group C routes are thin `apiRoute` wrappers with colocated `route.test.ts`. Only `/me/mfa` and `/me/mfa/confirm` admit enrollment-only sessions (`src/lib/api/auth.ts:9-12`, guarded by `group-c-invariants.test.ts:17-31`, but see F5).
- **D2 met by E2E, not by unit test.** `session.test.ts:3-16` mocks `signOut`, so it proves nothing about cookies. The proof is `api-account-security.feature:3` with the step "the response expires the session cookie" (`api-account-security.steps.ts:70-88`) and the old-cookie replay step (`:90-97`), on the production build. Every client path follows `redirectTo`, except the two enrollment-confirm screens, which hardcode the same value (F3).
- **D3 met.** Lockout, policy, recovery-code, device, disable-race and deletion scenarios pass (see Behavior verification). Throttle-race and post-commit defects found during the epic were fixed in 10.7 (`9a455b39`, `0e30d430`).

### Aggregate views

- **A1 architecture delta (clean, one naming smell).** No `src/lib` file imports `@/app`. The profile dialogs import only client-safe `@/lib/api/*` modules, and `session.ts` is `server-only`. No cycles. New type-only edges import `DbTransaction` from `@/lib/server-action-locks` (`account-security.ts:45`, `auth-throttle.ts:5`), a module named for the server actions this initiative removes. **Accept**; rename when epic 12 cleans up.
- **A2 duplication (defer, low).** Inside `account-security.ts`:
  - The throttle pre-check plus `LockedOutError` throw is repeated 5 times (`:97,124,178,288,377`).
  - The reset-link voiding SQL is inline in `changePassword` (`:208-210`), although the `invalidateResetLinks` helper (`:246-249`) exists.
  - The 401 refusal is built inline 3 times (`:67,81,213`), beside the `revokedSession()` helper (`:231`).
  - `mfa_policy_unavailable` is built twice (`:242,387`).

  Two throttle strategies now coexist: reserve-then-settle (`reserveAttempt`) in this service only, and check-then-`recordFailure` in the 4 sign-in, reset, setup and recovery sessions (`authorize-credentials.ts:181`, `password-reset-session.ts:85`, `account-setup-session.ts:84`, `admin-recovery-session.ts:85`). The second is the race 10.7 fixed here, so the sibling flows still carry it.
- **A3 size growth (accept).** `account-security.ts` grew by commit 20 → 38 → 117 → 230 → 345 → 401 → 434 lines and now holds 8 exported functions and 9 helpers, one per flow. That is legitimately large, not a god class. Its test is 918 lines in 8 `describe` blocks. `api-account-security.steps.ts` is 451 lines with 48 steps. Watch the service: epic 11 adds admin session-ending flows that would naturally land here.
- **A4 pattern divergence (fix now / defer).**
  - `route.ts:14-20` gained `requireJsonBody`, used only by `me/delete` (F2), and `allowEnrollment`.
  - `Endpoint` gained `noContentWhenNull`, used only by devices.
  - `ApiError` now takes 8 positional arguments, so callers pass rows of `undefined` (`account-security.ts:145-154`, `errors.ts:10-21`). **Defer:** switch to an options object before more callers appear.
  - A misplaced doc comment sits above `deviceParams` (`contract/account-security.ts:12-13`). Trivial.
- **A5 feature-map gaps (fix now, low).** The `api-account-security` entry (`feature-map.mjs:955-968`) omits `auth-throttle.ts`, `account-deletion.ts`, `mfa-store.ts`, `trusted-devices.ts`, `session-version.ts` and `request-deadline.ts`. Those modules reach the feature through other entries, but an edit to any of them never selects the lockout and parallel-guess scenarios (`.feature:57,65,113`). This is the same class of gap as epic 9's A3.

### Review lenses

- **F1 (fix now, medium). Docs say a sent `Idempotency-Key` is ignored; the code answers 400.** `docs/api-v1.md:405` says recovery-codes is "Not idempotent … so the header is ignored". `route.ts:89-90` throws 400 `bad_request` for the header on any non-idempotent route, as `api-v1.md:17` says. A mobile client that sends the header on every POST gets 400. Boundary: 10.5 docs against 10.1's no-key decision [adversarial, verified].
- **F2 (defer, low). Two body-error contracts in group C.** `me/delete` sets `requireJsonBody` (`route.ts:73-77`), so malformed JSON is 422 and multipart is refused. The other 7 group C routes answer 400. This is documented as an exception (`api-v1.md:19`), but no plan records the decision. Decide in epic 14 whether it becomes the default. Boundary: 10.6 against 10.1-10.5 [adversarial].
- **F3 (fix now, low). Enrollment confirm ignores the server's `redirectTo`.** `security-section.tsx:51` and `mfa-enrollment/form.tsx:47` hardcode `/sign-in?notice=MfaEnabled`, and `mfa-enrollment.tsx:68` passes on only `recoveryCodes`. Today the server returns the same path (`account-security.ts:321`), so nothing breaks. If the server's redirect changes, the two screens drift silently, with no test to catch it. Boundary: 10.4 client against 10.1's `endApiSession` contract [edge-case, verified].
- **F4 (defer, low). A 200 that fails `sessionEndedPath` does nothing.** In `delete-account-dialog.tsx` and `security-section.tsx:66-68`, an unexpected body leaves the dialog open with no message after the account was deleted or MFA turned off [edge-case].
- **F5 (fix now, low). The allowlist test matches literal text.** `group-c-invariants.test.ts:27` matches `/allowEnrollment:\s*true/`. Shorthand `{ allowEnrollment }`, `allowEnrollment: flag` or `!0` would admit enrollment-only sessions on another route and stay green. The only E2E refusal check is the profile GET (`api-profile.feature:40`). Boundary: 10.8 guarding 10.4 [verification-gap, verified].
- **F6 (defer, low). The legacy-action guard scans only folders.** `group-c-invariants.test.ts:48-57` would miss a group C action moved into a shared actions file and imported back (`mfa-enrollment/form.tsx:5` already imports `signOutAction` from `(auth)/actions`, a group A action, legitimately) [verification-gap].
- **F7 (defer, low). Only change-password has a real-DB parallel-burst test.** `api-account-security.steps.ts:227-250`. Delete, confirm, recovery-codes and disable rely on unit tests that mock `reserveAttempt` (`account-security.test.ts:860-898`). Delete reserves outside `guarded()` (`account-security.ts:131`), a different path from the other three. Boundary: 10.7 changed counting for all four; 10.8 covers one [verification-gap].
- **F8 (fix now, low). The lockout docs overstate "nothing is read or checked".** True for the `checkThrottle` pre-check. When the in-transaction reservation refuses during a burst, the policy has been read, the password bcrypt-hashed and the row locked (`account-security.ts:180-199`, `api-v1.md:358`; same for confirm and disable). Boundary: 10.7 moved counting, and the 10.3-10.5 docs were not updated [edge-case].
- **F9 (fix now, low). Recovery-codes dialog buttons use `px-2`.** `recovery-codes-dialog.tsx:57,60,63`, against AGENTS.md's minimum `px-3`. Introduced by `488884a7` (10.5) to keep the buttons on one row [adversarial, verified].
- **F10 (accept, low). A stale device cookie survives a password change, enrollment confirm or MFA disable.** Only removing the current device clears `DEVICE_COOKIE` (`account-security.ts:83` vs `:207,316,431`). This matches the deleted server actions, so it is not a regression. Follow-up: confirm that sign-in treats an unknown device id as new [edge-case].

### Process

- **P1 (fix now, low). Ticket rows still not done, sixth epic running; 10.4 never reached `built`.** The epic 9 retro's "mark done at merge" checklist suggestion was not adopted: no evidence in `_bmad`, `.agents`, `.github` or AGENTS.md. 10.4's plan frontmatter still says `status: "in-review"` after PR #639 merged.
- **P2 (accept). Deferred-then-re-hit, then fixed in the sweep.** The throttle check-then-record race was deferred in 10.3, re-hit in 10.4 and 10.5, and fixed in 10.7 (`9a455b39`). The post-commit `clearFailures` 500 was deferred in 10.3, rejected in 10.5 and fixed in 10.7. Epic 9's lesson P2 (sibling grep) ran this time, via the 10.7 ticket text (`tickets.toml:83`) rather than a template: `0e30d430` and four "Sibling of…" deferred entries. The sweep caught what the per-ticket triage kept deferring, and 10.7's own E2E found a pool-starvation defect that its first version introduced.
- **P3 (fix now, low). 10.4 has the weakest verification record.** Its build ran before the patches only. The affected E2E had 6 failures under DB overload: the 3 MFA failures passed on rerun, but trip-notes, trip-sharing and trip-tabs were **not rerun**. 10.3's validator E2E was blocked by a port held by an unrelated server; the user ran it instead. This retro's E2E run (Behavior verification) re-covers the MFA and profile features but not trip-notes, trip-sharing or trip-tabs.
- **P4 (accept). Plan-template drift.** 10.6 uses a thinner template (empty `context`, no Design Notes). 10.5's Implementation Notes still say "review step not yet run". 10.1's plan names branch `feat/10-1-…`, but the PR came from `story/10-1-…`. 10.8's mutation check removed `signOut` inside `endApiSession` rather than the planned "drop `endApiSession` in one handler", so the per-handler call is pinned by unit tests only.
- **P5 (accept). Review depth narrowed in later tickets.** 10.7 and 10.8 recorded self-review only (`review: none`, `lenses_ran: []`). 10.1 and 10.2 also self-reviewed. The lenses this retro ran found no high-severity defect in that code.

## Behavior verification

- Vitest over the 32 surviving epic test files (the service, contracts, `auth-throttle`, `session`, `route`, `client`, `errors`, every `/api/v1/me/**` group C route, the profile components, `group-c-invariants`, `feature-map.test.mjs`): **541 passed**.
- E2E: `node scripts/run-e2e.mjs "--grep=@feat:api-account-security|@feat:mfa|@feat:mfa-policy|@feat:password-policy|@feat:profile|@feat:api-profile|@feat:account-menu|@feat:unfinished-account-deletion"` on a fresh production build at `984d8eb2`: **106 passed, 0 failed, 0 flaky**. That includes 10.8's combined account-security scenario, cookie expiry and old-cookie replay, lockout and parallel-guess, forced and optional enrollment, disable race, and deletion.
- Not exercised: trip-notes, trip-sharing and trip-tabs, the features 10.4 left un-rerun (P3). No manual browser pass was made: F3, F4 and F10 rest on reading the code.

## Previous-retro follow-through

From `epic-profile-api-retrospective.md`, Action items 1-8:

1. **Process owner: mark 9.1-9.6 done.** Landed: `c03fbf44` (#627); `tickets.py status` shows 9.1-9.6 `done/done`. The "mark done at merge" checklist suggestion has **no evidence** (grep of `_bmad`, `.agents`, `.github`, docs, AGENTS.md), and epic 10 repeated the gap (P1).
2. **Developer: profile API guard parity story.** Landed:
   - L1: `1ce3328f` (#628).
   - L2: `92da860e`; the key guard runs after `withIdempotency` (`profile.ts:75,85`), with tests at `profile.test.ts:109,118`.
   - L3: `0a778c93`; the `getInitials` fallback is at `identity-section.tsx:21-28`, and the test at `identity-section.test.tsx:286`.
   - L8: `a6d82114` (#630); tests at `profile-avatar.test.ts:167,175`.
   - L9: `7a68681e`; `UpdateUserProfilePatch` is gone.
3. **Developer: register `deletion-records.ts`/`client-ids.ts` for profile.** Landed: `2387a8f3` (`feature-map.mjs:913,947-948`).
4. **Deferred entry, profile UI save-race parity.** Landed: `27ae2204`. Still open.
5. **Deferred entry, profile API limits before epic 14.** Landed: `27ae2204`. Still open.
6. **Deferred entries for the two unit flakes.** Landed as one combined entry, not two. Cause not investigated.
7. **Process lesson, sibling grep in the refactor sweep.** Landed partly. It went into the 10.7 ticket text (`tickets.toml:83`), not into a reusable template. 10.7 ran it (`0e30d430`, four "Sibling of…" entries in `deferred-work.md`).
8. **Carry over epic 8's unlanded items** (Directions timeout test L13, transit sentences L8, walk fallback L1, membership L9 and routing-hook auth A4, the 0016 release note, logging hygiene). **No evidence found** for any: no commits to `route.ts`/`route.test.ts` since `feb412b6`, no new `deferred-work.md` entries, and no drop decision. This is the third retro to carry them.

## Action items

Proposed; nothing here has been applied.

1. **Process owner: mark 10.1-10.8 done.** Done on 2026-12-04 at the user's request through `bmad-ticket` (`tickets.py mark`), on `chore/close-epic-10` (P1). Closing the epic itself still needs `bmad-ticket`'s closure check and the user's confirmation. Recurrence fix still open: add "mark the ticket done when the PR merges" to `bmad-build`'s finish step or the PR template.
2. **Developer: one small fix-up story, "account security API polish"** (fix-now findings):
   - F1: correct `docs/api-v1.md:405`; an `Idempotency-Key` on any group C endpoint is 400 `bad_request`. Check the sibling group C sections for the same phrase.
   - F8: reword the lockout step in the change-password, confirm and disable docs: a refusal from the in-transaction reservation happens after the policy read and hash.
   - F3: have `mfa-enrollment.tsx` pass `redirectTo` from confirm to its callers, so `security-section.tsx:51` and `mfa-enrollment/form.tsx:47` navigate through `sessionEndedPath` instead of a hardcoded path. Update both component tests.
   - F5: make the allowlist invariant semantic, not textual. Assert from `auth.ts`'s allowlist, or check every route for any `allowEnrollment` token, so shorthand or a non-literal fails.
   - F9: restore `px-3` on the recovery-codes dialog buttons and solve the one-row layout another way (smaller label, or wrap on narrow widths).
   - A5: add `auth-throttle.ts`, `account-deletion.ts`, `mfa-store.ts`, `trusted-devices.ts`, `session-version.ts` and `request-deadline.ts` to the `api-account-security` entry of `tests/e2e/feature-map.mjs`.
3. **Developer: `deferred-work.md` entries** (deferred findings):
   - F7: real-DB parallel-burst coverage for delete, confirm, regenerate and disable.
   - A2: dedupe the throttle pre-check, reset-link SQL and refusal builders, and move the four check-then-record sign-in, reset, setup and recovery throttles to `reserveAttempt`. The last is the sibling of 10.7's race fix, so treat it as a security item, not a cleanup.
   - A4/F2: the `ApiError` options object, and the `requireJsonBody` default decision before epic 14.
   - F4: handle an unexpected 200 body in the delete and disable dialogs.
   - F6: an import-graph check for the legacy-action guard.
4. **Developer: rerun trip-notes, trip-sharing and trip-tabs E2E** (P3), the features 10.4 left un-rerun after DB-overload failures.
5. **Process owner: decide on epic 8's carried items** (follow-through 8): schedule them or record a drop decision in the initiative file. They have now carried through three retros with no owner.
6. **Process lesson (P3/P4), owner: process owner.** A plan's Verification is not complete while any affected E2E failure is un-rerun or the build predates the last patch. Add that to `bmad-build`'s verification step, and keep plans on the current template (10.6).

## Decision records

Update 2026-12-04, at closure: the user approved records 1-4, written as `docs/decisions/adr-session-ending-api-calls-go-through-end-api-session.md`, `adr-account-security-endpoints-refuse-idempotency-key.md`, `adr-credential-lockouts-answer-429-locked-out.md` and `adr-credential-attempts-are-reserved-before-verification.md`. Record 5 was not selected; `docs/api-v1.md` keeps it as a deviation note. The original proposal follows. Candidates, none of them covered by an existing ADR (the enrollment allowlist is already covered by `docs/decisions/adr-api-staged-auth.md`):

1. **One session-ending helper, `endApiSession`, returning `{ signedOut, redirectTo }`.** Epic Decision 2026-12-02, plan 10.1, `e47b5973`.
2. **No `Idempotency-Key` on group C; confirm returns the recovery codes once.** Epic Decision, plans 10.1 and 10.4, `f4d6d79c`. Why: replay storage would hold plaintext codes; a lost response means sign in and regenerate.
3. **429 `locked_out` with `Retry-After`, distinct from `rate_limited`**, plus the `policy` and `stale` error-envelope fields. Plan 10.3, `bfdbe9cd`; `25488aa8`.
4. **Reserve-then-settle credential throttling on the caller's transaction.** Plan 10.7, `9a455b39`.
5. **POST, not DELETE, for MFA disable and account deletion.** Epic Decision, `9adfeeaa`, `25488aa8`. Recorded today only as a deviation note in `docs/api-v1.md`.

## Acceptance verdict

**accepted-with-open-items**, criteria **declared**.

- Machine verdict at the start of the run: **rejected**, because 10.4 was `in-review`.
- Human decision, 2026-12-04: the user chose to treat 10.4 as done (PR #639 merged as `3520921e`) and asked to close all of 10.1-10.8 through `bmad-ticket`. `pending_tickets` is now empty.
- Evidence: Done when 1-3 are met (see Findings / Done when), with 541 unit tests and 106 E2E tests passing at `984d8eb2`. No high-severity finding is open.
- The open items are action items 2-6. The fix-now set (F1, F3, F5, F8, F9, A5) is small; none of it changes runtime behavior for current users except the F9 padding.

## Open questions

- Which of the five decision records should be written?
- Should A2's sign-in, reset, setup and recovery throttle race be fixed before epic 11 (admin), which adds more credential flows?
- Should epic 8's carried items be dropped by decision?
