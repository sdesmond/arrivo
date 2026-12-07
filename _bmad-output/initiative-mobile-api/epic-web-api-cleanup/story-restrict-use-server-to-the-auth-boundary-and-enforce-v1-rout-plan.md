---
title: "Restrict use-server to the auth boundary and enforce v1 route coverage"
type: "chore"
ticket: "3"
created: "2026-12-07"
status: "built"
baseline_revision: "b3677301dbc50ef83fdb60a8de8f8724e8fe15fc"
route: "full"
route_source: "auto"
risk: "medium"
review: "quick"
review_source: "pinned"
lenses_ran: ["quick"]
review_loop_iteration: 0
followup_review_recommended: false
context: ["{project-root}/AGENTS.md", "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
warnings: []
deferred:
  - summary: >-
      E2E "Removing the current browser signs it out and expires both cookies" failed once, with the follow-up
      /api/v1/me answering 200 instead of 401.
    evidence: |-
      1 of 1444 on the first full run; the feature alone passed 27/27 and the next full run passed 1444/1444.
      This diff changes no runtime code. Unverified guess: a request in flight during removal restores the
      session cookie the proxy re-issues. Capturing the cookies on a failing run would settle it.
    location: >-
      tests/e2e/steps/api-account-security.steps.ts:86
    severity: medium (unverified)
---

<intent-contract>

## Intent

**Problem:** Nothing stops a new server action or a new non-v1 API route from undoing the migration to `/api/v1`; the only guard scans two folders (retro F6).

**Approach:** Lint `"use server"` everywhere in `src` except the four auth-boundary files, and make `feature-map.test.mjs` require every v1 route to map to a feature and pin the non-v1 routes to a fixed list.

## Boundaries & Constraints

**Always:** Allowlist is exactly `src/app/(auth)/actions.ts`, `src/app/account-setup/actions.ts`, `src/app/account-reset/actions.ts`, `src/app/account-recovery/actions.ts`, marked temporary until phase 6a. Non-v1 routes under `src/app/api` are exactly `auth/[...nextauth]`, `health`, `storage/[...path]`, `trips/[tripId]/events`, `users/me/events`.

**Never:** No production runtime change. No change to `tests/e2e/server-action.ts` or its lint restrictions (story 4). No change to `admin-routes-invariant.test.ts`. No AGENTS.md rewrite beyond the sentence this change makes false.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| File-level directive | `"use server"` atop a non-allowlisted `src` file | lint error naming the allowlist | No error expected |
| Inline directive | `"use server"` inside a function | same lint error | No error expected |
| Allowlisted file | either form in one of the four files | no error from this rule | No error expected |
| Not a directive | the string in a comment or an ordinary expression | no error | No error expected |
| Unregistered v1 route | v1 route matching no `FEATURE_MAP` glob, even if shared or ignored | test fails naming it | No error expected |
| New non-v1 route | route under `src/app/api` outside v1 and the list | test fails naming it | No error expected |

</intent-contract>

## Code Map

- `eslint.config.mjs` -- flat config. Add a block for `src/**/*.{js,jsx,mjs,ts,tsx}` with `ignores` for the four files, using `no-restricted-syntax` selector `ExpressionStatement[directive='use server']` (checked: catches both forms). The existing `no-restricted-syntax` block covers only `tests/e2e/**`, so they do not override each other.
- `scripts/feature-map.test.mjs` -- replace the `no app server action is unmapped` test and its `APP_DIR`; keep the `src/app/api` classification test. All 90 current v1 routes already match a `FEATURE_MAP` glob.
- `src/lib/api/group-c-invariants.test.ts` -- delete the `no legacy server actions behind group C pages` describe and `profileSources`, `enrollmentSources`; keep the enrollment allowlist tests.
- `AGENTS.md` -- "E2E Segmentation" names the `(app)` server-action clause.

## Tasks & Acceptance

**Execution (tests first):**

- [x] `scripts/eslint-use-server.test.mjs` -- new; run `ESLint#lintText` with the repo config and virtual file paths for every matrix lint row, including all four allowlisted paths.
- [x] `scripts/feature-map.test.mjs` -- replace the server-action clause with a v1 route clause built on a function that takes route paths, so fixtures prove both failures and the real tree passes; also assert each listed non-v1 route still exists.
- [x] `eslint.config.mjs` -- add the rule and temporary allowlist.
- [x] `src/lib/api/group-c-invariants.test.ts` -- remove the folder-scan guard.
- [x] `AGENTS.md` -- describe the v1 route clause and the lint allowlist.

**Acceptance Criteria:**

- Given the finished tree, when `npm run lint` runs, then it passes.
- Given a `"use server"` file added outside the allowlist, when lint runs, then it fails.

## Implementation Notes

Story branch: `story/12-3-use-server-allowlist`, stacked on `story/12-2-update-notice-api-v1` because the route list needs the legacy admin route gone. Rebase onto `feature/api-v1` once story 2 merges. PR base: `feature/api-v1`.

## Plan Change Log

## Review Triage Log

### 2026-12-07 — Review pass

- verdicts: 3 findings — high 0, medium 0, low 2, false 1, maybe-false 0
- findings:
  - `[low]` `[patch]` Lint glob skipped `.cjs`, `.mts` and `.cts` under `src` — added them to the glob and a test case for each (applied directly, not by the implementer).
  - `[low]` `[patch]` No clean validator run recorded — reran the whole gate after the rebase; all pass.
  - `[false]` `[reject]` Branch stacked on unmerged story 2 — story 2 merged as PR #665 and the branch is rebased onto `feature/api-v1`.

## Verification

**Commands:**

- `npx vitest run scripts/eslint-use-server scripts/feature-map src/lib/api/group-c-invariants` -- expected: pass
- `npm run lint` -- expected: pass
- `build-validator` -- expected: lint, TypeScript, coverage, build and affected E2E pass

**Build-validator result:** PASS. Lint, TypeScript and production build pass; coverage pass (9384 tests; lines 98.57%, functions 98.04%, branches 95.1%); affected E2E pass (full suite via `eslint.config.mjs`, 1444 scenarios). An earlier run had one E2E failure, recorded under `deferred`. TypeScript ran after the build, not beside it.

## Auto Run Result

**Summary:** Lint rejects `"use server"` in `src` outside the four auth-boundary files; the feature-map test requires every v1 route to have a feature and pins the five routes outside v1.

**Files changed:**

- `eslint.config.mjs`, `scripts/eslint-use-server.test.mjs`: the rule and its tests.
- `scripts/feature-map.test.mjs`: v1 route clause replaces the server-action clause.
- `src/lib/api/group-c-invariants.test.ts`: folder-scan guard removed.
- `AGENTS.md`, `tests/e2e/feature-map.mjs` (header comment): describe the new checks.

**Review:** 2 patches applied (both low), 1 deferred (the E2E flake), 1 rejected (stacked branch, resolved by the merge and rebase).

**Follow-up review recommended:** false (patched: high 0, medium 0, low 2).

**Residual risks:** the deferred sign-out flake.
