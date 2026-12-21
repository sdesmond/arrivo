---
epic: epic-mobile-app-prerequisites
date: 2026-12-20
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospective: Arrivo is ready for the mobile app

## Epic summary

Epic file: [epic-mobile-app-prerequisites.md](epic-mobile-app-prerequisites.md). Criteria are declared (Requirements E1, E3–E8 and five `Done when` items). No Invariants or OKRs are declared.

| Ref | Ticket | Status | Plan baseline | Review |
| --- | --- | --- | --- | --- |
| 1 | Stored files answer with validators and byte ranges | built | `1c1a790c` | thorough |
| 3 | Trip create and day append accept client ids | built | `e36f3cce` | self |
| 4 | Destructive structure writes refuse unseen deletions | built | `64403c66` | thorough |
| 5 | API docs state the wall-clock time convention | built | `f9a6437c` | quick (oneshot) |
| 6 | Named text size scale | done | `9395929c` | thorough |
| 11 | Named font weight set and lint rule | done | `a7c5b242` | thorough |
| 7 | Contrast test and fixes | built | `995c3698` | thorough |
| 8 | Design export with drift test | built | `36662c6d` | thorough |
| 9 | Privacy policy on the docs site | built | `741cfd73` | quick (oneshot) |
| 10 | Refactor sweep | built | `d7f894d0` | thorough |

- Unfinished tickets (`pending_tickets`): none. Eight tickets are still at `built`, not `done`: 1, 3, 4, 5, 7, 8, 9, 10.
- Ranges: all ten baselines are on `HEAD`'s history. Ranges run baseline to next baseline in build order, the last to `HEAD` (`aa692090`, inferred). Whole-epic measure: `1c1a790c..HEAD`, 53 commits, 14 merges (11 measured), 259 files. Per-ticket ranges were not measured separately; the whole range was.
- Trace (`tickets.py trace`): clean. E1, E3–E8 all covered, no uncovered ids, no dangling covers, no missing plan links, no unmapped OKRs.
- Evidence read: epic file, `tickets.toml` rows, all ten plans (frontmatter, Verification, Build-validator result), `deferred-work.md`, `git_evidence.py` output. Not read in full: each plan's Review Triage Log and decision blocks, story 3's review (review level `self`). No story files exist (entries were pulled without story files), no run folders, no companions, no previous retrospective, no session logs.

## Findings

Each carries a source and a disposition.

1. **Story 6 closed `done` with the validator result still "Pending".** Source: `tickets/story-named-text-size-scale-in-globals-css-plan.md:108`. The project rule is to record actual outcomes before marking a plan built. Disposition: fix now (record the outcomes from the run that preceded commit `7d0f8f1d`, or state that none was kept). Lesson: the plan template should refuse `built`/`done` while that field reads `Pending`.
2. **Story 7 is not finished on its human gate.** Source: `tickets/story-contrast-test-and-fixes-for-every-failing-pair-plan.md:114`: "Open: before/after screenshots and person approval (story not done until approved)". Ticket is `hitl: true`, status `built`. Disposition: fix now (the person approves, then Sofia marks done). The follow-up commits `05632cb0` and `254de323` (sweep) changed colours after that note, so approval should be of the final state.
3. **E2E flake pair: one cause proven, one inferred.** Source: `deferred-work.md` (sweep entry) and `tests/e2e/steps/mfa.steps.ts`, `packing-tab.steps.ts`. mfa reproduced under load and fixed in the step (`dfd39dd0`); product code correct. packing-tab never reproduced; the cause is inferred and "if it fails again, capture a trace". Disposition: accept, keep the entry. Lesson: the repeat-failure rule worked, as the sweep investigated rather than deferring a third time, but the first two sightings were logged against story 6's plan though neither touched that story's code.
4. **First-failure entry still open.** Source: `deferred-work.md`, `app-activity` "Recorder persistence failure ... on mobile" (`app-activity.steps.ts:385`), story 1. Single sighting, passed 3/3 alone. Disposition: accept. A repeat is investigated.
5. **Story 1 has no recorded validator pass marker.** Source: story 1 plan Verification: "Pass marker not recorded". Final run was 1540/1541 with one unrelated, re-run-passing failure. Disposition: accept; the sweep's later full runs (1552/1552) cover the tree.
6. **Story 3 reviewed at `self` level at medium risk.** Source: plan frontmatter `review: self`; story 4, which builds on it at high risk, got `thorough`. Disposition: accept. Story 4's tests and review exercised the same `lockClientIds` paths. Lesson: medium-risk stories that change an API contract should default to at least `quick`.
7. **Plan-time note vs. as-built (spec reconciliation).** Epic E3 lists "trip delete" among writes that accept client ids. As built, trip delete takes its id from the path and needed no change (story 4 plan: "`deleteTrip` already returns 204 for a missing trip; no code change, add a test"). Disposition: accept; reconcile E3's wording through `bmad-agent-po`.
8. **`--danger-fg` has no consumer.** Source: story 7 plan line 114; defined at `src/app/globals.css:165` (light) and `:288` (dark), with `--fg-on-accent` at `:155`/`:278`. E6 asks only that the token exists and tests pass. Disposition: accept (token reserved for the app).
9. **Size growth: no god-class.** Source: `git_evidence.py` ranking. The largest non-generated additions are `src/lib/design-export.ts` (+615, new file), `design-export.test.ts` (+497), `contrast.ts` (+282), `contrast.test.ts` (+289). Generated `design/tokens.json` (+1069) is expected. `src/app/globals.css` grew +108/−37 over six commits (token definitions). No existing file grew unusually. Duplication, architecture delta and pattern divergence were not derived with tooling; the whole diff was not read line by line. Scope narrowed: ranking and spot-checks only.
10. **Done-when 5 is partly unverified.** The page exists at `site/src/content/docs/support/privacy.mdx` and states data goes only to the server the user enters. "Live at a stable URL" depends on a docs deploy, which this retro did not check.

