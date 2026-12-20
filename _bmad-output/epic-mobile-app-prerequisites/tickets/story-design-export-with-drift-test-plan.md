---
title: "Design export with drift test"
type: feature
ticket: "8"
created: "2026-12-19"
status: built
baseline_revision: "36662c6d90c38c0d2829529d041c467a161a2e51"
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
  - src/lib/contrast.ts
  - src/lib/contrast-pairs.ts
  - src/lib/size-tokens.ts
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E7

**Problem:** The mobile app must copy its look from the web, but the web's tokens live in CSS, TS constants and Tailwind variables React Native cannot parse (`var()`, `oklch()`, `hsl()`, `color-mix()`, `rem`, `calc()`), and the fonts are latin-subset variable woff2 files. Nothing keeps a copy from drifting.

**Approach:** A pure builder resolves the sources into `design/tokens.json` (sRGB `#RRGGBBAA`, px only, CSS names kept, `formatVersion`, JSON schema). A script writes it. A Vitest drift test rebuilds from the live sources and fails on any difference or any unparseable value. A one-off script instances static TTFs per weight from the upstream full-charset variable fonts into `design/fonts/` with OFL licences, committed so the test needs no network.

## Boundaries & Constraints

**Always:** Sections are `colors.light`, `colors.dark`, `text`, `radius`, `shadows`, `status`, `covers`, `fonts`, plus the contrast pair list from `CONTRAST_PAIRS`. Colours are `#RRGGBBAA`; lengths are unscaled px numbers. Weight set comes from `FontWeightScale`, sizes from `TextSizeScale`, `textScale` is `{small: 1, medium: 1.125, large: 1.25}` read from `globals.css`. Fonts are static TTF named `<Family>-<Weight>.ttf`, one per weight in the set, for Manrope, DM Sans and JetBrains Mono, each family with its `OFL.txt`. A change of export shape bumps `formatVersion`.

**Never:** Change a token value, `globals.css` colour, component or the web runtime. Build the app's `src/theme/`. Add a runtime font dependency or fetch fonts in a test or build. Hand-edit `design/tokens.json`. Touch story 10 (refactor sweep). Merge to `main`: branch `story/design-export-with-drift-test` off `feat/mobile-app-prerequisites`, PR base is that branch.

## I/O & Edge-Case Matrix

| ID  | Scenario           | Input / State                                       | Expected Output / Behavior                                   | Error Handling                              |
| --- | ------------------ | --------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------- |
| E7  | Clean checkout     | committed `design/` and sources                     | builder output equals committed `tokens.json`                | n/a                                         |
| E7  | Token drift        | `--fg-3` changed in `globals.css`, no regenerate    | drift test fails naming the differing key and the command    | message says run `npm run design:export`    |
| E7  | Source drift       | a cover colour, tint or chart colour changes in TS  | drift test fails                                             | same                                        |
| E7  | Unparseable value  | any string value with `var(`, `oklch(`, `hsl(`, `color-mix(`, `calc(`, `rem` or `%` | test fails naming the path                    | builder throws on unresolvable token        |
| E7  | Missing font       | a family or weight file absent or misnamed          | test fails naming the file                                   | n/a                                         |
| E7  | Schema             | `tokens.json` violates `tokens.schema.json`         | test fails with the validation path                          | n/a                                         |

</frozen-after-approval>

## Code Map

