---
title: "Named font weight set, and a lint rule for both scales"
type: refactor
ticket: "11"
created: "2026-12-19"
status: built
baseline_revision: "a7c5b24243459af888537fb4060b4193d95cf0e5"
route: full
route_source: auto
risk: medium
review: thorough
review_source: auto
lenses_ran: ["blind-hunter","edge-case-hunter","verification-gap","intent-alignment"]
review_loop_iteration: 0
context: ["src/app/globals.css", "src/lib/size-tokens.ts", "eslint.config.mjs"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E5

**Problem:** 107 inline `fontWeight` literals (71 files) repeat the weight by hand, and `globals.css` names no weights, so story 8's design export cannot know which per-weight font files to ship. Nothing stops new inline sizes or weights from creeping back.

**Approach:** Define the weights in use (400, 500, 600, 700, 800) as `--fw-*` tokens in `globals.css`, codemod every inline weight to `var(--fw-*)` with no visual change, migrate the 17 other inline `fontSize` values (`rem`, bare px) to the nearest `--fs-*` token, and add an ESLint rule rejecting any inline `fontSize` that is not `var(--fs-*)` and any inline `fontWeight` literal in `src`. Decision (user, 2026-12-19): sizes that moved from `rem`/px to a scaled token may change slightly at the default and large settings; `clamp(...)` in `trip-detail-hero.tsx:118` and the SVG sizes in `donut-chart.tsx` keep an `eslint-disable` with a reason.

## Boundaries & Constraints

**Always:** Rendered weights stay identical. Token names: `--fw-regular` 400, `--fw-medium` 500, `--fw-semibold` 600, `--fw-bold` 700, `--fw-extrabold` 800. Ternary weights (`x ? 600 : 400`) become `x ? "var(--fw-semibold)" : "var(--fw-regular)"`.

**Never:** Change sizes already tokenized by story 6, colors (story 7), or the design export (story 8). Rewrite Tailwind `font-*` classes. Add weights not in use. Add new `--fs-*` tokens: each `rem`/px size maps to the nearest existing one.

## I/O & Edge-Case Matrix

| ID  | Scenario                    | Input / State                                  | Expected Output / Behavior                          | Error Handling                           |
| --- | --------------------------- | ---------------------------------------------- | --------------------------------------------------- | ---------------------------------------- |
| E5  | Inline weight reintroduced  | `fontWeight: 600` or `"700"` in a `src` file   | `npm run lint` fails with a message naming `--fw-*` | Use the matching `--fw-*` token          |
| E5  | Inline size reintroduced    | `fontSize: "0.875rem"` or `fontSize: 13`        | `npm run lint` fails with a message naming `--fs-*` | Use the matching `--fs-*` token          |
| E5  | Token usage                 | `fontWeight: "var(--fw-semibold)"`             | Lint passes; computed weight 600                    | No error expected                        |

</frozen-after-approval>

## Code Map

- `src/app/globals.css` (~86-125) -- `--fs-*` tokens live in `:root`; add `--fw-*` beside them. Raw weights at lines 329 (`h1-h6`, 600) and 514 (`.seg-item`, 500): switch to the tokens for consistency.
- `src/lib/size-tokens.ts` -- exports `TextSizeScale`; add `FontWeightScale` (name to value map) as the TS source for guard tests and story 8's export.
- `src/lib/size-tokens.test.ts` -- add: every `FontWeightScale` entry has a matching `--fw-*` token in `globals.css` (set equality); no `fontWeight: <number|string literal>` remains under `src`; every used `var(--fw-*)` is defined.
- `eslint.config.mjs` (~106-117) -- the `src/**` block already holds one `no-restricted-syntax` array (`use server`). Append the new selectors to that array; a second block would replace it.
- Inline weights: 107 uses in 71 files under `src/app/(app)/**` and `src/components/**`. Literal counts: 600 x44, 500 x34, 700 x21, 800 x2, 400 x1, ternaries x4 (`travel-history/page-client.tsx:75`, `trip-detail-tab-bar.tsx:35`, `checklist-item.tsx:277`, `map-tab.tsx:373`).
- `src/components/arrivo/map-tab.tsx:93` -- imperative `badge.style.fontWeight = "700"`; set `"var(--fw-bold)"`. Add selector coverage for the `style.fontWeight =` assignment.
- `src/components/arrivo/reservation-row.test.tsx:274,698` -- `toHaveStyle({ fontWeight: 600 })` must expect `var(--fw-semibold)`. Check other tests that assert weights.
- Tailwind `font-medium|semibold|bold|normal` classes (88 uses) -- not inline weights; leave. Tailwind maps them to the same numbers.
- `tests/e2e/feature-map.mjs:2060` -- `size-tokens.ts` already mapped; no new source files. Run `npm run test:e2e:affected`.

## Tasks & Acceptance

**Execution:**

- [x] `src/lib/size-tokens.test.ts` -- write guard tests first (see Code Map); they fail until the codemod runs
- [x] `src/lib/size-tokens.ts` -- export `FontWeightScale`
- [x] `src/app/globals.css` -- add `--fw-*` tokens; use them for lines 329 and 514
- [x] `scripts/` codemod (temporary, not committed) -- rewrite literal and ternary `fontWeight` in `src` `.ts/.tsx` (excluding `*.test.*`), then prettier on changed files
- [x] `src/components/arrivo/map-tab.tsx` -- imperative weight assignment
- [x] tests that assert weights (`reservation-row.test.tsx` and any others the grep finds) -- expect `var(--fw-*)`
- [x] the 17 inline `fontSize` sites (grep `fontSize: *[0-9"']` minus `var(--fs`) -- nearest `--fs-*` token; add `eslint-disable-next-line` with a reason on the `clamp` and donut SVG sites
- [x] `eslint.config.mjs` -- add restricted-syntax selectors: `fontWeight` property or `style.fontWeight` assignment with a literal value; `fontSize` property or `style.fontSize` assignment whose literal is not `var(--fs-*)`; selectors also match literals inside ternary branches (`x ? 600 : 400`)
- [x] `src/lib/size-tokens.test.ts` -- rule test: run ESLint's `Linter` with the project's selectors on snippets (literal weight, ternary weight, `style.fontWeight =`, rem/px size, `var(--fs-13)`, `var(--fw-bold)`) and assert which report; keeps the rule from rotting

**Acceptance Criteria:**

- E5: WHEN `npm run lint` runs on a `src` file with an inline `fontWeight` literal, it shall fail with a message naming `--fw-*`.
- E5: WHEN `src` is scanned, no inline `fontWeight` number or numeric string, and no `fontSize` outside `var(--fs-*)` except the two documented `eslint-disable` sites, shall remain.
- E5: WHEN the affected E2E suites run, no failure shall appear that the base branch does not also show.

## Implementation Notes

- Rule test lives in `scripts/eslint-font-tokens.test.mjs` (real ESLint config, virtual `src` file), not `size-tokens.test.ts`; selectors live in new `eslint-font-selectors.mjs`, spread into `eslint.config.mjs`.
- Size remaps: `0.8rem`/`0.8125rem` to `--fs-13`, `0.875rem` to `--fs-14`, `1.875rem` (30px, tie) to `--fs-28`. Three `eslint-disable` comments: hero `clamp`, donut SVG 20 and 12.
- Codemod was temporary (`C:/tmp/codemod-fw.mjs`), not committed.

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| Mojibake in `size-tokens.ts:27` doc comment | low | patch | Confirmed by grep: replacement char present. |
| Selectors miss nested ternary, `\|\|`/`??`, quoted keys (`"fontWeight": 600`) | medium | patch | Selectors match `key.name` and direct/one-level ternary `Literal` only; a literal weight in those forms passes lint and the regex guard. |
| Regex guard in `size-tokens.test.ts` misses ternary else-branches, multi-line, `style.fontWeight = 700` | medium | patch | Regex only matches a number directly after `:`/`=`/first `?`. |
| `reservation-row.test.tsx` `toHaveStyle` with `var()` may pass vacuously in jsdom | medium | patch | jsdom/cssstyle can drop `var()` for `font-weight`, leaving both sides empty; assert the `style` attribute instead. |
| `match[1] in FontWeightScale` accepts prototype keys | low | patch | `--fw-constructor` would count as defined; one-word fix with `Object.hasOwn`. |
| 3 `eslint-disable` comments vs AC "two sites" | low | rejected | Two logical exceptions (hero clamp, donut SVG); donut needs one disable per `fontSize`. Wording only, no code defect. |
| `fontSize` JSX attribute / `setProperty` unguarded; `inherit`/`null` rejected; rule hits non-style objects | low | rejected | Not reachable in current `src` (lint passes); fixes add selector complexity beyond the intent's "inline fontSize/fontWeight". |
| Plan/implementation drift (rule test in `scripts/`, new `eslint-font-selectors.mjs`, tasks unticked) | low | rejected | No code defect; recorded in Implementation Notes. |
| `eslint-font-selectors.mjs` not in feature-map | false | rejected | Lint-only module, no E2E surface; `feature-map.test.ts` passed in coverage run. |
| `map-tab.tsx` `style.fontWeight = "var(--fw-bold)"` may be ignored | false | rejected | Browsers accept `var()` in inline style assignment; jsdom limitation only. |
| `metric-row` 30px to `--fs-28` tie-break undocumented | low | rejected | Accepted by the user's 2026-12-19 decision; noted in PR description. |
| ESLint test slow/brittle; no `--fs-*` defined-check; CSS `font-size: 14px` unguarded; donut disable covers `fontWeight` on same line | low | rejected | Pre-existing or negligible; fixes add complexity. |

## Design Notes

Tokens are plain numbers (`--fw-semibold: 600`), so `fontWeight: "var(--fw-semibold)"` computes to the same weight. The weight set decides which per-weight font files story 8 ships, so adding a weight later is a deliberate token addition, not a stray literal. Dropping 800 (two uses) would change rendering and is left to a later decision.

## Verification

**Commands:**

- `npx vitest run src/lib/size-tokens.test.ts src/components/arrivo/reservation-row.test.tsx` -- expected: pass
- `grep -rnE "fontWeight: *[0-9\"']" src --include=*.tsx --include=*.ts` -- expected: no output
- `npm run lint` -- expected: pass
- `npm run test:e2e:affected` -- expected: pass

**Build-validator result:** PASS. Lint pass; TypeScript pass; production build pass; coverage pass (642 files, 10,496 tests; lines 98.61%, functions 97.99%, branches 95.11%); affected E2E pass (scope full, 1,552 passed, 12.1m). Note: the plan grep `fontWeight: *[0-9"']` also matches `fontWeight: "var(`; the guard test and lint rule are the real check.

**PR base:** `story/named-text-size-scale` until PR 731 merges, then retarget to `feat/mobile-app-prerequisites` (epic Notes).
