---
title: "Schedule conflicts on days with linked reservation events"
type: "bugfix"
ticket: ""
created: "2026-11-28"
status: "built"
baseline_revision: "0fbe3396deda4e122efc9bd3ae16359899cbecc7"
route: "oneshot"
route_source: "auto"
risk: "low"
review: "quick"
review_source: "auto"
lenses_ran: ["quick"]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The schedule-conflict hook posts every day event, so a day with a reservation-linked event (ID `linked-<uuid>`) gets 400 and shows no conflicts at all. Unrouted events also count toward the 100-event cap and spend routing budget.

**Approach:** Post only events that have coordinates, `startAt` and `endAt`, and query only when at least two remain. Branch workflow: stays on `story/8-3-schedule-conflicts`; PR base `feature/api-v1`.

</frozen-after-approval>

## Implementation Notes

- Oneshot: one hook filter, its caller and tests. The server already skips every event the hook now drops, so results are unchanged.
- Tests named before production edits: `use-schedule-conflicts.test.ts`, `day-card-body.test.tsx`, `schedule-conflict.feature` and `schedule-conflict.steps.ts` (conflict with a reservation on the same day).

- The hook counts routable events itself, so its `locatedEventCount` parameter and the matching line in `day-card-body.tsx` are gone.
- `day-card-body.test.tsx` conflict fixtures gained times; untimed events no longer trigger a query.

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| New E2E step looks for `event-linked-` ids that linked rows do not render | medium | patch | The scenario failed at that step; it now matches the check-in text. |
| `linked-events.ts` does not select `schedule-conflict.feature` | low | patch | Added to the feature-map entry. |
| Query key still includes events that are not posted | low | reject | Predates this change; the effect also depends on the events reference and positions are renumbered across all events, so filtering the key would not stop the refetch. |

## Verification

**Commands:**

- `npx vitest run src/components/arrivo/use-schedule-conflicts.test.ts src/components/arrivo/day-card-body.test.tsx src/components/arrivo/day-card.test.tsx scripts/feature-map.test.mjs` -- expected: pass
- `npm run test:e2e:affected` -- expected: pass, including `schedule-conflict.feature`
- **Build-validator result:** Not run; no pass marker recorded.
  - Lint: PASS (0 errors, 7 warnings)
  - TypeScript: PASS
  - Component tests (`src/components/arrivo`): PASS (203 files, 3120 tests); feature-map tests: PASS
  - Production build: PASS (built by the E2E runner)
  - Coverage: not run
  - E2E: `@feat:schedule-conflict` PASS (7 scenarios). The affected suite was not run: held until the user asks, after the earlier low-memory stop.