- `src/lib/contrast.ts` -- `parseColor` (hex, rgb/rgba, oklch), `readTokens(css, theme)`, `resolveToken`; reuse. Add `hsl()` parse (chart tokens are `hsl()`) and an `Rgba` to `#RRGGBBAA` formatter here, with tests in `contrast.test.ts`.
- `src/lib/contrast-pairs.ts` -- `CONTRAST_PAIRS`; export verbatim as `contrast.pairs` (fg, bg, layers, role, where).
- `src/lib/size-tokens.ts` -- `TextSizeScale`, `FontWeightScale`; `--fs-<n>` and `--fw-*` names are the export keys. `IconSize` stays out.
- `src/app/globals.css` -- `:root`/`.dark` colour tokens (L139-300), shadcn semantic, sidebar and `--chart-*` tokens, `--shadow-1..3` (comma-separated layers), `--radius: 0.625rem` plus `@theme` `--radius-sm|md|lg|xl` calc offsets (L26-29), `html[data-font-size]` scales, `body` line-height 1.55 (L361), `.cover-pattern-*` rules (stripe 28/56 px at 0.07 alpha black light and white dark, blur 6; dots 1.5 px radius, 16 px grid, 0.1 alpha), gradient tokens `--cover-scrim`, `--cover-scrim-top` (uses `color-mix`).
- `src/lib/utils.ts:225-259` -- `GRAPHIC_COVER_COLORS` (`var(--color-<hue>-400)`, resolved from `node_modules/tailwindcss/theme.css`), `GRAPHIC_COVER_PATTERNS`, `GRAPHIC_COVER_ICONS`.
- `src/lib/trip-tints.ts` -- `TRIP_TINTS` (oklch light/dark per name); not `getAvatarTint` (computed, not a token).
- `src/lib/budget.ts:21` -- `CATEGORY_CHART_COLORS` (`var(--chart-N)`): export the category-to-chart-token map plus resolved light/dark colours.
- `src/app/layout.tsx:11-32`, `src/app/fonts/` -- web keeps its latin woff2; not changed. Licences there are the model for `OFL.txt`.
- `tests/e2e/feature-map.mjs:2060,2150` -- `size-tokens.ts` in one list, `contrast*.ts` under "Imported only by their unit test until the design export (story 8) uses them"; register new files in IGNORE and drop that stale comment.
- `scripts/feature-map.test.mjs` -- fails on an unclassified `src/lib/**` file or dead map path.
- `.prettierignore` -- add `design/`. `package.json` -- add scripts `design:export`, `design:fonts`; `tsx` is already a devDependency, `ajv` is present in `node_modules` (declare it as a devDependency if not direct).
- Not to touch: `src/app/fonts/*`, `src/lib/trip-tints.ts`, `budget.ts`, `utils.ts` values.

## Tasks & Acceptance

**Execution:**

- [x] `src/lib/contrast.test.ts` -- first: `hsl()` parse cases, `Rgba` to `#RRGGBBAA` (alpha rounding, clamping) -- failing-first
- [x] `src/lib/contrast.ts` -- add `hsl()` parsing and `toHex8` formatter
- [x] `src/lib/design-export.test.ts` -- first: builder unit cases (rem to px, shadow layer parse, gradient and `color-mix` stop parse, text scale read, alias resolution, unresolvable token throws, every output string passes the RN-parseable check), the drift test (rebuild equals committed file, message names key and regen command), schema validation with ajv, and the fonts check (every family x weight file exists, valid sfnt header, licence present) -- failing-first
- [x] `src/lib/design-export.ts` -- pure `buildDesignExport({css, tailwindTheme})` and `DESIGN_EXPORT_FORMAT_VERSION`
- [x] `design/tokens.schema.json` -- JSON schema for the export, `formatVersion` const
- [x] `scripts/generate-design-export.ts` -- reads `globals.css` and Tailwind theme, calls the builder, writes `design/tokens.json` (2-space JSON, trailing newline); `package.json` script `design:export`
- [x] `scripts/build-design-fonts.py` -- `uv run` script (inline deps `fonttools`): download `Manrope[wght]`, `DMSans[opsz,wght]`, `JetBrainsMono[wght]` and `OFL.txt` from `google/fonts` at a pinned commit, instance each weight in `FontWeightScale` (DM Sans `opsz` pinned to 14), set name table, write `design/fonts/<Family>-<Weight>.ttf` and `OFL-<Family>.txt`; `package.json` script `design:fonts`
- [x] `design/tokens.json`, `design/fonts/**` -- generated and committed
- [x] `.prettierignore`, `tests/e2e/feature-map.mjs` -- ignore `design/`; classify `design-export.ts` and the generator as no-E2E (drop the stale "until story 8" comment)
- [x] `docs/design-export.md` -- what the export is, how to regenerate (`design:export`, `design:fonts`), the `formatVersion` bump rule, that arrivo-mobile copies it from a tagged release

