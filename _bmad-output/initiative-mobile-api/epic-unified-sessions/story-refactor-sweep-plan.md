---
title: "Refactor sweep"
type: "refactor"
ticket: 14
created: "2026-12-10"
status: "built"
baseline_revision: "cbb997d45d36ebc3e2d2858935b54ab92559f5cd"
route: "oneshot"
route_source: "auto"
risk: "low"
review: "quick"
review_source: "auto"
lenses_ran: ["quick"]
review_loop_iteration: 0
context: ["{project-root}/AGENTS.md", "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent">

## Intent

Consolidate the identical password-policy lookup and error mapping introduced by stories 13.6–13.8. Account setup, password reset, and admin recovery keep their existing service order, link cookies, and API responses.

Given a ready credential link, when the password policy loads, then the route uses the stored policy. Given a failed policy read, when the route reaches that check, then it responds with the same 503 and leaves the link cookie intact. Completion stops before password hashing and before committing a new password.

</frozen-after-approval>

## Implementation Notes

- Story branch is `refactor/unified-sessions-sweep`. PR base is `feature/api-v1`.
- Use one shared server-only policy loader for the three existing services. Preserve each call site and register the helper wherever the three consumers appear in the E2E map.
- Existing setup validation and throttling findings would change request behavior. The populated-upgrade harness is separate migration test infrastructure. The stale agent-instructions finding no longer matches the root file.

- Targeted Vitest passed all 78 tests after quick review.

## Plan Change Log

## Review Triage Log

- Low, patched. Use a distinct stored policy in the helper test so substituting defaults fails.
- Low, patched. Assert that account-setup status leaves the link cookie intact on a policy read failure.

## Verification

- Start with `credential-link-policy.test.ts` for policy identity and exact 503. Extend the existing failure cases in `account-setup.test.ts` (no hash or cookie change), `password-reset.test.ts` (no activity), and `admin-recovery.test.ts` (no completion activity).
- Run those four Vitest suites and `scripts/feature-map.test.mjs`. Run existing affected setup, reset and recovery scenarios via the validator. No flow changes require new Gherkin.

**Build-validator result:** PASS. ESLint, TypeScript, and the production build passed. Coverage passed with 9,724 tests, 98.60% lines, 98.05% functions, and 95.05% branches. Affected E2E passed all 73 scenarios across six features.
