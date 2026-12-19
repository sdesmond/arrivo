---
title: "Contrast test and fixes for every failing pair"
type: feature
ticket: "7"
created: "2026-12-19"
status: built
baseline_revision: "995c3698f9f77d87cc194e3aa9360e7170028b5e"
route: full
route_source: auto
risk: medium
review: thorough
review_source: auto
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
context:
  - _bmad-output/epic-mobile-app-prerequisites/epic-mobile-app-prerequisites.md
  - src/app/globals.css
  - src/lib/size-tokens.test.ts
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E6

**Problem:** Several text, icon and UI colour pairs in `globals.css` miss WCAG (4.5:1 text, 3:1 large text/icons/UI) in light or dark, nothing checks them, `--fg-on-accent` is used but undefined, and no token exists for text on a danger fill. Story 8 needs one pair list to export.

**Approach:** Add a pure contrast helper and one exported pair list (from arrivo-mobile DESIGN.md "Contrast" table), a Vitest test that resolves the real tokens from `globals.css` in both themes, then darken the failing tokens, define `--fg-on-accent`, and add `--danger-fg`. The person approves changed colours from before/after screenshots.

## Boundaries & Constraints

**Always:** Colours only via CSS custom properties. Test reads `globals.css` (precedent: `size-tokens.test.ts`), resolves `var()` aliases, parses hex, `rgba()` and `oklch()`, and alpha-composites translucent dark soft tints over the pair's real surface. Light and dark both checked. Pair list lives in one `src/lib` module story 8 can import.

**Decisions (user, 2026-12-19):** (1) Fix `line-strong` to 3:1 on `bg`/`surface` now; borders darken web-wide. (2) Fix `cover-text` crumb/status text on light covers by adding a top scrim on covers in this story. (3) Add `badge-success-bg/fg`, toggle knob and `overlay-scrim` as CSS tokens here, in the pair list and test.

**Never:** Rename existing tokens. Change layout, sizes or the type scale (stories 6, 11). Build the design export (story 8). Add per-component colour workarounds. Merge to `main`: branch `story/<slug>` off `feat/mobile-app-prerequisites`, PR base is that branch.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
| ---- | -------- | ------------- | -------------------------- | -------------- |
| E6 | Every listed pair | tokens in light and dark | ratio >= threshold for its role | Test fails naming pair, theme, ratio |
| E6 | Translucent bg | `--accent-soft` dark rgba | composited over `--bg`/`--surface` before ratio | n/a |
| E6 | Alias/colour formats | `--danger` -> `--destructive` oklch | resolved to sRGB | Unresolvable token throws, test fails |
| E6 | New tokens | `--fg-on-accent`, `--danger-fg` | defined in `:root` and `.dark`, pass pairs | Missing token fails test |

</frozen-after-approval>

## Code Map

- `src/app/globals.css` -- `:root` tokens ~L139-190, `.dark` from ~L233; `--fg-3/4`, `--accent-brand`, `--accent-fg`, `--danger*`, `--warning`; `--destructive` is oklch, rest hex/rgba.
- `src/lib/size-tokens.test.ts` -- precedent for reading globals.css (`readFile(join(process.cwd(),"src","app","globals.css"))`, eslint-disable `no-restricted-imports`).
- `src/app/account-recovery/codes-step.tsx:65`, `src/components/arrivo/auth-submit-button.tsx:22` -- only users of undefined `--fg-on-accent`.
- `src/components/ui/button.tsx:19-20`, `badge.tsx:15` -- `text-destructive` on tinted bg (pair to check, not change).
- No existing colour-math code; `trip-tints.ts` is static strings.
- `vitest.config.mts` -- coverage thresholds apply to `src/lib/**`; new modules need full unit coverage.
- Not-to-touch: `src/lib/size-tokens.ts`; story 8 owns export; story 6/11 own scales.

## Tasks & Acceptance

**Execution:**

