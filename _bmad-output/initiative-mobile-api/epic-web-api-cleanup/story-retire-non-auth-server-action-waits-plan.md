---
title: "Retire non-auth server-action waits"
type: "chore"
ticket: "4"
created: "2026-12-07"
status: "built"
baseline_revision: "51e7ec74366cb99248d5d3964d2a5c2e3408ccc8"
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

**Problem:** Only the auth boundary still uses server actions, but E2E can still wait on them anywhere: `app-activity.steps.ts` waits for a server action when creating a trip, and an unused `waitForServerActionSettled` remains.

**Approach:** Switch the private-trip step to `waitForApiResponse` (`POST /api/v1/trips`), delete `waitForServerActionSettled` and any test of it, and lint-restrict `tests/e2e` imports of `tests/e2e/server-action.ts` to the auth step files and the helper's own test. `app-activity.feature` passes on the production build.

</frozen-after-approval>

## Implementation Notes

Oneshot: small, mechanical, under 100 lines of new code.

- Tests first: new `scripts/eslint-server-action-wait.test.mjs`, modeled on `scripts/eslint-use-server.test.mjs`.
- Auth importers: `account-setup`, `app-bootstrap`, `auth`, `integrated-onboarding`, `password-reset` step files.
- `app-activity.steps.ts` also waits on the sign-in action (`submitSignIn`). Move it and the two "I submit the wrong password" steps to `auth.steps.ts`, so `app-activity.steps.ts` needs no allowlist entry.
- The ESLint override replaces `no-restricted-imports` for `tests/e2e`, so it must keep the blob restrictions.
- `waitForServerActionSettled` has no test today.
- Update the two `AGENTS.md` testing bullets this makes false.
- Constants shared by the moved steps and the Activity steps are in `tests/e2e/sign-in-attempts.ts`, mapped to `auth` and `app-activity`.
- Story branch: `story/12-4-retire-server-action-waits` from `feature/api-v1`; PR base `feature/api-v1`.

## Review Triage Log

- `[low]` `[patch]` Regex lost its backslash, matching any character before `ts` -- escaped and covered by a test.
- `[low]` `[patch]` A `.js` specifier bypassed the restriction -- pattern accepts `.ts` and `.js`; test added.
- `[low]` `[reject]` Dynamic `import()` is not inspected -- no step file imports helpers that way, and covering it needs a second rule.
- `[low]` `[patch]` AGENTS.md claimed only listed files wait on server actions, though `password-policy.steps.ts` waits by hand on auth pages -- sentence now speaks only about the helper.
- `[low]` `[patch]` AGENTS.md lost the warning about reading a streamed action response -- restored.

## Verification

**Commands:**

- `npx vitest run scripts/eslint-server-action-wait tests/e2e/server-action` -- expected: pass
- `npm run lint` -- expected: pass
- `build-validator` -- expected: all checks pass, affected E2E includes `app-activity.feature`

**Build-validator result:** Lint, TypeScript, production build pass; coverage pass (9397 tests; lines 98.57%, functions 98.04%, branches 95.1%). Affected E2E (full suite via `eslint.config.mjs`): 1441 passed, 3 failed in features this diff does not touch; those three features then passed 62/62. No single clean run, so no validator pass marker recorded. Flakes logged in `deferred-work.md`.
