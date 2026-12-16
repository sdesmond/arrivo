---
title: "Close the initiative's deferred work before the phone flow is verified"
type: "triage-plan"
created: "2026-12-15"
status: "draft"
baseline_revision: "2827c120"
context: [_bmad-output/initiative-mobile-api/AGENTS.md, _bmad-output/initiative-mobile-api/deferred-work.md, .agents/memories/feedback_defer_is_the_exception.md]
---

# Close the initiative's deferred work

## Intent

**Problem:** `deferred-work.md` holds about 55 entries with no `completed` line. Epic 14 is the last epic of the mobile API initiative; after story 14.14 (phone flow end to end, full-suite run) the contract is frozen and the branch goes to `main`. Anything left open then ships as a known defect or becomes a breaking change later.

**Approach:** Triage every open entry into one of three dispositions, then build the fixes as five stories (B to F) on top of a bookkeeping story (A), all before 14.14. Default is fix (user rule, 2026-12-07); every close and discard below states its reason. 14.14 stays last: its full-suite run is the gate that proves these stories together.

**Branch workflow (every story):** Base branch: feature/api-v1. Build each story on its own branch created from the latest feature/api-v1; open its PR with feature/api-v1 as the base/target. Do not build or commit stories directly on feature/api-v1, and do not target main. After opening the PR, switch back to feature/api-v1; before creating the next story branch, pull the latest feature/api-v1.

## Triage

Line numbers are `deferred-work.md` at `2827c120`.

### Already done, entry never closed (close in story A)

| Line | Entry | Evidence |
| --- | --- | --- |
| 234 | Deletion notification reaching a new trip that reuses the deleted id | Trip deletes write a deletion record and create calls `refuseRecentlyDeleted(…, "trip", …)` (`services/trips.ts:228`), so the id cannot come back inside the 30-day window (14.6). |
| 288 | F17 ETag cache-only, no `If-Match` | Stories 14.3/14.4 (`e3808724`): `If-Match` refused-stale on every trip-content PATCH/DELETE. |
| 293 (part) | F19 stale `packing-actions.ts` comment in `idempotency.ts` | No longer present (14.13 `119d2358`). |
| 308 | Review bot fails on comment-only edits | Fixed 2026-11-22 (follow-up evidence, line 344). |
| 323, 328 | Template cross-section anchors; interleaved reorder display | Contract chosen and documented 2026-11-22 (lines 341-342). |
| 332 | Template reorder transaction limits | Measured (line 343). Remaining action (a cap) moves to story C. |
| 511 | Maintenance pass never runs on API-only instances | 14.6 (`8d6a402c`) schedules it from `apiRoute` (`src/lib/api/route.ts`). An idle instance accrues nothing to sweep. |
| 756 | Packing "Ungrouped items render below labeled sections" | Fixed 2026-12-08 (line 815). |
| 779 | Live-update streams and stored files for the phone | Story 14.5 (`ee757241`). |
| 832 | `AGENTS.md` "four auth-boundary `actions.ts` files" | Text gone; `AGENTS.md` now says lint rejects `"use server"` throughout `src`. |
| 836 | App Activity rescind row displaced under load | The entry records its own fix (assertion selects the scenario actor). |
| 853, 857 | Epic 13 size and E2E audit | Informational records, no action. |

### Discard permanently (mark `discarded:` with the reason in story A)

