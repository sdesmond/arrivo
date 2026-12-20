---
title: "Refactor sweep"
type: refactor
ticket: "10"
created: "2026-12-19"
status: built
baseline_revision: "d7f894d067b083492d97582f327a66778b0f101d"
route: full
route_source: auto
risk: medium
review: thorough
review_source: auto
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Reviews of stories 7 and 8 and two repeated E2E failures left deferred items (`deferred-work.md`). They stay latent until swept.

**Approach:** One PR with three groups, user chose all (2026-12-19): (A) harden the design export, (B) close the contrast gaps the story 7 review deferred, (C) investigate the two repeated E2E failures and fix their cause. A is no-behaviour-change. B changes colours only as far as a failing pair needs. C changes tests only unless the cause is in product code.

## Boundaries & Constraints

**Always:** Branch `story/refactor-sweep` off `feat/mobile-app-prerequisites`; PR base is that branch, never `main`. Pin each B pair in `CONTRAST_PAIRS` before changing any token, then change the smallest token that makes it pass at 4.5:1 (3:1 for Ui). Regenerate `design/tokens.json` (`npm run design:export`) after any token change so the drift test stays green. No new `--fs-*`/`--fw-*` tokens.

**Never:** Rename tokens. Fix E2E flakes with ordering tags, serial runs or shared reseeding. Defer a C failure a third time without a recorded root-cause attempt. Change layout.

## I/O & Edge-Case Matrix

| ID  | Scenario               | Input / State                                              | Expected Output / Behavior                              | Error Handling                          |
| --- | ---------------------- | ---------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------- |
| A1  | Dark-only cover rule   | `.dark .cover-pattern-*` or scrim override in globals.css  | export carries the dark value; light unchanged          | builder throws on an unmapped override  |
| A2  | Key parity             | a token in `colors.light` missing from `colors.dark`       | drift test fails naming the key                         | n/a                                     |
| A3  | Schema                 | `tokens.json` lacks a required section                     | schema validation fails with the path                   | n/a                                     |
| B1  | New pair fails         | `text-destructive` on tint, fg-4/fg-2/accent-brand on surface-2/accent-soft, cover-text-dim/sub on scrim bottom | contrast test fails before the token fix, passes after | message names pair, theme, ratio |
| B2  | Input border           | `--input`/`--border` at 8% alpha                           | composite over bg/surface meets 3:1                     | n/a                                     |
| B3  | Warning badge          | `badge.tsx` warning variant uses `amber-*` classes         | uses `warning-ink`/`warning-soft` tokens, both themes   | n/a                                     |
| C1  | mfa recovery regen     | full-run load                                              | no 15s `waitForResponse` timeout at `mfa.steps.ts:41`   | root cause recorded if unreproducible   |
| C2  | packing section add    | full-run load                                              | `fill` never hits a detached input                      | same                                    |

</frozen-after-approval>

## Code Map

- `scripts/build-design-fonts.py` -- pin `fonttools`/`truststore` versions in the inline `dependencies`; add `timeout` to `urlopen` (L44).
- `scripts/generate-design-export.ts`, `src/lib/design-export.ts`, `src/lib/design-export.test.ts` -- builder and drift test; add dark override handling, key parity check, Tailwind theme path via `require.resolve`.
- `design/tokens.schema.json` -- add `required` keys; `design/tokens.json` is generated, never hand-edited.
- `src/lib/contrast-pairs.ts`, `src/lib/contrast.test.ts` -- pin new pairs (B1, B2); `src/lib/contrast.ts` already evaluates layers.
- `src/app/globals.css` -- tokens `--input`/`--border` (L216-217, L316-317), `--fg-4`, `--cover-text-dim/sub`, `--cover-scrim` (L175-178).
- `src/components/ui/badge.tsx:22` -- warning variant hard-coded amber classes.
- `tests/e2e/steps/mfa.steps.ts:35-42`, `tests/e2e/steps/packing-tab.steps.ts:353-385` -- C1 and C2 sites.
- `_bmad-output/epic-mobile-app-prerequisites/deferred-work.md` -- append C outcome only; do not edit existing entries.

## Tasks & Acceptance

**Execution:**

- [x] `src/lib/contrast.test.ts`, `src/lib/contrast-pairs.ts` -- add B1/B2 pairs first; record which fail -- tests lead
- [x] `src/app/globals.css`, `src/components/ui/badge.tsx` -- smallest token changes so every new pair passes; warning badge on tokens
- [x] `src/lib/design-export.ts`, `.test.ts`, `design/tokens.schema.json`, `scripts/generate-design-export.ts` -- A1-A3, then `npm run design:export`
- [x] `scripts/build-design-fonts.py` -- pinned deps, request timeout (A)
- [x] `tests/e2e/steps/mfa.steps.ts`, `packing-tab.steps.ts` -- reproduce under load (`--grep=@feat:mfa`/`packing-tab` with workers raised), fix step-side waits; if unreproducible record in `deferred-work.md` (C)

**Acceptance Criteria:**

