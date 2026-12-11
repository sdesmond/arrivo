---
type: epic
title: "Unified web and app sessions"
parent: initiative-mobile-api
covers: [R8, R7]
after: []
assignee: ""
risk: high
status: done
---

# Unified web and app sessions

## Description

Deferred until phone development starts: replace Auth.js with the decided hand-rolled database session module, migrate auth/link flows to /api/v1, provide combined session management, and retire the final server actions.

## Outcome

Web cookie and app bearer sessions use one resolver with the specified lifetime, hourly write limit, revocation, and device rules in the production build.

## Done when

1. Web cookie and app bearer sessions use one resolver with the specified lifetime, hourly write limit, revocation, and device rules in the production build.
2. Auth and link flows use scoped API cookies; migrated sign-in/setup/reset flows and session-ending operations pass security regression checks.
3. Generated migrations and upgrade instructions cover user_sessions, verified-unused adapter tables, and one-time sign-out; AUTH_SECRET remains for MFA tickets.
4. A dedicated security review is complete before release; Auth.js dependencies and all use-server directives and old E2E waits are retired.

## Boundaries

Deferred until phone development starts: replace Auth.js with the decided hand-rolled database session module, migrate auth/link flows to /api/v1, provide combined session management, and retire the final server actions. R7 ownership covers tests and feature-map registration for this epic's own changes; the pilot owns shared API test infrastructure and cleanup owns final enforcement. No native phone UI.

## References

- parent — `_bmad-output/initiative-mobile-api/initiative-mobile-api.md`, Requirements R8, R7.
- source — `docs/plans/mobile-api.md`, Architecture, Endpoint inventory, Phases, and Testing.
- constraint — `AGENTS.md`, tests first, colocated tests, scenario-owned fixtures, affected E2E, and validation.
- shared contract — `docs/plans/mobile-api.md`, Architecture; pilot entry 1.1 records the shared ADRs before later migration work.

## Notes

- Branch workflow: Base branch: feature/api-v1. Build each story on its own branch created from the latest feature/api-v1; open its PR with feature/api-v1 as the base/target. Do not build or commit stories directly on feature/api-v1, and do not target main. After opening the PR, switch back to feature/api-v1; before creating the next story branch, pull the latest feature/api-v1.
- Story inheritance: Every new story entry and story file in this epic must explicitly carry this branch workflow; retain it when pulling, refining, or handing off a story.

- Inception: Story breakdown and exact test intent are completed when this epic is selected.
- Deferred start: Wait until phone development begins; the roadmap dependency alone does not authorize starting this epic.
- Decision: 2026-12-08 — Inception now; building still waits on the deferred start above.
- Decision: 2026-12-08 — Cut-over is dual-read: the resolver accepts `arrivo_session` first and the Auth.js JWT as a fallback until the Auth.js retirement story removes it, so each flow migrates in its own story and feature/api-v1 stays green; the one-time sign-out lands with that retirement.
- Decision: 2026-12-08 — This epic issues app bearer tokens (`client: "app"` on the sign-in endpoints, token and device token in the body); epic 14 builds on them (meta, stream and storage 401s, schemas).
- Decision: 2026-12-08 — The user performs the dedicated security review, after Auth.js retirement and the upgrade docs, before feature/api-v1 merges to main.
- Decision: 2026-12-08 — Password reset and admin recovery link flows stay separate stories.
- Decision: 2026-12-08 — The refactor sweep runs before the security review, so the review covers the final code; a closing full-suite E2E entry (user-run) sits between them.
- Decision: 2026-12-08 — `trusted_devices` keeps only the throttle budget and MFA remember ("don't ask for a code", forgotten by password and MFA changes as today); `user_sessions` becomes the session identity that Profile → Security lists and signs out (device FK cascades); `DELETE /me/devices/:id` is replaced by `DELETE /me/sessions/:id`. `session_version` stays as the account-wide revocation counter.
- Decision: 2026-12-08 — `AUTH_SECRET`/`NEXTAUTH_SECRET` and `AUTH_URL`/`NEXTAUTH_URL` keep their names (MFA tickets, deletion fingerprint, `request-origin.ts`), so self-hosters change no environment variables.
- Decision: 2026-12-08 — Tracer is entry 1 (password sign-in on a database session through form, api(), apiRoute public mode, session module and resolver). Sequencing: 2→3→5 share `src/app/(auth)/actions.ts`; 4 reuses 3's session-ending primitive; 7 and 8 reuse 6's link-cookie helper; 9 waits on 4's session ending; 10 waits on 7 (shared password-reset steps) and 9 (app sessions in the list); 11 retires Auth.js after every flow moved.
- Decision: 2026-12-08 — Entries 5–9 may run in parallel: their `docs/api-v1.md` sections and `eslint.config.mjs` allowlist lines are accepted as small separate hunks, resolved on rebase from feature/api-v1.
- Decision: 2026-12-08 — Breakdown approved: 15 entries in `tickets.toml`, build order 1–12, 14, 15, 13.
- Deferred items routed here: F4 `sessionEndedPath` fallback, F10 unknown device id, L-6 admin self-delete message, RT-2 sign-out race, native admin token auth (see `deferred-work.md`).