**Acceptance Criteria:**

- E7: WHEN `npm run design:export` runs on a clean checkout, the system shall leave `design/tokens.json` byte-identical.
- E7: WHEN a token in `globals.css` changes and the export is not regenerated, the drift test shall fail.
- E7: WHEN `tokens.json` is read, no string value shall contain `var(`, `oklch(`, `hsl(`, `color-mix(`, `calc(` or `rem`, every colour shall match `^#[0-9A-Fa-f]{8}$`, and it shall validate against `tokens.schema.json`.
- E7: WHEN `design/fonts` is listed, it shall hold one TTF per weight in `FontWeightScale` for each of the three families and each family's OFL licence.
- E7: WHEN the drift test runs, the system shall make no network request.

## Implementation Notes

## Plan Change Log

## Review Triage Log

- medium / patch -- `rem`/`%` check matched any word ("reminder"): verified at design-export.ts UNPARSEABLE; anchored to digit-prefixed units, test added.
- medium / patch -- fonts checked only for sfnt header (verification-gap): test now rejects `fvar` and checks OS/2 `usWeightClass` equals declared weight.
- low / patch -- `parseHsl` hue `-1e-17` indexes sectors[6]: `% 6` guard, test added.
- low / patch -- `readRule` drops a final declaration without `;`: regex accepts end of rule, test added.
- low / patch -- weak `toThrow` assertions (stripe, escape case) tightened.
- low / patch -- doc said keys never carry `--`; `covers.colors` keys do: doc corrected.
- low / defer -- dark-only pattern display/blur and scrim overrides ignored: no such override in globals.css today.
- low / defer -- schema lacks required keys and light/dark key parity; font script has no timeout/pinned fonttools; Tailwind theme path fixed; ajv 6 EOL; no spacing/touch-target tokens: not required by the intent.
- false -- `OFL.txt` rename, extra sections (`categories`, `thresholds`): additive, documented, schema-pinned; `textScale` key is `text.scales` (documented).
- false -- generator untested: it calls the same `serializeDesignExport` the drift test asserts against.

## Design Notes

Rem lengths use the browser default 16 px root, so `--radius` is 10 px and `radius.sm|md|lg|xl` are 6, 8, 10, 14. Text sizes are unscaled base px (`fs-13-5`: 13.5) because the app multiplies by `textScale` once (AD-22). Gradient tokens export as `{angle, stops:[{color, position}]}`, with `color-mix(in srgb, C p%, transparent)` resolved to C with alpha times p. Translucent colours keep their alpha in `#RRGGBBAA`; they are not pre-composited. Covers include the Tailwind palette colours by their `graphic:` CSS name, so the app can resolve a stored `graphic:var(--color-indigo-400)/...` string.

`status.success` maps the `--badge-success-*` tokens (light and dark) and `status.sheetBackdrop` maps `--overlay-scrim`. Keep the builder one pure function over strings so tests need no filesystem.

## Verification

**Commands:**

- `npx vitest run src/lib/contrast.test.ts src/lib/design-export.test.ts scripts/feature-map.test.mjs` -- expected: pass
- `npm run design:export && git diff --exit-code design/tokens.json` -- expected: no diff
- `npm run lint` and `npx tsc --noEmit` -- expected: clean
- `npm run test:e2e:affected` -- expected: NONE or pass

**Build-validator result:** PASS. Lint pass, tsc pass (clean alone; races the build when concurrent), build pass, coverage 10575 tests, lines 98.64% branches 95.08%, affected E2E (scope full, package.json shared) 1552 passed.
