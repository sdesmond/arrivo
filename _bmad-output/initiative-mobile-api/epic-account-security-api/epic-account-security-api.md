---
type: epic
title: "Signed-in account security through the API"
parent: initiative-mobile-api
covers: [R5, R7]
after: []
assignee: ""
risk: high
---

# Signed-in account security through the API

## Description

Migrate group C: MFA enrollment/confirmation/disable, recovery codes, device removal, sign-out everywhere, password changes, and account deletion. Keep groups A and B on server actions until unified sessions.

## Outcome

Group C flows use /api/v1 in the production build; enrollment-required users reach only explicitly allowed enrollment operations.

## Done when

1. Group C flows use /api/v1 in the production build; enrollment-required users reach only explicitly allowed enrollment operations.
2. An integration check proves Auth.js signOut({ redirect: false }) clears cookies in a route handler and returned redirects are handled by clients.
3. Revocation, policies, recovery codes, device removal, and deletion pass affected security regression checks.

## Boundaries

Migrate group C: MFA enrollment/confirmation/disable, recovery codes, device removal, sign-out everywhere, password changes, and account deletion. Keep groups A and B on server actions until unified sessions. R7 ownership covers tests and feature-map registration for this epic's own changes; the pilot owns shared API test infrastructure and cleanup owns final enforcement. No native phone UI.

## References

- parent — `_bmad-output/initiative-mobile-api/initiative-mobile-api.md`, Requirements R5, R7.
- source — `docs/plans/mobile-api.md`, Architecture, Endpoint inventory, Phases, and Testing.
- constraint — `AGENTS.md`, tests first, colocated tests, scenario-owned fixtures, affected E2E, and validation.
- shared contract — `docs/plans/mobile-api.md`, Architecture; pilot entry 1.1 records the shared ADRs before later migration work.

## Notes

- Branch workflow: Base branch: feature/api-v1. Build each story on its own branch created from the latest feature/api-v1; open its PR with feature/api-v1 as the base/target. Do not build or commit stories directly on feature/api-v1, and do not target main. After opening the PR, switch back to feature/api-v1; before creating the next story branch, pull the latest feature/api-v1.
- Story inheritance: Every new story entry and story file in this epic must explicitly carry this branch workflow; retain it when pulling, refining, or handing off a story.

- Inception: completed 2026-12-02; breakdown in `tickets.toml` beside this file.
- Decision (2026-12-02): Tracer bullet is entry 1, sign out everywhere — it carries the epic's main unknown (Auth.js `signOut({ redirect: false })` clearing the cookie from a route handler), proved by an `api-account-security.feature` scenario on the production build before any other session-ending flow moves.
- Decision (2026-12-02): Entries run as one chain because entries 2-6 all edit `src/lib/services/account-security.ts`, `contract/account-security.ts`, the docs Account security section and the same feature-map entries.
- Decision (2026-12-02): No `Idempotency-Key` on group C endpoints. Session-ending calls revoke the session so a retry is 401 before replay, and replaying regenerate or confirm would store plaintext recovery codes in `idempotency_keys`; a lost response means the retry mints fresh codes.
- Decision (2026-12-02): Credential lockouts return a new 429 `locked_out` with `Retry-After` (added in entry 3, reused by 4-6), distinct from request-volume `rate_limited`. Wrong password or code is 422; a password-policy refusal is 422 carrying the policy; a session-version race is 401; account deletion's Stale (shared trips changed) is 409 with `stale: true`.
- Decision (2026-12-02): Every session-ending handler, including enrollment confirm, calls one helper, `endApiSession` in `src/lib/api/session.ts`, returning `{ signedOut: true, redirectTo }`; epic 11 reuses it and epic 13 replaces it with `user_sessions` revocation.
- Decision (2026-12-02): Turning MFA off and deleting the account use `POST /api/v1/me/mfa/disable` and `POST /api/v1/me/delete`, not DELETE with a body, because self-hosted proxies may drop DELETE bodies; `docs/api-v1.md` records the deviation from the plan's inventory. Bodyless removals stay DELETE (`/me/sessions`, `/me/devices/:id`).
- Decision (2026-12-02): Epic 9 guard parity L8/L9 built before this epic on `fix/profile-api-l8-l9` rather than folded into the refactor sweep.