## Behavior verification

Ran, on `feat/mobile-app-prerequisites` at `aa692090`: `vitest` on `api-reference`, `openapi`, `storage` route, `contrast`, `design-export`, `trip-date-change`, `days`, `trips`, `size-tokens`, `eslint-font-tokens` and `feature-map` tests. 11 files, 534 tests, all passed. Confirmed by reading: `meta.ts` lists `stored-file-validators` and `offline-structure-writes`; `docs/api-v1.md` documents both and the wall-clock convention (lines 135–138); no inline numeric `fontWeight` and no inline `calc(Npx * var(--font-scale))` remain outside `globals.css`; `design/tokens.json`, `tokens.schema.json` and `design/fonts/` exist.

Not exercised: the Playwright E2E suite (each plan records affected E2E passing, 1552/1552 on the last runs), a live ranged/conditional request against a running server, and a deployed docs site. Those rest on the plans' recorded results.

## Previous-retro follow-through

No previous retrospective file exists; this is the first epic with one, so there was nothing to follow through on.

## Action items

Proposed, not applied.

1. Record story 6's Build-validator outcomes in its plan (finding 1). Owner: Amelia (dev).
2. Person approves story 7's final contrast state with before/after screenshots, then mark 7 done (finding 2). Owner: the user, then Sofia.
3. Mark stories 1, 3, 4, 5, 8, 9, 10 done once their PRs are confirmed merged into the feature branch, then open the feature branch PR into `main` (all ten story merges are on the branch). Owner: Sofia.
4. Reword E3 in the epic file: trip delete needs no client id (finding 7). Owner: Sofia.
5. Confirm the privacy page is live at its URL after the docs deploy (finding 10). Owner: the user.
6. Process: block `built`/`done` while a plan's Build-validator result reads `Pending`; default `review` to `quick` or higher for contract-changing medium-risk stories (findings 1, 6). Owner: Smithy (toolsmith) / project owner.
7. If packing-tab fails again, capture a trace first (finding 3). Owner: Amelia.

## Decision records

One proposed, not written: **guarded structure writes refuse unseen deletions with `conflict`** (story 4: `seenItemIds`, `days` + `expectRemoved`, `expectRemoved` capped at 5000). It is hard to reverse (clients depend on the contract), surprising without context, and no `adr-*.md` in `docs/decisions/` records it; the nearest, `adr-trip-date-change-confirms-through-409-echo.md`, covers the older echo mechanism. Source: story 4 plan Design Notes and `a284113e`. Awaiting your approval; the reason would come from the plan, not from this retro.

No other plan decision passed the test.

## Acceptance verdict

**Accepted-with-open-items** (criteria declared).

- Done when 1 (meta, docs, `api-reference`/`openapi` tests): met; verified.
- Done when 2 (ranged 206, conditional 304): met on the storage route tests and API E2E scenario (`api-documents-covers.feature:18-21`); not run against a live server here.
- Done when 3 (replay changes nothing; unseen deletions refused): met on tests (`trip-date-change.test.ts`, `days.test.ts`, `trips.test.ts` pass) and recorded E2E.
- Done when 4 (contrast pairs pass, drift test passes, E2E pass): met; contrast and design-export tests pass, recorded E2E 1552/1552.
- Done when 5 (privacy page at a stable URL): page written and approved; live URL unverified.

Open items: 1, 2, 3, 5 above, plus the unproven packing-tab cause. None blocks the criteria; none is an unfinished ticket.

## Open questions

- Is story 7's approval for the current state (after `254de323` raised `--border` to 3:1), or only the original change?
- Should the epic wait for the privacy page to be live before the feature branch merges to `main`, or is release timing, as the epic says, outside it?
