---
type: epic
title: "Profile through the API"
parent: initiative-mobile-api
covers: [R5, R7]
after: []
assignee: ""
risk: medium
status: done
---

# Profile through the API

## Description

Migrate profile, avatar, loyalty numbers, wishlist, and companion operations. Consume shared storage and API validation conventions.

## Outcome

Profile operations and avatar uploads use /api/v1 in the production build.

## Done when

1. Profile operations and avatar uploads use /api/v1 in the production build.
2. Profile edits, upload limits, ownership, and related list operations persist after reload.
3. Affected profile unit, route, and E2E checks pass with complete feature mapping.

## Boundaries

Migrate profile, avatar, loyalty numbers, wishlist, and companion operations. Consume shared storage and API validation conventions. R7 ownership covers tests and feature-map registration for this epic's own changes; the pilot owns shared API test infrastructure and cleanup owns final enforcement. No native phone UI.

## References

- parent — `_bmad-output/initiative-mobile-api/initiative-mobile-api.md`, Requirements R5, R7.
- source — `docs/plans/mobile-api.md`, Architecture, Endpoint inventory, Phases, and Testing.
- constraint — `AGENTS.md`, tests first, colocated tests, scenario-owned fixtures, affected E2E, and validation.
- shared contract — `docs/plans/mobile-api.md`, Architecture; pilot entry 1.1 records the shared ADRs before later migration work.

## Notes

- Branch workflow: Base branch: feature/api-v1. Build each story on its own branch created from the latest feature/api-v1; open its PR with feature/api-v1 as the base/target. Do not build or commit stories directly on feature/api-v1, and do not target main. After opening the PR, switch back to feature/api-v1; before creating the next story branch, pull the latest feature/api-v1.
- Story inheritance: Every new story entry and story file in this epic must explicitly carry this branch workflow; retain it when pulling, refining, or handing off a story.

- Inception: completed 2026-12-01; six entries in tickets.toml beside this file.
- Decision: 2026-12-01 — Tracer bullet is entry 1 (profile fields via GET/PATCH /api/v1/me); the avatar upload (entry 2, highest risk) follows it.
- Decision: 2026-12-01 — Entries 2→3→4 are serialized because each edits profile/actions.ts, actions.test.ts, contract/profile.ts, docs/api-v1.md, feature-map.mjs and the profile E2E files; no parallel lanes.
- Decision: 2026-12-01 — This epic removes only its eight profile actions from profile/actions.ts and deletes avatar-actions.ts; changePassword, deleteAccount and security-actions.ts stay for epic-account-security-api, which waits on entry 9.4.
- Decision: 2026-12-01 — GET /api/v1/me returns the profile plus loyalty numbers, wishlist and companions in one payload (mobile needs a read; the web page stays server-rendered).
- Decision: 2026-12-01 — Loyalty, wishlist and companion deletes stay owner-scoped: another user's id returns 204 and changes nothing (no existence leak); a companion PATCH on another user's id is 404.
- Decision: 2026-12-01 — Companion edit becomes a partial PATCH (omitted fields kept, explicit null clears), reversing today's full overwrite, per the initiative's partial-PATCH rule.
- Decision: 2026-12-01 — The replaced avatar file goes through the pending-file-deletion queue inside the swap transaction instead of a bare delete; no migration needed (0014 exists).
- Decision: 2026-12-01 — Duplicate username moves from the error string to v1 409; the UI keeps the same message.
- Decision: 2026-12-01 — Every JSON write takes Idempotency-Key; the avatar upload is exempt per the multipart convention.
- Decision: 2026-12-01 — Reorder endpoints (PUT .../order) for the three lists are deferred: no reorder UI or action exists today.
- Decision: 2026-12-01 — Refactor sweep (9.5) and a closing end-to-end verify story (9.6) included; 9.6 mutation-checks every absence assertion (epic 8 retro P1).
- Decision (2026-12-02): Epic closed. Closure check: Done when 1 and 2 met; Done when 3 met once `chore/close-epic-9` registered `deletion-records.ts`, `client-ids.ts` (and `STORAGE` for `api-profile`) in the profile feature-map entries. Evidence: retrospective `epic-profile-api-retrospective.md` (accepted-with-open-items) — targeted Vitest 525 passed, profile/api-profile/preferences E2E 47 passed on the production build at `feb412b6`.
- Decision (2026-12-02): Closed with known defects carried in `deferred-work.md` as "Profile API guard parity" (retro L1-L3, L8, L9; schedule before epic 10), plus UI save-race parity (A6, L4), profile API limits (L5-L7, decide before epic 14) and two unit flakes (P4).
- Decision (2026-12-02): ADRs recorded: `docs/decisions/adr-profile-list-deletes-answer-204-for-foreign-ids.md`, `docs/decisions/adr-companion-writes-return-only-the-id.md`.
