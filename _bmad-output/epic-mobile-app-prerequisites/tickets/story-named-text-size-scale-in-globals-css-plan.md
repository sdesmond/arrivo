---
title: "Named text size scale in globals.css"
type: refactor
ticket: "6"
created: "2026-12-18"
status: built
baseline_revision: "9395929c1fa12af7c79e9791b2882c1ff4c0c309"
route: full
route_source: auto
risk: medium
review: thorough
review_source: auto
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
context: ["src/app/globals.css", "src/lib/size-tokens.ts"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E5

**Problem:** About 298 inline `calc(Npx * var(--font-scale))` font sizes (125 files) repeat the scale rule by hand, and `globals.css` has only 7 of the sizes as `--fs-*` tokens, so the design export (story 8) and the lint rule (story 11) have no complete scale to read.

**Approach:** Define every size in use as a `--fs-*` token in `globals.css` that already includes `--font-scale`, then codemod the components to `var(--fs-*)` with no visual change. Weights are story 11's job, not this one.

## Boundaries & Constraints

**Always:** Rendered font sizes stay identical at all three `data-font-size` settings (small 1, default 1.125, large 1.25). Token names are `--fs-<base px>` (`.` becomes `-`: `--fs-10-5`); the 7 existing semantic tokens stay and alias the numeric ones.

**Never:** Change weights (story 11) or colors (story 7). Add the lint rule (story 11). Touch the design export (story 8). Change `IconSize` values. Introduce arbitrary Tailwind values.

## I/O & Edge-Case Matrix

| ID  | Scenario                  | Input / State                                              | Expected Output / Behavior                              | Error Handling                              |
| --- | ------------------------- | ---------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------- |
| E5  | Default scale             | `--font-scale: 1.125`, token `--fs-13`                     | Computed `font-size` is 14.625px, as before             | No error expected                           |
| E5  | Scale changed on `<html>` | `data-font-size="large"` or inline `--font-scale` on html  | Every `--fs-*` size rescales                            | No error expected                           |
| E5  | Inline calc reintroduced  | A src file holds `calc(Npx * var(--font-scale))`           | Guard test fails naming the file                        | Fix by using the matching `--fs-*` token    |

</frozen-after-approval>

## Code Map

- `src/app/globals.css` (lines 86-104) -- `--font-scale` and the 7 semantic `--fs-*` tokens (unscaled base px). Redefine as scaled; add the numeric scale. `--font-scale` is overridden on `html[data-font-size]` (same element as `:root`, so token `calc()` resolves correctly).
- `src/lib/size-tokens.ts` -- `IconSize` only; add the exported scale list (base px values) here as the single TS source for the guard test and story 8's export.
- `src/lib/size-tokens.test.ts` -- add scale-vs-CSS and no-inline-calc guard tests.
- Used base sizes (count): 9(6) 9.5(3) 10(5) 10.5(19) 11(25) 11.5(2) 12(51) 12.5(13) 13(76) 13.5(7) 14(32) 15(5) 16(2) 18(3) 20(4) 22(6) 26(3) 28 32 36 52.
- Semantic form `calc(var(--fs-x) * var(--font-scale))` in about 40 places (day-card-header, nav-item, place-row-*, reservation-*) becomes `var(--fs-x)`.
- Strings elsewhere: `src/components/arrivo/reservation-date-editor.tsx:22` `TEXT_SIZE`; props typed as fontSize strings (profile-avatar, time-picker, date-picker).
- `src/components/arrivo/arrivo-brand.tsx:33` -- `height: calc(${wordmarkHeight}px * var(--font-scale))` is a height, not a font size; leave as is.
- Tests asserting the old string: `profile-avatar.test.tsx`, `reservation-date-editor.test.tsx`, `reservation-row.test.tsx`, `ui/date-picker.test.tsx`, `ui/time-picker.test.tsx`.
- `tests/e2e/steps/reservations.steps.ts:417` -- sets `--font-scale` on one element; tokens resolve on `<html>`, so set it on `document.documentElement` (as `trip-notes.steps.ts:159` does).
- `tests/e2e/feature-map.mjs:2060` -- already maps `size-tokens.ts`; no new source files.

## Tasks & Acceptance

**Execution:**

- [x] `src/lib/size-tokens.test.ts` -- write guard tests first: every scale value has a `--fs-*` token in `globals.css`; no `calc(Npx * var(--font-scale))` or `calc(var(--fs-*) * var(--font-scale))` under `src` outside `arrivo-brand.tsx`; each token is `calc(<base>px * var(--font-scale))`
- [x] `src/lib/size-tokens.ts` -- export `TextSizeScale` (base px list) -- single TS source
- [x] `src/app/globals.css` -- numeric tokens `--fs-<n>`; semantic tokens alias them; update the comment
- [x] `scripts/` codemod (temporary, not committed) -- rewrite both patterns across `src` `.ts/.tsx`, then run prettier on changed files
- [x] five unit tests listed in Code Map -- expect `var(--fs-13)` etc.
- [x] `tests/e2e/steps/reservations.steps.ts` -- set the scale on `document.documentElement`

**Acceptance Criteria:**

- E5: WHEN `src` is scanned, no inline `calc(... var(--font-scale))` font size shall remain outside `arrivo-brand.tsx`.
- E5: WHEN `--font-scale` is 1.125, each `--fs-N` shall compute to `N * 1.125` px, and the same at 1 and 1.25.
- E5: WHEN the affected E2E suites run and screenshots are compared before and after on the trip page and Profile at three scales, no visual difference shall appear.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| Used `var(--fs-*)` never checked against defined tokens (verification-gap, blind, edge) | medium | patch | Typo or removed token silently falls back to inherited size; added usage-vs-definition test. |
| CSS tokens not checked against `TextSizeScale` (orphans) (blind, edge) | low | patch | Added set-equality test on numeric tokens. |
| globals.css header comment unclear (blind) | low | patch | Rewrote comment. |
| No computed-value test at three scales (verification-gap, blind, intent, edge) | low | reject | jsdom cannot resolve it; plan assigns it to affected E2E plus screenshot check. |
| Tokens resolve on `:root`, nested `--font-scale` ignored (intent, blind, edge) | false | reject | Only `<html>` sets it in src (grep); documented in comment and Design Notes. |
| doc-viewer lost `var(--font-scale, 1)` fallback (blind, edge) | low | reject | `:root` always sets `--font-scale`; unreachable. |
| Guard regex misses template literals, em/rem, reversed order, css (all) | low | reject | Matches the acceptance criterion; wider guard is story 11's lint rule. |
| Semantic alias targets unchecked (blind) | false | reject | Diff shows each alias equals its old px value. |
| `endsWith` exemption of arrivo-brand.tsx; plan record inconsistencies; alias comment layout (blind) | low | reject | Single such file; process notes, no code defect. |

## Design Notes

Tokens carry the scale (`--fs-13: calc(13px * var(--font-scale))` on `:root`), so call sites are `fontSize: "var(--fs-13)"`. Cost: the scale must be set on `<html>`, not a nested element; the app already does this.

## Verification

**Commands:**

- `npx vitest run src/lib/size-tokens.test.ts src/components/arrivo/reservation-row.test.tsx src/components/arrivo/reservation-date-editor.test.tsx src/components/arrivo/profile-avatar.test.tsx src/components/ui/date-picker.test.tsx src/components/ui/time-picker.test.tsx` -- expected: pass
- `grep -rnE "calc\(\s*[0-9.]+px\s*\*\s*var\(--font-scale\)" src` -- expected: no output
- `npm run test:e2e:affected` -- expected: pass

**Manual checks (if no CLI):**

- Compare screenshots before and after at small, default and large text on a trip page and Profile: expected identical.

**Build-validator result:** Pending.
