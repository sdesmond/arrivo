---
title: "Load the map worker when opening the trip map"
type: "bugfix"
ticket: ""
created: "2026-11-28"
status: "built"
baseline_revision: "d6c0d263641a92e40cd03d018982602eea6882fa"
route: "oneshot"
route_source: "auto"
risk: "medium"
review: "quick"
review_source: "auto"
lenses_ran: ["quick"]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Clicking the day route summary opens the Map tab and reports a worker load error in the browser.

**Approach:** Resolve the installed MapLibre worker to a same-origin static URL, then configure MapLibre before creating the map.

- Given a day with two located stops, when a user opens the map from its route summary, then the browser initializes the MapLibre worker and the map shows the day’s pins.

</frozen-after-approval>

## Implementation Notes

- MapLibre guesses the original worker filename from its own module URL. Turbopack emits hashed media filenames. The installed MapLibre 6.16 worker is self-contained, so use the explicit asset URL documented by MapLibre.
- Story branch `story/8-2-day-route-summary` as requested. PR base `feature/api-v1`.
- Tests first in `src/components/arrivo/map-tab.test.tsx`, `tests/e2e/features/map-tab.feature`, and `tests/e2e/steps/map-tab.steps.ts`. Assert worker setup before map construction, then exercise the route summary entry point and check the real worker initializes.

## Plan Change Log

## Review Triage Log

- Medium. The route-strip scenario verified worker initialization and day scope. Added assertions for both Day 1 pins on that entry path.
- Low. The plan omitted the exact story branch and PR base. Recorded both in the implementation notes.
- False. The validator result was pending at review time, which is expected before validation completes. Record results before marking the plan built.

## Verification

- All 42 map component tests and 15 production Map tab tests passed. The route-strip scenario initialized its browser worker and displayed both Day 1 pins.
- **Build-validator result:** Lint, TypeScript and production build passed. Coverage passed with 8,620 tests, 98.40% lines, 97.85% functions and 94.60% branches. All 15 affected Playwright tests passed.
