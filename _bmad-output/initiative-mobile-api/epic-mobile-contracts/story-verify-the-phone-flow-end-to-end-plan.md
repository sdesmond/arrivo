---
title: "Verify the phone flow end to end"
type: "feature"
ticket: "14"
created: "2026-12-15"
status: "built"
baseline_revision: "2827c120328c872bb75f0174dc51f1889f18c10b"
route: "full"
route_source: "auto"
risk: "medium"
review: "quick"
review_source: "pinned"
lenses_ran: ["quick"]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** Each phone-facing guarantee (app sign-in with MFA, meta, snapshot 304, keyed replay, stale-edit refusal, live stream, stored file, sign-out) has its own scenario, but nothing proves one client holding only a bearer token can do them all in sequence on the production build, and no dated record shows the full E2E suite passing.

**Approach:** Add one E2E feature, `api-phone-flow`, that acts as a phone (separate request context, no cookie, bearer only) and walks the whole flow in one scenario. The user then runs `npm run test:e2e`; each failure is investigated under the repeat-failure rule and becomes a fix entry or a recorded deferral, written in a dated record.

## Boundaries & Constraints

**Always:** Branch `story/14-14-verify-the-phone-flow` from latest `feature/api-v1`; PR base `feature/api-v1`. Fixtures are scenario-owned (Background reuses `a scenario-owned checklist API item`); no `global-setup.ts` data. The phone context never sends a cookie or `x-arrivo-client`. Register the feature and step file in `tests/e2e/feature-map.mjs`.

**Never:** Change runtime code, contracts, `docs/api-v1.md` or `docs/openapi.json`. Do not launch the full E2E suite (user-initiated per AGENTS.md); do not write results into the record that were not observed. No serial/ordering tags to fix flakiness.

</intent-contract>

## Code Map

- `tests/e2e/steps/api-app-sessions.steps.ts` -- app-client pattern (separate `request.newContext`, `TOTP` code from `mfa:totp-secret`, sign-in then `/mfa`); copy the pattern, keep state private.
- `tests/e2e/steps/api-live-updates.steps.ts` -- stream open/`readUntil` heartbeat and `itinerary-changed` event logic, stored document download; copy the pattern.
- `tests/e2e/steps/api-trip-snapshot.steps.ts` -- ETag and `if-none-match` 304 assertions.
- `tests/e2e/steps/idempotency-retention.steps.ts` -- keyed `POST /api/v1/trips/:id/notes` with `idempotency-key`.
- `tests/e2e/steps/api-edit-conflicts.steps.ts` -- `If-Match: "<version>"` and 412 `version_mismatch`.
- `tests/e2e/steps/mfa.steps.ts` -- Given `my account has two-factor authentication on` (reuse).
- `tests/e2e/api-support.ts` -- `state`, `itemUrl` (checklist item id from the Background).
- `tests/e2e/feature-map.mjs` -- add `entry("api-phone-flow", [...API_CORE, ...SIGN_IN, ...SIGN_OUT, "src/app/api/v1/meta/**", "src/app/api/v1/trips/**", "src/app/api/v1/checklist-items/**", "src/app/api/users/me/events/**", "src/app/api/trips/*/events/**", "src/proxy.ts", "src/lib/mfa.ts", ...STORAGE], [...API_SHARED_STEMS, "api-phone-flow"])`.

## Tasks & Acceptance

**Execution:**

- [x] `tests/e2e/features/api-phone-flow.feature` -- tag `@feat:api-phone-flow`; Background `a scenario-owned checklist API item`, `my checklist API role is "manager"`, `my account has two-factor authentication on`; one scenario covering the nine phone steps -- single end-to-end proof.
- [x] `tests/e2e/steps/api-phone-flow.steps.ts` -- phone client with its own `WeakMap<Page, ...>` and cleanup `After`; steps for each phone action and assertion -- keeps state private per the steps README.
- [x] `tests/e2e/feature-map.mjs` -- register entry above -- `feature-map.test.mjs` fails on an untagged or unmapped feature.
- [x] `_bmad-output/initiative-mobile-api/epic-mobile-contracts/full-suite-run-record.md` -- dated record stub: command, status `pending user run`, empty table for failures with columns scenario / first seen / fix entry or deferral -- the user fills it after `npm run test:e2e`.

