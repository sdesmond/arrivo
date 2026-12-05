---
title: "Record MFA changes in the activity feed"
type: "feature"
ticket: "5"
created: "2026-12-05"
status: "built"
baseline_revision: "c2fca0c1fccee379ab6c3b4562a0219bde16c140"
route: "oneshot"
route_source: "auto"
risk: "low"
review: "quick"
review_source: "auto"
lenses_ran: []
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** MFA enrollment, recovery-code regeneration and turning MFA off change an account's security but leave no trace in the admin activity feed (deferred-work line 587, rerouted to epic 11).

**Approach:** Add three activity event types (`mfa_enrollment_confirmed`, `recovery_codes_regenerated`, `mfa_turned_off`), record each post-commit, post-response and best effort from `src/lib/services/account-security.ts` (adr-activity-recording-is-post-response-best-effort-without-retry), label them in the viewer and filter, and document them in story 4's activity section of `docs/api-v1.md`. Branch `story/11-5-mfa-activity-events`, PR base `feature/api-v1`.

</frozen-after-approval>

## Tasks & Acceptance

- [x] Tests first: `src/lib/services/account-security.test.ts` (each event recorded once with actor id and username after clearAttempts, never on wrong code/revoked/locked, no codes or secrets in payload), `src/lib/activity-labels.test.ts`.
- [x] `src/data/types.ts`, `src/lib/activity-labels.ts`, `src/lib/services/account-security.ts` -- types, labels, recording.
- [x] `tests/e2e/features/app-activity.feature` + `tests/e2e/steps/app-activity.steps.ts` -- scenarios reading each event through `GET /api/v1/admin/activity`; `tests/e2e/feature-map.mjs` if a new file needs mapping.
- [x] `docs/api-v1.md` -- list the new types in the activity section.

## Implementation Notes

Oneshot: about 40 production lines across 3 files, one flow, no schema change (`activity_events.type` is text).

## Verification

- Targeted Vitest, `scripts/feature-map.test.mjs`, `src/lib/api/api-reference.test.ts`, affected Playwright via build-validator.
- **Build-validator result** PASS. ESLint, TypeScript and production build passed. Vitest 9,207 tests; coverage lines 98.52%, functions 97.97%, branches 94.97%. Affected Playwright (full scope, shared types) 1425 passed.

## Review Triage Log

- Subagent quick review (context-free): no unmet criteria or bugs. Two low findings, both patched. MFA endpoint sections in `docs/api-v1.md` now name their activity event (convention from `password_changed`). `app-activity.test.tsx` label table now covers the three new types (ticket asks for rendering tests).
