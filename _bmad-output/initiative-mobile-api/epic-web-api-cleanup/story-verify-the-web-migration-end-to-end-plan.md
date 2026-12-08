---
title: "Verify the web migration end to end"
type: "chore"
ticket: "8"
created: "2026-12-07"
status: "built"
baseline_revision: "03a0dcabb749539035772936c0655af045f9b3d9"
route: "oneshot"
route_source: "auto"
risk: "low"
review: "quick"
review_source: "auto"
lenses_ran: ["quick"]
review_loop_iteration: 0
context: ["{project-root}/AGENTS.md", "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Epic 12 closes the web migration, and nothing records that each Done when item holds on the integrated `feature/api-v1`.

**Approach:** Audit each item: no client read or mutation outside `/api/v1` except the eight auth functions, no emptied `actions.ts` left, only auth E2E uses `waitForServerActionResponse`, and no new migrations or environment variables in phases 1-5 beyond 0014-0016. Record the results here; the user runs the full `npm run test:e2e`. Story branch `story/12-8-verify-web-migration`, PR base `feature/api-v1`.

</frozen-after-approval>

## Implementation Notes

Oneshot: audit only, no source change expected.

Audited `03a0dcab`; `src/app/api/v1` is absent from `origin/main`, so the baseline for phases 1-5 is the merge base `91f3175f`.

| Check | Result | Evidence |
| --- | --- | --- |
| Done when 1: mutations outside `/api/v1` | Met | `"use server"` only in the four auth `actions.ts` files, exporting eight functions: `signInAction`, `verifyMfaAction`, `setupAdminAction`, `signOutAction`, `completeAdminRecoveryAction`, `completePasswordResetAction`, `completeAccountSetupAction`, `signOutAndContinueSetupAction`. |
| Done when 1: client reads outside `/api/v1` | Met (reading confirmed by user) | The only client `fetch` is `src/lib/api/client.ts`. Outside it, the browser opens `EventSource` on `/api/users/me/events` and `/api/trips/:id/events` (`src/lib/use-live-sync.ts`) and loads files from `/api/storage/`. None is in the endpoint inventory of `docs/plans/mobile-api.md`; counted as streams and file serving, not client reads. Their phone-app gap is logged in `deferred-work.md` for phase 6b. |
| No emptied `actions.ts` | Met | The four auth files are the only `actions.ts`, and each exports at least one function. |
| Done when 2: enforcement | Met | Lint passes with the `"use server"` allowlist; `scripts/eslint-use-server.test.mjs` (allowlist), `scripts/feature-map.test.mjs` (route coverage) and `scripts/eslint-server-action-wait.test.mjs` (wait import) pass in coverage. |
| Done when 3: wait helper | Met | Imported only by `account-setup`, `app-bootstrap`, `auth`, `integrated-onboarding` and `password-reset` steps (plus its own tests). |
| Done when 3: migrations | Met | Added since the merge base: `0014`, `0015`, `0016` only. |
| Done when 3: environment variables | Met | `.env.example` and Docker files unchanged. The only new `process.env` names are `BENCHMARK_CONFIRMED` and `BENCHMARK_DATABASE_URL`, used by the developer benchmark script. |
| Done when 3: project validation | Met | See Verification. |

## Verification

**Commands:**

- `build-validator` -- expected: lint, TypeScript, coverage, build and affected E2E pass
- `npm run test:e2e` -- user-run; expected: pass

**Build-validator result:** PASS. Lint, TypeScript and production build pass; coverage pass (9431 tests; lines 98.56%, functions 98.04%, branches 95.07%); affected E2E skipped (no impacted features).

**Full E2E result:** PASS, user-run: all 1444 tests passed.

## Review Triage Log

Pass 1: high 0, medium 0, low 3, false 0, maybe-false 0.

- `[low]` `[patch]` enforcement row omitted the `"use server"` allowlist test -- cited `scripts/eslint-use-server.test.mjs`.
- `[low]` `[reject]` full E2E still pending -- already recorded; user-run by design, story is `built`, not `done`.
- `[low]` `[reject]` client-reads verdict rests on an unconfirmed reading -- stated in the row; put to the user at hand-off.