**Acceptance Criteria:**

- Given an account with two-factor authentication on, when the phone signs in, answers the second factor, reads meta, lists trips and reads the snapshot with its ETag, then it gets bearer tokens with no cookie, the capabilities, its trip, and 304 on the repeat.
- Given the phone sends the same keyed write twice, when both answer, then the second returns the stored response and one row exists.
- Given another client changed a row after the phone read it, when the phone edits with the stale `If-Match`, then it gets 412 `version_mismatch` and the row keeps the other client's value.
- Given the phone holds the trip stream open, when it edits the checklist item, then it receives an `itinerary-changed` event for the trip; it also downloads an uploaded PDF with the same bytes.
- Given the phone signs out, when it reuses its token, then it gets 401 `unauthenticated`.
- Given `npm run test:e2e:affected`, then `@feat:api-phone-flow` passes on the production build.

## Implementation Notes

Also edited `scripts/feature-map.test.mjs`: two assertions pinned the exact feature set for the meta route and the registered tags; added `@feat:api-phone-flow` to both. Sign-in sends `x-arrivo-client: app` (required by the sign-in contract, as in sibling steps); the bearer-only rule applies after sign-in.

## Plan Change Log

## Review Triage Log

### 2026-12-15 — Review pass

- verdicts: 8 findings — high 0, medium 0, low 3, false 5, maybe-false 0
- findings:
  - `[low]` `[patch]` Phone never read the item version through the API — now taken from the snapshot the phone read.
  - `[low]` `[patch]` Keyed replay assertion weak — now also asserts the stored `api:v1:<key>` record.
  - `[low]` `[patch]` Feature map missed `trip-events.ts`, `trip-write-effects.ts` and the `mfa` step file — added.
  - `[false]` `[reject]` `x-arrivo-client` on sign-in — contract requires it; bearer-only applies after sign-in.
  - `[false]` `[reject]` Plan status/boxes/validator result pending — filled at finalize.
  - `[false]` `[reject]` Run record date — a stub for a run not yet made; a date would be fabricated.
  - `[false]` `[reject]` Meta-route test pins exact tag list — existing style of that test.
  - `[false]` `[reject]` `src/lib/api/idempotency.ts` unmapped — covered by `src/lib/api/**` in API_CORE.

## Design Notes

One scenario, not several: the claim under test is the sequence on one session, and the per-capability scenarios already cover each case alone. The full-suite half of the ticket cannot be done by an agent: AGENTS.md reserves `npm run test:e2e` for the user, so the record ships as a stub and the story's second `verify` clause stays open until the user runs it.

## Verification

**Commands:**

- `npx vitest run scripts/feature-map.test.mjs` -- expected: pass
- `npm run lint` -- expected: pass
- `npx tsc --noEmit` -- expected: pass
- `npm run test:e2e:affected` -- expected: `@feat:api-phone-flow` passes
- `build-validator` -- expected: pass

**Build-validator result:** LINT PASS; TSC PASS; BUILD PASS; COVERAGE PASS (10181 tests; lines 98.63%, functions 98.07%, branches 95.09%); E2E PASS (2 scenarios: auth setup + `@feat:api-phone-flow`). Full suite not run: user-initiated.

## Auto Run Result

- Summary: added one E2E scenario acting as a phone with only a bearer token (MFA sign-in, meta, trips, snapshot 304, keyed write twice, stale `If-Match` 412, trip stream event, PDF download, sign-out 401).
- Files: `tests/e2e/features/api-phone-flow.feature`, `tests/e2e/steps/api-phone-flow.steps.ts`, `tests/e2e/feature-map.mjs`, `scripts/feature-map.test.mjs`, `full-suite-run-record.md` (stub), this plan.
- Review (quick): 8 findings; 3 patched, 0 deferred, 5 rejected with reasons in the triage log.
- Follow-up review recommended: false.
- Branch `story/14-14-verify-the-phone-flow`; PR base `feature/api-v1` (not opened).
- Open: the story's second verify clause needs the user to run `npm run test:e2e` and fill `full-suite-run-record.md`.
