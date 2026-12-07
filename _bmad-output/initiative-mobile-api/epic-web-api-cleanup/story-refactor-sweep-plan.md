---
title: "Refactor sweep"
type: "refactor"
ticket: "7"
created: "2026-12-07"
status: "built"
baseline_revision: "d90dcc5e833fa1af68b59b43853f9d27b3257ac3"
route: "full"
route_source: "auto"
risk: "low"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: ["{project-root}/AGENTS.md", "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The epic leaves `tests/e2e/steps/day-planning.steps.ts` over the 2,000-line split threshold (2,075 lines), a `trip-notes-sortable` rollback test that fails its focus assertion under full coverage runs, and deferred findings with no disposition.

**Approach:** Split the step file by area, make the focus assertion wait for the effect that moves focus, and record a disposition on each of the epic's open deferred findings. Cleanup only.

## Boundaries & Constraints

**Always:** No behavior change and no production source change. Step text, step bodies and fixture hooks move verbatim; the Playwright scenario count is unchanged. Story branch `story/12-7-refactor-sweep` from latest `feature/api-v1`; PR base `feature/api-v1`.

**Never:** No `feature-map.mjs` split (1,800 lines, under threshold). No guarding of non-admin `revalidatePath` calls (changes failure behavior). No attempt at the E2E flakes (account-security sign-out, MFA stale save, budget conversion, packing ungrouped): none has an established cause. No `CHANGELOG.md` edit.

</frozen-after-approval>

## Code Map

- `tests/e2e/steps/day-planning.steps.ts` -- checklist steps and helpers sit near lines 1090–1315 and 1632–1997; day add/remove and trip date-change steps near 1319–1590 and 1999–2023, with `changeTripDateRange`, `clickDate` and the `@day-*`, `@dateless-*`, `@date-edit-*` `Before` hooks near the top. Events, notes, reorder, layout and linked cost stay.
- `tests/e2e/steps/README.md` -- one step file per area; shared helpers go to a module with no steps.
- `playwright.config.ts:27` -- steps glob `tests/e2e/steps/**/*.ts`, so new files load automatically.
- `tests/e2e/feature-map.mjs:32` `entry(stem, globs, stepStems)`; `entry("day-planning", …)` at 913; another entry near 1111 lists `day-planning` as a step stem and needs the new stems only if it uses a moved step.
- `src/components/arrivo/trip-notes-sortable.test.tsx:275-297` -- rollback case.
- `src/components/arrivo/use-trip-notes-reorder.ts:75-80,211` -- failure path restores focus from a `useEffect`, which can commit after `dropNote` resolves.
- `_bmad-output/initiative-mobile-api/deferred-work.md:730-748` -- the epic's open entries.

## Tasks & Acceptance

**Execution (tests first):**

- [x] `src/components/arrivo/trip-notes-sortable.test.tsx` -- wrap the rollback case's `toHaveFocus()` in `waitFor`.
- [x] `tests/e2e/steps/day-planning-checklists.steps.ts` -- new; move the checklist steps.
- [x] `tests/e2e/steps/day-planning-trip-dates.steps.ts` -- new; move the day add/remove and date-change steps with their hooks.
- [x] `tests/e2e/day-planning-support.ts` -- new, no steps; only helpers two of the three step files need.
- [x] `tests/e2e/feature-map.mjs` -- list the new step files and helper wherever the moved code was reached.
- [x] `_bmad-output/initiative-mobile-api/deferred-work.md` -- add a `disposition:` to each open entry: revalidate guard and the E2E flakes deferred with reason; focus flake completed.

**Acceptance Criteria:**

- Given the finished tree, when counting lines under `tests/e2e`, then no file exceeds 2,000.
- Given the baseline and finished trees, when generating and listing Playwright tests, then the counts match with no missing or ambiguous steps.
- Given the production build, when affected E2E runs, then `day-planning` passes.

## Implementation Notes

- Line counts: `day-planning.steps.ts` 985, `-checklists` 588, `-trip-dates` 504, `day-planning-support.ts` 18 (`openFirstDay`, `TIMELINE_ITEMS`). Largest file under `tests/e2e` is `feature-map.mjs`, 1,806.
- Day-note and timeline-order steps stayed in `day-planning.steps.ts` (notes and reorder).
- `locations-routing` lists only the helper: it uses no moved step.
- `linked-events`, `reservations` and `trips` list the `day-planning-trip-dates` stem: they run its steps (`reservations` also the `@dateless-trip` hook).
- `trip-live-refresh` had its own copy of `openFirstDay`; it now imports the helper and lists it.
- Baseline and finished listings: 1,444 tests, identical titles.

## Plan Change Log

## Review Triage Log

Pass 1: high 0, medium 0, low 12, false 2, maybe-false 2.

- `[low]` `[patch]` verification-gap: linked-events, reservations and trips entries omit the trip-dates step file -- stem added to all three.
- `[low]` `[patch]` edge-case-hunter: same map gap against the plan's own task -- fixed by the same edit.
- `[low]` `[patch]` blind-hunter: same map gap -- fixed by the same edit.
- `[low]` `[patch]` intent-alignment: same map gap, no deferred entry -- fixed by the same edit.
- `[low]` `[patch]` intent-alignment: epic-11 retro entries the epic took on still read as deferred -- `completed:` lines added.
- `[low]` `[patch]` blind-hunter: same unmarked entries -- fixed by the same edit.
- `[low]` `[patch]` intent-alignment: focus flake marked completed without repeated runs -- disposition now says unconfirmed.
- `[low]` `[patch]` blind-hunter: same unconfirmed completion -- fixed by the same edit.
- `[low]` `[patch]` blind-hunter: `trip-live-refresh.steps.ts` copies `openFirstDay` -- imports the helper, map entry updated.
- `[low]` `[patch]` blind-hunter: deferred dispositions name no revisit trigger -- added.
- `[low]` `[patch]` blind-hunter: step README silent on the split -- section added.
- `[low]` `[defer]` blind-hunter: unused date-range step -- dead before the move; logged.
- `[maybe-false]` `[defer]` blind-hunter: delete-displaced-events step does not await the PATCH -- predates the move; logged unverified.
- `[maybe-false]` `[reject]` blind-hunter: restored-order assertion could also flake -- never observed; failures were focus only. A failure at that line would settle it.
- `[false]` `[reject]` blind-hunter: no null check on `data-checklist-item-id` -- a missing id still fails the scenario.
- `[false]` `[reject]` blind-hunter: `lastDayIdOf` does not check for a row -- a bad fixture still throws.

## Verification

**Commands:**

- `npx bddgen && npx playwright test --list` -- expected: same total as baseline
- `npx vitest run src/components/arrivo/trip-notes-sortable scripts/feature-map` -- expected: pass
- `build-validator` -- expected: lint, TypeScript, coverage, build and affected E2E pass

**Build-validator result:** PASS after the review patches. Lint, TypeScript and production build pass; coverage pass (9431 tests; lines 98.56%, functions 98.04%, branches 95.07%); affected E2E pass (100 scenarios: day-planning, linked-events, locations-routing, reservations, trip-live-refresh, trips).