| Line | Entry | Why it can go |
| --- | --- | --- |
| 376 | Deterministic concurrency coverage for cross-trip FK cascades | The race needs an upload through a document whose ancestry spans two trips. Since 3.4 mixed ancestry is a 404 for every document write (`document-ancestry.ts`), so the interleaving cannot be driven; the sequential cascade is already proven (`admin-account-deletion.feature`). |
| 379 (redirect half), 845 | `trip-live-refresh` redirect; `password-reset` "replacement makes an opened reset context unavailable" | One failure each, none since (2026-11-26, 2026-12-10). The repeat rule already covers a second failure, and 14.14's full run is the watch. Keeping them open records nothing actionable. |
| 586 | Per-account limit on `POST /me/mfa` | Decision of 2026-12-03 stands: the generic `api` limit bounds it and each call only overwrites one pending secret. No abuse signal exists. |
| 686 | Split `feature-map.mjs` past 2,000 lines | It is at 1,975 and 14.14 will pass 2,000. The entry's own evidence: config, per-area modules "would only move the lines". `feature-map.test.mjs` already enforces its correctness. Drop the threshold rule. |
| 750 | Guard `revalidatePath` in ten non-admin services | `revalidatePath` throws only outside a request context; every caller runs inside a route handler, and it has never failed in a route (retro AV-2). Guarding would add code for an unreachable path. |
| 841 | Automate populated upgrade checks for future migrations | No planned migration removes data; 0018 had its one-off populated check. A generic harness for a hypothetical migration is speculative; a destructive migration gets its own populated check in its own story. |
| 849 | Reserve an account-setup attempt before hashing | Only the holder of a valid, single-use setup link reaches bcrypt, and that holder can already take the account. It is not an anonymous amplification path. |
| 861 | Client placeholder objects carry `version: 1` | The web client sends no `If-Match` (no `src/components` or `src/lib/api` client code sets it), so the placeholder version is never sent. The phone builds its own rows from responses. Reopen only if the web client adopts `If-Match`. |
| 864 | A row recreated after deletion restarts at version 1 | Needs a client offline past the 30-day deletion record, holding version 1 of a row that someone then recreated under the same client id. Version 1 is also any fresh row's version, so this is indistinguishable from a legitimate first edit. Not worth a schema change. |
| 618, 622, 685 | Already rejected with reasons | Leave as rejected; no action. |

### Kept outside this plan

| Line | Entry | Why |
| --- | --- | --- |
| 48 | Partial event PATCH can store `endAt` before `startAt` | Tracked in GitHub issue #504. A 422 needs the overnight-capable time dialog first, which is a feature, not a fix. Keep #504 open past the initiative; note it in the PR to `main` as a known contract gap. |

### Fix (stories B to F)

Everything else open: lines 190, 211, 229, 254, 268, 278, 293 (deleted flag), 313, 357, 365, 368, 387/744 (budget flake), 388, 463, 472, 501/508, 562, 600, 701, 710, 714, 718, 722, 726, 740, 765, 784, 820, 824, 828.

## Stories

Order: A any time (docs only). B first: it is a user-visible product bug that can drop queued edits and the cause of several E2E flakes that would otherwise muddy 14.14's full run. C before 14.14: it changes public answers, which must settle before the phone flow is verified. D, E and F in any order after B. Then 14.14.

### A. Bookkeeping (docs only, no E2E) — done 2026-12-15 on `chore/close-deferred-work`; discards approved

- Mark the "Already done" rows `completed:` with their evidence, the "Discard" rows `discarded: 2026-12-?? — <reason>`, and line 48 `retained: GitHub #504`.
- Each later story closes its own entries when it merges.

### B. Settle router refreshes a navigation discards (High) — built 2026-12-15 on `chore/close-deferred-work`; validator passed

Entries: 463 (refresh stall, `template-reuse` `@fixme`), 211 (refresh queue stall), 501/508 (D7 full-page reload on tab switch after an expense save), 472 (reservations currency click detaches, failed twice), 388 (reservations provider strict-mode), the `save-trip-as-template.steps.ts` cross-user name lookup noted in 463.

