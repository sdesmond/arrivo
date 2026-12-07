---
title: "Restrict use-server to the auth boundary and enforce v1 route coverage"
type: "chore"
ticket: "3"
created: "2026-12-07"
status: "ready-for-dev"
baseline_revision: ""
route: "full"
route_source: "auto"
risk: "medium"
review: ""
review_source: ""
lenses_ran: []
review_loop_iteration: 0
followup_review_recommended: false
context: ["{project-root}/AGENTS.md", "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
warnings: []
deferred: []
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

- [ ] `scripts/eslint-use-server.test.mjs` -- new; run `ESLint#lintText` with the repo config and virtual file paths for every matrix lint row, including all four allowlisted paths.
- [ ] `scripts/feature-map.test.mjs` -- replace the server-action clause with a v1 route clause built on a function that takes route paths, so fixtures prove both failures and the real tree passes; also assert each listed non-v1 route still exists.
- [ ] `eslint.config.mjs` -- add the rule and temporary allowlist.
- [ ] `src/lib/api/group-c-invariants.test.ts` -- remove the folder-scan guard.
- [ ] `AGENTS.md` -- describe the v1 route clause and the lint allowlist.

**Acceptance Criteria:**

- Given the finished tree, when `npm run lint` runs, then it passes.
- Given a `"use server"` file added outside the allowlist, when lint runs, then it fails.

## Implementation Notes

Story branch: `story/12-3-use-server-allowlist`, stacked on `story/12-2-update-notice-api-v1` because the route list needs the legacy admin route gone. Rebase onto `feature/api-v1` once story 2 merges. PR base: `feature/api-v1`.

## Plan Change Log

## Review Triage Log

## Verification

**Commands:**

- `npx vitest run scripts/eslint-use-server scripts/feature-map src/lib/api/group-c-invariants` -- expected: pass
- `npm run lint` -- expected: pass
- `build-validator` -- expected: lint, TypeScript, coverage, build and affected E2E pass

**Build-validator result:** pending