- [x] `src/lib/contrast.test.ts` -- write first: ratio math cases (black/white 21, known pair), colour parsers, alpha composite, then the every-pair-both-themes test -- failing-first
- [x] `src/lib/contrast.ts` -- parse hex/rgba/oklch, composite, WCAG ratio -- helper
- [x] `src/lib/contrast-pairs.ts` -- exported `CONTRAST_PAIRS` (fg, bg, role text|large|ui) from DESIGN.md table -- single list for story 8
- [x] `src/app/globals.css` -- darken `--fg-3`, `--fg-4`, `--accent-brand` (small-text use), fix `--accent-fg`/warning pairs as needed, define `--fg-on-accent`, add `--danger-fg`, both themes -- E6
- [x] `src/app/globals.css` + cover hero component(s) (locate under `src/components/arrivo/`) -- add top scrim so crumb/status text passes on light covers; add `--badge-success-bg/fg`, `--toggle-knob`, `--overlay-scrim` tokens and switch the success Badge variant, toggle and overlays to them -- decisions 2, 3
- [x] `src/components/ui/*`, usages -- use `--danger-fg` where a danger fill carries text; no other component churn
- [ ] Before/after screenshots (light and dark) for the person's approval

**Acceptance Criteria:**

- E6: WHEN the contrast test runs, the system shall pass every pair in `CONTRAST_PAIRS` in light and dark at its threshold.
- E6: WHEN a token a pair names is missing, the test shall fail naming it.
- E6: WHEN `--fg-on-accent` is read, it shall resolve in both themes.
- E6: The `--danger-fg` token shall exist in both themes and pass on `--danger`.
- E6: WHEN a light cover carries crumb or status text, the scrim shall bring it to 4.5:1 (or 3:1 if large).
- E6: IF the person has not approved the before/after screenshots, THEN the story is not done.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| ------- | ------- | ----- | -------- |
| U+FFFD in two globals.css comments (blind) | low | patch | Bytes EF BF BD confirmed; replaced with `-`. |
| No pair for primary/primary-foreground/muted-foreground, both changed here (gap, blind, edge) | medium | patch | Reverting those literals kept the test green; pairs added, pass. |
| feature-map IGNORE entries under healthcheck comment (blind) | low | patch | Moved to own comment block. |
| text-destructive on 10%/20% tint unpinned (gap, edge) | maybe-false | defer | Needs ratio check of `--destructive` over tint; pre-existing usage. |
| fg-4 as text on surface/surface-2; fg-2 on surface/accent-soft; accent-brand on accent-soft (blind) | maybe-false | defer | DESIGN.md table drove the list; fg-4 on surface likely ~4.2:1. |
| `--input`/`--border` stay 8% alpha, line-strong pair "where" text (blind, edge) | medium | defer | Decision 1 scoped to `line-strong`; shadcn tokens pre-existing. |
| cover-text-dim/sub unpaired; hero text outside top scrim (gap, edge, intent) | low | defer | Hero text sits under the 0.75 bottom scrim, not the lightest-cover top; needs a pair against `--cover-scrim`. |
| warning Badge variant hard-coded (blind) | low | defer | Pre-existing; decision 3 listed success only. |
| Overlay pair dims bg, not fg (blind, edge, intent) | low | rejected | Pair exists to register `overlay-scrim` per decision 3; fix adds complexity. |
| `--danger-fg` unused (gap, edge, blind, intent) | false | rejected | No danger-fill text element exists; plan task is conditional. |
| Reader brittleness, float compare, oklch units, scrim DOM-order, UI-token render tests, subsumed Ui pairs | low | rejected | Unlikely to be hit; fixes add guards. |
| Screenshots/approval absent | n/a | step-05 | Process gate, not a code defect. |

## Design Notes

Pairs come from the arrivo-mobile DESIGN.md Contrast table; the test is the source of truth, DESIGN.md "today" ratios are advisory. Darken `--fg-3/--fg-4` minimally to pass on the worst listed surface (`accent-soft`, `surface-2`) so one value serves all.

## Verification

**Commands:**

- `npx vitest run src/lib/contrast.test.ts` -- expected: pass
- `npm run lint` and `npx tsc --noEmit` -- expected: clean
- `npm run test:e2e:affected` -- expected: pass

**Build-validator result:** Lint PASS, TypeScript PASS, build PASS, coverage PASS (643 files, 10525 tests; lines 98.6%, branches 95.12%, functions 98.01%), affected E2E (scope full) PASS 1552/1552. Open: before/after screenshots and person approval (story not done until approved). `--danger-fg` defined and tested, no consumer yet (no danger-filled text exists).

**Manual checks (if no CLI):**

- Compare before/after screenshots of key screens in light and dark; person approves.
