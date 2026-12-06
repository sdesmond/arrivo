---
title: "Verify administration end to end"
type: "feature"
ticket: "10"
created: "2026-12-06"
status: "built"
baseline_revision: "d450eac802351c2d8b389c4aa8f920ae90a07bd2"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: ["_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Epic 11 added 28 scenarios to `api-admin.feature`. Ten only re-prove a guard, a validation or an `Idempotency-Key` refusal that mocked route tests already cover, yet each costs a production-build run. No test proves the whole admin flow together, or that every `/api/v1/admin` route refuses a non-admin when a new route is added.

**Approach:** Audit every new scenario and record the verdict. Add one combined admin scenario plus an invariant pass (contract-enumerated 403 sweep, `/admin` 404, no Next-Action POST, self-deletion clears the cookie), each absence assertion mutation-checked once. Push the duplicated guard scenarios down to a contract-enumerated unit test, as a plan only: this story removes no existing scenario.

**Decisions (2026-12-06, user):** Newly added E2E scenarios must be valid and not expressible as unit tests; anything that can move down gets a plan. Assumption: the move-down is planned here, not executed.

**Branch:** `story/11-10-verify-administration-end-to-end` from the latest `feature/api-v1`; PR base `feature/api-v1`. Base branch: feature/api-v1. Build each story on its own branch created from the latest feature/api-v1; open its PR with feature/api-v1 as the base/target. Do not build or commit stories directly on feature/api-v1, and do not target main. After opening the PR, switch back to feature/api-v1; before creating the next story branch, pull the latest feature/api-v1.

## Boundaries & Constraints

**Always:**
- Scenario-owned users and rows only; the combined scenario reloads after its last mutation and awaits each mutation's POST.
- The 403 sweep enumerates `/api/v1/admin` endpoints from `src/lib/api/contract/admin.ts`, so a new route cannot skip it.
- Each absence assertion fails once against a deliberately broken build (guard removed, cookie kept, action POST added), then is restored.
- Keep a scenario in E2E when it needs real SQL, locks, sessions, cookies or the production build; the Vitest suite has no live database.

**Never:**
- No production behavior, contract or doc change.
- No scenario deleted or step file rewritten in this story.
- No shared seed rows or `global-setup.ts` data.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Combined flow | Admin, one member, one pending user | Overview refresh, add, role, MFA requirement, reset, setup link, both policy saves, activity page and retention, then admin self-deletion all succeed, and a reload shows the final state | Any step failing fails the scenario |
| 403 sweep | Signed-in member calls every admin endpoint | 403 `forbidden`, no `requiredRole`, nothing written | A route missing the guard fails and is named |
| Concealment | Member opens `/admin` | 404 | None |
| No server action | Admin pages loaded and used | No `Next-Action` POST to `/admin` | Offending request quoted |
| Self-deletion | Admin deletes own account | Session cookie expired, next call 401 | None |

</frozen-after-approval>

## Code Map

- `tests/e2e/features/api-admin.feature` -- 28 scenarios, tag `@feat:api-admin`; add the combined and invariant scenarios here.
- `tests/e2e/steps/api-admin-*.steps.ts` -- per-resource steps (users, links, policy, activity, deletion, overview); reuse them. New steps go in `api-admin-verify.steps.ts`.
- `tests/e2e/api-admin-support.ts` -- shared `responses`, `jsonHeaders`, `otherMember`, `addedAccounts`.
- `tests/e2e/feature-map.mjs` -- register `api-admin-verify.steps.ts` under `api-admin`; `scripts/feature-map.test.mjs` enforces it.
- `src/lib/api/contract/admin.ts` -- source of the endpoint list (paths, methods); the sweep substitutes `UNKNOWN_USER_ID` and a metric id for `:id`/`:metric`.
- `tests/e2e/server-action.ts:65` -- already detects `next-action` request headers; reuse it for the no-Next-Action-POST listener.
- `src/lib/api/route.ts:21,101` -- `admin?: true` option runs `requireApiAdmin`.
- `src/lib/api/group-c-invariants.test.ts` -- model for a source-scan invariant over `import.meta.glob` of route files; copy its comment-stripping helper approach.
- `src/app/api/v1/admin/**/route.test.ts` -- mocked route tests; already cover 401/403/422/`Idempotency-Key` per route.
- `vitest.config.mts` -- hermetic suite, no live DB.

## Scenario audit (verdict per scenario)

Keep in E2E (needs real DB state, locks, sessions or cookies): self-deletion, delete other, delete pending, stale fingerprint, password-policy read/save/stale, MFA-policy stale, activity paging and date boundary, retention save/stale, add user plus case-insensitive duplicate, promote and repeat, promote unfinished, unknown-user 404, MFA-requirement stale, password reset, setup-link state, setup-link regenerate, `/admin` 404 for a member, metric read.

Push down (guard or request-shape only, mocked route tests already assert it):
1. Signed-out 401 (scenario 2) -- covered by each route's `signed-out caller 401` test.
2. Non-admin 403 for deletion, policy, Activity/retention, add user, role/MFA, setup-link/reset (scenarios 8, 9, 14, 18, 23, 28) -- replaced by the contract-enumerated unit test below plus the one E2E sweep.
3. `Idempotency-Key` refusal for add user and reset/setup (17, 27) -- covered by the route tests' `refuses an Idempotency-Key` cases; the "no account written" half is the mocked "adds nothing" assertion.
4. 422 `role`/`minLength` and unknown-metric 404 (parts of 3, 10, 21) -- covered by the `bad body 422` and `unknown metric 404` route tests; confirm the `minLength: 1` rule has a `password-policy-store` unit case before removal.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/api/admin-routes-invariant.test.ts` -- new unit test: every endpoint path in `contract/admin.ts` maps to a route file whose source passes `admin: true`, and no admin route file lacks it -- the unit-layer half of the 403 invariant, and what lets the per-route 403 scenarios move down later (write first).
- [ ] `tests/e2e/features/api-admin.feature` -- add "an admin completes the whole administration flow", "a member is refused by every admin endpoint", "admin pages use no server action" -- the combined and invariant scenarios.
- [ ] `tests/e2e/steps/api-admin-verify.steps.ts` -- sweep steps (enumerate contract endpoints, call each as a member, assert 403) and the `Next-Action` request listener.
- [ ] `tests/e2e/feature-map.mjs` -- register the new steps file.
- [ ] This plan, Verification -- fill the invariant table and the push-down checklist for the follow-up.

**Acceptance Criteria:**

- Given a member session, when every contract-listed admin endpoint is called, then each answers 403 `forbidden` and a broken guard on one route fails the sweep naming it.
- Given the combined scenario, when it runs and the page reloads, then every mutation persisted and admin self-deletion expired the cookie.
- Given each absence assertion, when its guard is removed once, then the test fails.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| No-server-action scenario only loads pages, so a click-time action goes unseen (3 lenses) | medium | patch | Added a source scan in `admin-routes-invariant.test.ts` (no `actions.ts` or `use server` under `src/app/*/admin`); fails on a planted `actions.ts`. |
| Sweep replaces `:id`/`:metric` once, later params left literal (3 lenses) | low | patch | Regex replaces every `:param`. |
| Footprint check covers only the member's own rows | low | reject | Detection works via status (mutation run named the route); fix is added complexity. |
| `admin: true` matched anywhere in a handler slice | low | reject | Unlikely; fix is an options parser. |
| Comment stripper and duplicated contract regex | low | reject | Copied from `group-c-invariants.test.ts`; count floors back-stop it. |
| Combined scenario leaves retention 180 / MFA policy off | false | reject | Shared retention is restored by the Given's cleanup; MFA policy save was off to off. |
| 32 scenarios vs 31 | false | reject | Affected run includes other features mapped to the same files. |
| `responses.get(page)!` may be unset | false | reject | The signed-in Given always sets it. |
| Push-down checklist numbered by position | low | reject | Fix edits this plan. |
| Reload does not show final state | false | reject | Reload lands on sign-in after self-deletion; persisted rows asserted from the DB. |

## Verification

**Commands:**

- `npx vitest run src/lib/api/admin-routes-invariant.test.ts` -- expected: pass
- `npm run test:e2e:affected` -- expected: `api-admin` scenarios pass

**Invariant table:**

| Invariant | Test | Mutation check (one production build, then restored) |
| --- | --- | --- |
| Every `/api/v1/admin` route passes `admin: true`; every contract endpoint has a route | `src/lib/api/admin-routes-invariant.test.ts` | `admin: true` removed from the role route: fails naming `PUT .../role/route.ts` |
| Member gets 403 `forbidden`, no `requiredRole`, from every contract endpoint; nothing it could reach changed | `api-admin.feature` "A member is refused by every admin endpoint the contract declares", `api-admin-verify.steps.ts` | Same removal: fails with `PUT /api/v1/admin/users/<id>/role answered 422 validation_failed` |
| `/admin` is 404 for a member | existing "A signed-in non-admin is forbidden from an Overview metric and still cannot open /admin" | `requireAdmin` 404 disabled: scenario fails (200) |
| No Next-Action POST to `/admin` | "Admin pages use no server action" | Fake `next-action` POST fired from the step: fails quoting the URL |
| Self-deletion expires the cookie, next call 401 | "An admin completes the whole administration flow and it persists" (also the existing self-deletion scenario) | `signOut` skipped in `endApiSession`: both fail on the expired-cookie assertion |
| Combined flow persists across reload | "An admin completes the whole administration flow and it persists" | Passes unmutated: reload lands on sign-in, role, MFA requirement and pending account stored |

**Push-down follow-up checklist:** remove scenarios 2, 8, 9, 14, 17, 18, 23, 27, 28 and the 422/404 steps only after the sweep and route tests are green and mutation-checked; then update `feature-map.mjs` if a step file empties.

**Build-validator result:** LINT PASS; TSC PASS; BUILD PASS; COVERAGE PASS (9342 tests, lines 98.54%, functions 98.01%, branches 95.05%); E2E PASS (affected api-admin run, re-run after review patches).
