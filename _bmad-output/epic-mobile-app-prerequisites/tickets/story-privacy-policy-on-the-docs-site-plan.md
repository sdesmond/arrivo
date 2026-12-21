---
title: "Privacy policy on the docs site"
type: feature
ticket: "9"
created: "2026-12-19"
status: built
baseline_revision: "741cfd73350efb3a019c7d3404d295dff5e75056"
route: oneshot
route_source: auto
risk: low
review: quick
review_source: auto
lenses_ran: []
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E8

**Problem:** The mobile app and store listings need a privacy policy URL. The docs site has none.

**Approach:** Add `site/src/content/docs/support/privacy.mdx` (URL `https://sdesmond.github.io/arrivo/support/privacy/`) stating the app sends data only to the server the user enters and the developer collects nothing. Add it to the Support sidebar and the llms page order. The person approves the wording.

</frozen-after-approval>

## Tasks & Acceptance

- [x] `site/src/content/docs/support/privacy.mdx` -- new policy page; app talks only to the user-entered server, developer collects nothing, server-side outbound calls (Mapbox, Unsplash, Frankfurter, GitHub) are the server admin's, matching the FAQ
- [x] `site/astro.config.mjs` -- add `support/privacy` to the Support sidebar
- [x] `site/scripts/build-llms.mjs` -- add `support/privacy` to `PAGE_ORDER` (existing completeness test in `build-llms.test.mjs` fails otherwise)

## Implementation Notes

Oneshot: three small doc files, no runtime code. Person approved the policy wording. Quick review lens not run (no subagent permission); wording reviewed by the person. Existing `build-llms.test.mjs` page-coverage test is the unit check. `site/**` is ignored by the E2E feature map, so no E2E applies.

## Verification

**Commands:**

- `cd site && npm test` -- expected: pass
- `cd site && npm run build` -- expected: succeeds, `dist/support/privacy/index.html` exists
- `cd site && npm run check:links` -- expected: pass

**Manual checks:**

- Person approved the policy wording.

**Build-validator result:** lint PASS; tsc PASS; build PASS; coverage PASS (10575 tests; lines 98.64%, functions 98.1%, branches 95.1%); E2E SKIPPED (scope none, site/** ignored)
