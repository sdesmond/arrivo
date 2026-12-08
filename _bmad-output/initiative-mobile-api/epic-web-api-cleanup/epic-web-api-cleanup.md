---
type: epic
title: "Complete the web API migration"
parent: initiative-mobile-api
covers: [R6, R7]
after: []
assignee: ""
risk: medium
status: done
---

# Complete the web API migration

## Description

Remove emptied action modules, restrict use-server to the temporary auth boundary, update AGENTS API conventions, enforce v1 route feature-map coverage, and retire non-auth server-action waits.

## Outcome

Production web mutations and client reads use /api/v1 except the explicit eight-function auth boundary.

## Done when

1. Production web mutations and client reads use /api/v1 except the explicit eight-function auth boundary.
2. ESLint and feature-map checks enforce the temporary allowlist and registered API route coverage.
3. Only auth E2E uses the old wait helper; the production build and project validation pass without new web-phase migrations or environment variables.

## Boundaries

Remove emptied action modules, restrict use-server to the temporary auth boundary, update AGENTS API conventions, enforce v1 route feature-map coverage, and retire non-auth server-action waits. Also move the client reads `GET /api/users/me/app-role` and `GET /api/admin/update-status` to /api/v1. R7 ownership covers tests and feature-map registration for this epic's own changes; the pilot owns shared API test infrastructure and cleanup owns final enforcement. No native phone UI.

## References

- parent — `_bmad-output/initiative-mobile-api/initiative-mobile-api.md`, Requirements R6, R7.
- source — `docs/plans/mobile-api.md`, Architecture, Endpoint inventory, Phases, and Testing.
- constraint — `AGENTS.md`, tests first, colocated tests, scenario-owned fixtures, affected E2E, and validation.
- shared contract — `docs/plans/mobile-api.md`, Architecture; pilot entry 1.1 records the shared ADRs before later migration work.

## Notes

- Branch workflow: Base branch: feature/api-v1. Build each story on its own branch created from the latest feature/api-v1; open its PR with feature/api-v1 as the base/target. Do not build or commit stories directly on feature/api-v1, and do not target main. After opening the PR, switch back to feature/api-v1; before creating the next story branch, pull the latest feature/api-v1.
- Story inheritance: Every new story entry and story file in this epic must explicitly carry this branch workflow; retain it when pulling, refining, or handing off a story.

- Inception: Story breakdown and exact test intent are completed when this epic is selected.
- Decision (2026-12-06): This epic migrates `GET /api/users/me/app-role` (`account-menu.tsx`) and `GET /api/admin/update-status` (`update-notice.tsx`) to /api/v1. Epic 11 left them out as non-server-actions, but they are client reads, which Done when 1 covers. Inception gives them a story entry.
- Decision (2026-12-06): Phase 5 step 1 (delete emptied `actions.ts`) needs no entry: earlier epics deleted every non-auth action module; only the four auth-boundary files (eight functions) remain. The closing verification entry confirms it.
- Decision (2026-12-06): The account-menu role read becomes a dedicated no-store `GET /api/v1/me/app-role` returning `{ isAdmin }`, not a field on `GET /api/v1/me`, so the navigation refresh stays cheap per `adr-account-menu-role-refresh-uses-get-route`.
- Decision (2026-12-06): The update notice reads `GET /api/v1/admin/update-status`; non-admins get 403 and the notice hides (it renders only for admins).
- Decision (2026-12-06): Epic 11 retro follow-ups (AV-2 shared admin `ApiClientError` mapping and safe-revalidate helper; `pickSuccessor` move with an import-cycle test; shared `UUID_PATTERN` and retryable-SQLSTATE check — deferred-work.md:683-725) and the epic-10 retro A1 rename of `src/lib/server-action-locks.ts` are in this epic as one story, outside the Phase 5 boundary.
- Decision (2026-12-06): Retro F6 — the folder-scan guard in `group-c-invariants.test.ts` is replaced by the ESLint `"use server"` allowlist.
- Decision (2026-12-06): The closing verification is hitl: the user runs the full `npm run test:e2e` as the epic's backstop.
- Decision (2026-12-06): Tracer is the account-menu role read. Sequencing: the update-notice read waits on it (shared `docs/api-v1.md` and feature map); enforcement waits on both because route enforcement needs the legacy routes gone; the wait retirement waits on enforcement (`eslint.config.mjs`); the helper/rename story waits on the wait retirement (`eslint.config.mjs`, broad imports); the AGENTS rewrite comes after it and documents what enforcement and the wait retirement enforce.
