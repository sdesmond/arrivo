---
type: epic
title: "Administration through the API"
parent: initiative-mobile-api
covers: [R5, R7]
after: []
assignee: ""
risk: high
status: done
---

# Administration through the API

## Description

Migrate admin user management, security policies, activity operations, and overview metric refreshes. Replace per-metric actions with GET resources and supersede the overview-metrics ADR.

## Outcome

Admin operations and overview metric reads use /api/v1 in the production build.

## Done when

1. Admin operations and overview metric reads use /api/v1 in the production build.
2. Signed-in non-admin API calls return 403; admin pages retain existing concealment behavior.
3. Security policies, activity, users, and overview refresh pass affected checks and the replaced ADR is linked.

## Boundaries

Migrate admin user management, security policies, activity operations, and overview metric refreshes. Replace per-metric actions with GET resources and supersede the overview-metrics ADR. R7 ownership covers tests and feature-map registration for this epic's own changes; the pilot owns shared API test infrastructure and cleanup owns final enforcement. No native phone UI.

## References

- parent — `_bmad-output/initiative-mobile-api/initiative-mobile-api.md`, Requirements R5, R7.
- source — `docs/plans/mobile-api.md`, Architecture, Endpoint inventory, Phases, and Testing.
- constraint — `AGENTS.md`, tests first, colocated tests, scenario-owned fixtures, affected E2E, and validation.
- shared contract — `docs/plans/mobile-api.md`, Architecture; pilot entry 1.1 records the shared ADRs before later migration work.

## Notes

- Branch workflow: Base branch: feature/api-v1. Build each story on its own branch created from the latest feature/api-v1; open its PR with feature/api-v1 as the base/target. Do not build or commit stories directly on feature/api-v1, and do not target main. After opening the PR, switch back to feature/api-v1; before creating the next story branch, pull the latest feature/api-v1.
- Story inheritance: Every new story entry and story file in this epic must explicitly carry this branch workflow; retain it when pulling, refining, or handing off a story.

- Inception: completed 2026-12-04; breakdown in `tickets.toml` beside this file.
- Decision (2026-12-04): Tracer bullet is entry 1, overview metrics: the thinnest read-only path that proves the new admin guard (403 `forbidden` to signed-in non-admins while `/admin` pages keep `notFound()` concealment), contract, docs section, `api-admin.feature` and client switch before any admin mutation moves. Entry 2, admin account deletion, follows as the least certain story (fingerprint, self-deletion through `endApiSession`).
- Decision (2026-12-04): Entries run as one chain because every entry edits `contract/admin.ts`, the docs Admin section, `api-admin.feature`/steps and the same feature-map entries; entries 6-8 share `admin-users.ts`.
- Decision (2026-12-04): Admin authorization is an `apiRoute` option (`admin: true` → `requireApiAdmin`, `AdminForbiddenError` → 403 `forbidden`, no `requiredRole`). Stores' under-lock `{status:"forbidden"}` re-checks stay and map to the same 403.
- Decision (2026-12-04): Admin endpoints whose responses carry a secret link (add user, password reset, setup link) refuse `Idempotency-Key`, extending `adr-account-security-endpoints-refuse-idempotency-key.md`'s reasoning beyond group C; record the extension in that ADR or a sibling when entry 6 lands.
- Decision (2026-12-04): Admin deletion keeps one 409 `stale` answer for both a missing target and a changed-since-preview race, matching today's UI; no separate 404.
- Decision (2026-12-04): Entry 5 records MFA enrollment confirmed as well as recovery-code regeneration and MFA disable (deferred-work line 587 named only the latter two; enrollment added at the user's choice).
- Decision (2026-12-04): `ApiError` options-object conversion (deferred retro A4) is folded into entry 1, before this epic adds callers, rather than left for epic 12.
- Decision (2026-12-04): `account-security.ts` duplication cleanup (deferred A2) stays with epic 12; admin flows go in new `admin-*` services, so this epic does not trigger it.
- Decision (2026-12-04): Maintenance on API-only instances stays deferred; entry 4 only keeps `scheduleActivityMaintenance` on retention save inside the service.
- Decision (2026-12-04): Out of scope: the non-v1 GET routes `src/app/api/admin/update-status/route.ts` and `src/app/api/users/me/app-role/route.ts`; they are not server actions.
- Decision (2026-12-04): The refactor sweep (entry 9) also checks for oversized files whose split has been put off and recommends splits, at the user's request.
- Decision (2026-12-04): `plan_checkpoint` on entries 1 and 2 (high risk).
- Decision (2026-12-06): Epic closed. Closure check: Done when 1 met (no `actions.ts` or `"use server"` under `src/app/(app)/admin`; 13 `/api/v1/admin` routes, all `admin: true`); Done when 2 met (member 403 sweep and `/admin` concealment scenario in `api-admin.feature`); Done when 3 met (affected admin E2E on the production build, and the replaced ADR is linked). Retrospective: `epic-admin-api-retrospective.md` (accepted-with-open-items); its fix-now items landed in #661, and the follow-up fixes are on `story/11-12-retro-follow-up`, not yet merged. Open items are in the retrospective and `deferred-work.md`. The two excluded non-v1 GETs (`/api/users/me/app-role`, `/api/admin/update-status`) moved to epic 12 (`epic-web-api-cleanup`).