- A1-A3: WHEN the design export builds from sources, the system shall equal the committed `design/tokens.json`, and a seeded drift, parity break or missing section shall fail the test.
- B1-B3: WHEN `contrast.test.ts` runs, every listed pair shall pass in light and dark at its threshold.
- C1-C2: WHEN both scenarios run in a full affected run, neither shall time out; or `deferred-work.md` holds the root-cause attempt.
- WHEN B changes a colour, the system shall change no token name and no layout.

## Implementation Notes

Colour changes (ratio before -> after):

- `--fg-4` light `#73736c` -> `#686861` (4.14 on surface-2, 3.96 on accent-soft -> >=4.5). Dark `#7a7e88` -> `#8e929d` (3.96 / 3.45 -> >=4.5).
- `--destructive` light `oklch(0.55 ..)` -> `oklch(0.43 ..)`: 3.98 on surface at the 10% tint and 3.31 at the 20% hover tint -> >=4.5 (0.5 only fixed the 10% tint). Dark unchanged.
- `--input` light `rgba(20,20,18,.08)` -> `.48`, dark `rgba(255,255,255,.07)` -> `.36` (1.18:1 -> >=3:1). New `--input-fill` keeps the old values; `bg-input/N` fills in button, checkbox, input, select, tabs now use `bg-input-fill/N`, so fills are unchanged. Outline button light border `border-border` -> `border-input`.
- `--border` light `rgba(20,20,18,.08)` -> `.48`, dark `rgba(255,255,255,.07)` -> `.36` (>=3:1), matching `--input`. Raised after the user approved the heavier default borders (`globals.css` applies `border-border` to every element). Pinned on bg and surface.
- New token `--cover-scrim-bottom-color` (same value, used by `--cover-scrim`); cover-text-dim/sub pass already.
- Warning badge now `--warning-soft`/`--warning-ink`.
- fg-2 and accent-brand on surface-2/accent-soft already passed.

Added `bgAlpha` and `themes` to `ContrastPair`, the export and the schema (optional, formatVersion stays 1). C: see deferred-work.md.

## Plan Change Log

## Review Triage Log

## Design Notes

B may move several tokens; each ratio and the old/new value goes in Implementation Notes so the user can review the colour change. Raised risk to medium for that reason. If a B fix would visibly redesign a surface, stop and ask rather than guess.

## Verification

**Commands:**

- `npx vitest run src/lib/contrast.test.ts src/lib/design-export.test.ts` -- expected: pass
- `npm run test:e2e:affected` -- expected: pass

**Build-validator result:** lint PASS, tsc PASS, build PASS, coverage PASS (10589 tests; lines 98.64%), E2E PASS (scope full, 1552 passed).

| # | Lens | Finding | Verdict | Route | Evidence |
| - | ---- | ------- | ------- | ----- | -------- |
| 1 | gap, edge | `switch.tsx:17`, `button-group.tsx:70` still use `bg-input`, now border-strength | medium | patch | grep confirms both consumers; plan says fills unchanged |
| 2 | gap | Light destructive 20% hover tint on badge unpinned | medium | patch | `badge.tsx` destructive has `[a]:hover:bg-destructive/20`; only 0.1 pair exists |
| 3 | blind, gap, edge | Schema test named "accepts" asserts only rejection; `themes`/`bgAlpha` bounds untested | low | patch | direct correction |
| 4 | blind | `themeColors.required` omits border, input, input-fill, destructive, cover-scrim-bottom-color | low | patch | direct correction |
| 5 | edge | `findColorKeyGaps` comment disagrees with return strings | low | patch | direct correction |
| 6 | blind, intent, edge | `--border` (8% alpha) unchanged and unpinned though B2 names it | medium | patch | Done after the user approved the heavier borders: `--border` raised to 3:1 and pinned. No deferral |
| 7 | blind, edge, intent | plan `built` with empty `review` | low | false | Review ran this step; frontmatter now records it |
| 8 | edge, gap | mfa `submitCode` hangs on `sign_in_expired` (form unmounts) | low | false | No caller expects that status (401, 429 only); a hang would fail loudly |
| 9 | blind | 429/5xx may not reset form | false | false | `mfa-code-form.tsx:58` resets in catch for every failure |
| 10 | edge | packing `getByText("New section")` strict-mode, `toPass` tuning | maybe-false | reject | Passed in full E2E run; would be low even if true |
| 11 | blind, edge | `assertDarkCoverRulesMapped` misses other selector forms | low | reject | No such CSS exists; fix adds regex complexity |
| 12 | blind, edge | `bgAlpha` range / empty `themes` runtime guard in `evaluatePair` | low | reject | Schema rejects both; pairs are static source |
| 13 | blind, edge | Python script: no retry, no except, pins unverifiable | low | reject | Pins come from uv resolution; developer-run script, fails loudly |
| 14 | blind, intent | Visual change of `--input` consumers elsewhere (`border-input`, `var(--input)`) and outline border | low | reject | Darker form-control borders are the intended B2 fix; goes in PR description |
| 15 | blind, intent | `formatVersion` stays 1 with new optional fields | low | reject | Fields optional, additive |
| 16 | intent | A1 output column says dark scrim "carried"; builder throws | low | reject | Matches error column; export holds one scrim for both themes |