**Reproduced on Next 16.4.6 (spike, 2026-12-15).** The CPU-throttled scenario failed 7 of 7 on stock Next. The checklist row is in the database on day 1 (checked before cleanup), but the page never shows it and no trip-page RSC refresh is requested after the save. Logging in the coordinator and hooks shows the stuck refresh is the live-update refresh (`use-live-refresh.ts`, triggered by the pull's SSE event). Its RSC response finished at +20.9 s, the tab switch's `pushState` landed at +21.7 s while the throttled browser was still rendering it, and `live pending` never returned to false. The pull's refresh and the checklist's refresh then wait behind it in `refresh-coordinator.ts` forever. Impact beyond the stale page: a keyed write queued behind a stuck refresh is never sent (`use-api-mutation.ts:150,189`).

**Patching Next does not fix it.** Each candidate was applied to `node_modules/next/dist` (ESM and CJS) and confirmed in the built chunk: the one-line resolve-on-discard (#89281 shape) failed, PR #100502's `render-tree` change failed, and both together failed. **An app-level release does fix it.** With stock Next and the coordinator releasing a refresh after 3 s, the throttled and original `template-reuse` scenarios passed 3 of 3. Later refreshes render normally once the queue moves. One caveat: a hook's `useTransition` pending flag could stay true after the stall (seen on the next mutation refresh), so pending must not gate anything the user sees.

Upstream: issue vercel/next.js#100489 (open; same trigger), fix PR #100502 (open, CI failing; does not fix our case, per the spike), related PR #102014 (open; 16.4.5 with `?panel=` `pushState` plus live `router.refresh()`), #89281 (resolve-on-discard, not merged; also insufficient here). Add our repro and the spike result to #100489 rather than filing a new issue.

Spike evidence (throttled scenario with `@fixme` removed, request/history/console logging, the 3 s watchdog) is in the git stash "spike: refresh stall on Next 16.4.6 …". The older stash "template-reuse: partial queueHistoryWrite fix …" holds the original throttled scenario and a superseded partial fix.

**Fix (app-level, no Next patch):** `refresh-coordinator.ts` stops depending on a transition settling.
- Release the running refresh when a history change (`pushState`, `replaceState`, `popstate`) lands while it runs, then queue one fresh refresh, because the released one's data may never have rendered.
- Keep a long timeout (about 15 s) as a last resort. A short timeout would start a refresh over a slow but healthy one, and overlapping refreshes abort each other into Next's hard-navigation fallback (`use-refresh-after-write.ts` header).
- `use-api-mutation.ts`, `use-live-refresh.ts` and `use-refresh-after-write.ts` resolve their waiters through the coordinator's release as well as on pending clearing. `useApiMutation`'s returned `isPending` stops including `refreshPending`, so no control stays disabled.
- No `patch-package`, no Dockerfile change. If a later Next release fixes #100489, the coordinator release stays harmless (it only fires when a history change lands on a running refresh).

Then, with the stall gone, reproduce D7 and the currency-click detach (same symptom: same-URL document navigation under a pending refresh, which matches Next's hard-navigation fallback after an aborted RSC fetch, line 180). Fix the cause if it is app-side; if it is the fallback itself, record that and make the steps resilient the same way `reloadPage` is.

Tests first:
- `tests/e2e/features/template-reuse.feature`: remove `@fixme`; add the CPU-throttled scenario from the spike stash (without its logging), with a 120 s test timeout set in its `my browser runs slowly` step (the throttled run needs about 40 s). It fails on the current tree (7 of 7 in the spike).
- `tests/e2e/steps/save-trip-as-template.steps.ts`: scope `the template {string} holds exactly …` to the scenario user.
- `src/lib/refresh-coordinator.test.ts`: a history change during a running refresh releases it and queues one fresh refresh; a history change with nothing running does nothing; the long timeout releases a refresh that never settles; a refresh that settles normally is not re-issued.
- `src/lib/api/use-api-mutation.test.tsx`, `src/lib/use-live-refresh.test.ts`, `src/lib/api/use-refresh-after-write.test.tsx`: a coordinator release resolves the hook's waiter; `useApiMutation`'s `isPending` is false once the write settles even while a refresh transition stays pending.
- `tests/e2e/steps/budget.steps.ts` / `reservations` steps: per the D7 finding; scope the Provider locator to the row (388).
- Docs: a short note in `docs/` (or the coordinator's header) linking vercel/next.js#100489, saying why the coordinator does not trust transition settlement.

Verify: `template-reuse` and the throttled scenario pass 10 of 10; `@feat:reservations|@feat:budget|@feat:template-reuse` `--repeat-each=10` on 3 workers with no failure.

### C. Settle the remaining trip and packing write contracts (before 14.14) — built 2026-12-15 on `story/settle-write-contracts`; validator PASS (lint, tsc, build, coverage 10,218 tests, full E2E 1,545)

**Branch workflow:** `story/settle-write-contracts`, stacked on `chore/close-deferred-work` (#709). PR base is that branch until #709 merges, then `feature/api-v1`.

**Added on request:** item creation caps. A trip list, a template and save-as-template refuse growth past 1,000 items (`MAX_PACKING_LIST_ITEMS`); lists already over 1,000 stay but cannot grow or be reordered.

Each item changes a public answer, so it lands before the freeze. Update `docs/api-v1.md`, run `npm run api:openapi`.

| Entry | Fix |
| --- | --- |
| 254 F8 | Trip and packing-list create replay compares editable fields, so a retry after the owner edits on another device answers 409 instead of the row. Record a creation fingerprint at create (`created:<resource>:<id>` in `idempotency_keys`, same 30-day retention, no migration) and compare the retry against it, not the live row. A different body under the same id stays 409. |
| 268 F13 | `templateIds` gets `.max()` matching the template cap; a pull that would push a list past 1,000 items is 422 before any insert. |
| 332 | Template order array `.max(1000)`, matching packing's order cap (`contract/packing.ts:35`). Measured 1,000 at ~0.75 s locally. |
| 278 F15 | Fetch FX rates before `lockTrip`, not inside it; `convertCurrency` without `budgetCurrency` is 422, not silently ignored. |
| 229 | An unsupported stored account currency no longer makes every create 422 on a field the client never sent: an owner default that fails `isSupportedCurrencyCode` falls back to the `Accept-Language` detection, then null. An explicit unsupported `budgetCurrency` stays 422. |
| 293 F19 | `deleteTrip`'s `deleted` flag resets at the start of each `authorize` attempt (transaction retry). |
| 313 | Migration: backfill `packing_templates.created_at` nulls to `now()`, then `NOT NULL`. Old replay records already fail closed on null and expire within 30 days, so the backfill cannot make a replay match that would not have. |

Tests first: `src/lib/services/expense-conversions.test.ts` and `src/lib/services/trips.test.ts` (fingerprint replay after an edit returns the trip; different body 409; FX called before the lock; unsupported default falls back; authorize retry resets the flag), `src/lib/services/packing.test.ts` (list fingerprint replay; pull over 1,000 refused with nothing inserted), `src/lib/api/contract/packing.test.ts`, `src/lib/api/contract/packing-templates.test.ts`, `src/lib/api/contract/trips.test.ts`, `src/db/schema.test.ts` and the generated migration; E2E `api-trips` / `api-packing` features: "A trip create retried after an edit on another device returns the trip", "Pulling templates past the list cap is refused".

### D. Close small service and setup gaps — built 2026-12-15 on `story/close-service-setup-gaps`

**Branch workflow:** `story/close-service-setup-gaps`, stacked on `story/settle-write-contracts` (#710). PR base is that branch until #710 and #709 merge, then `feature/api-v1`.

**Corrections found while building:** (701) the plan said a refused non-admin is "already under the generic `api` limit"; the guard runs before the limit, so a refused non-admin is not throttled. The ADR records that, and why it is acceptable. The `route.test.ts` case pinning the order already existed. (190) a client-supplied invitation id that collides on the primary key is no longer reported as `invite-conflict`; it fails as the primary-key violation it is. (357) E2E cannot make the rate lookup fail (`E2E_MODE` stubs rates), so the scenario seeds an unconverted row and checks the retry stores a conversion; the failure branch is unit-tested.

| Entry | Fix |
| --- | --- |
| 820, 828 | `POST /api/v1/setup` `name`: trim, cap at the profile name limit, refuse NUL with 422 (same rule as profile, line 560). No per-IP limit: the route answers only until the first account exists, and a closed app refuses before hashing (`app-setup.ts:62`). |
| 824 | Map the unique violation to "That username is taken." only for the username constraint; any other is a 500. |
| 190 | Invitation insert uses `ON CONFLICT DO NOTHING` and reads the result instead of catching a unique violation inside the transaction, which aborts it and loses the typed replay result. |
| 784 | Own-account deletion retries or maps a deadlock with `isRetryableTransactionError` like admin deletion, instead of 500. |
| 357 | Saving an unconverted expense unchanged retries the conversion (the toast tells people to "Edit it later to retry", which today is a no-op). |
| 701 | Record the decision: admin guard stays before the rate limit (a refused non-admin costs one indexed read and is already under the generic `api` limit). One line in `adr-api-contracts.md` and a `route.test.ts` case pinning the order. |

Tests first: `src/lib/services/app-setup.test.ts`, `src/lib/api/contract/auth.test.ts`, `src/lib/membership-writes.test.ts` (the invitation insert lives in `membership-writes.ts`) and `src/lib/services/sharing.test.ts`, `src/lib/account-deletion.test.ts`, `src/lib/services/expenses.test.ts` and `src/lib/services/expense-conversions.test.ts`, `src/lib/api/route.test.ts`; E2E `app-bootstrap.feature` "A setup name with a null character is refused" and `budget.feature` "Saving an unconverted expense again retries the conversion" (lookup stubbed to fail, then succeed).

### E. Web UI races and accessibility — built 2026-12-15 on `story/web-ui-races-accessibility`

**Branch workflow:** `story/web-ui-races-accessibility`, stacked on `story/close-service-setup-gaps` (#711). PR base is that branch until #711, #710 and #709 merge, then `feature/api-v1`.

**Corrections found while building:** the entry numbers in the table are deferred-work line numbers from before story D and no longer match; the entries were found by text. The activity helper is `src/lib/activity-deep-link.ts` (test `activity-deep-link.test.ts`), not `activity-filters`, which is already a component. The MFA redirect answer is a client-only `redirecting` result (`MfaControlResult`); `MfaPolicySaveResult` stays the store's type, because widening it broke the exhaustive switch in `admin-security.ts`.

| Entry | Fix |
| --- | --- |
| 562 | Identity and passport saves compare the confirmed draft (9.5 preferences model) before clearing dirty; passport sends only changed fields; loyalty and wishlist inputs are `readOnly` while adding and Enter is ignored in flight; `isNameDirty` compares trimmed. |
| 365 | Escape in `ReservationDateEditor` returns focus to the collapsed trigger. |
| 368 | Leaving an unchanged reservation date draft keeps the stored seconds and milliseconds (compare at minute precision, send nothing). |
| 710 | Activity deep links: unreadable `from`/`to` and an unknown `actor` are dropped when the page parses the URL, so the next page or filter change does not fail. Put the parse in a `src/lib` helper: one consumer, but `src/app/**` is excluded from coverage, so this is the only way to unit-test it. |
| 718 | MFA policy save that redirects shows no error flash (`saveRequirement` returns a redirecting state, not `unavailable`). |

Tests first: `identity-section.test.tsx`, `passport-section.test.tsx`, `loyalty-section.test.tsx`, `wishlist-section.test.tsx` (`src/app/(app)/profile/`), `src/components/arrivo/reservation-date-editor.test.tsx`, `src/components/arrivo/mfa-policy-settings.test.tsx`, a new `src/lib/activity-filters.test.ts`; E2E `profile.feature` "An edit typed while the name saves still blocks leaving".

### F. Test debt and flakes — built 2026-12-15 on `story/test-debt-and-flakes`

**Branch workflow:** `story/test-debt-and-flakes`, stacked on `story/web-ui-races-accessibility` (#712). PR base is that branch until #712 to #709 merge, then `feature/api-v1`.

**Corrections found while building:** entry numbers are stale, so entries were found by text. The 11.10 scenario numbers had drifted from file order for the later ones (23 is the role/MFA 403 scenario at position 25, 27 the Idempotency-Key one at 29, 28 the setup-link one at 30), so the nine were matched by name. The budget flake did not reproduce in 32 repeats under load, so the 15 s wait is a hardening, not a confirmed fix; `PLAYWRIGHT_REPEAT_EACH` was added for the repeats. The 765 and `account-recovery` repeats ran together under a full coverage run; the `account-recovery` entry stays retained, not closed, because one failure is not a cause.

| Entry | Fix |
| --- | --- |
| 387/744 | Budget "Recalculated conversions persist" failed three times (2026-11-26, 7.9, 2026-12-07), so the repeat rule applies. Capture the error with `--trace retain-on-failure` under load; if it is the 5 s `waitForApiResponse` armed before the click (current lead), give that wait the step's own timeout. Rerun after B, which may remove the cause. |
| 714 | One real-Postgres `session_version` mismatch case per store 11.9 changed (account creation, role change, setup-link regeneration, password policy, retention), added to the existing deletion-store fixture. |
| 726 | Admin deletion deadline tests assert the `statement_timeout` value and cover the late-commit rollback and the preview path. |
| 722 | Remove the nine 11.10 scenarios the invariant sweep covers (2, 8, 9, 14, 17, 18, 23, 27, 28), checking each against its invariant first. Shortens the suite before 14.14's full run. |
| 740 | Extend the U+FFFD guard in `api-reference.test.ts` to every `docs/**/*.md`. |
| 600 | Seed two recovery codes in the `mfa.feature` regenerate scenario and assert the unused old one is refused after regeneration. |
| 765 | Run `trip-notes-sortable.test.tsx` 20 times under a full coverage run; close if green, investigate if not. |

Tests are the change. Verify each removed 11.10 scenario's assertion still exists in a kept scenario or unit test.

## Verification

- Each story: targeted Vitest and affected E2E first, then `build-validator` once, results in its own build plan.
- After B to F merge: 14.14 runs as planned; its full-suite record shows the throttled stall scenario, `template-reuse` and the budget and reservations scenarios passing.
- `deferred-work.md` has no entry without `completed`, `discarded` or `retained` (GitHub #504 only) when 14.14 closes.
