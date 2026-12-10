---
title: "Complete admin recovery links through the API"
type: "feature"
ticket: "8"
created: "2026-12-10"
status: "built"
baseline_revision: "480e8b578a3f2f9afe5c1157dac19be2589bc232"
route: "full"
route_source: "auto"
risk: "high"
review: "quick"
review_source: "pinned"
lenses_ran: ["quick"]
review_loop_iteration: 0
followup_review_recommended: true
context: ["{project-root}/AGENTS.md", "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
warnings: []
deferred:
  - summary: >-
      Repeated transient server errors can consume recovery submission attempts.
    evidence: |-
      Both the previous action and the API reserve an attempt for well-formed submissions before reading policy or committing recovery. They retain the cookie on a transient failure.
    location: >-
      src/lib/services/admin-recovery.ts
    severity: low
---

<intent-contract>

## Intent

Move admin recovery to scoped API endpoints. Recovery replaces the password and MFA, revokes prior sessions, and shows replacement codes once. The recipient signs in separately.

## Boundaries & Constraints

Build on `story/13-8-admin-recovery-api` stacked on the completed 13.7 commit at the user's direction. The integration target remains `feature/api-v1` after 13.7 is integrated. Preserve CLI URLs, link throttling and expiry, live policy, encrypted pending TOTP, credential lock, activity audit, and code copy/download/acknowledgment. Return sensitive results with no-store and keep them out of logs and URLs.

## I/O & Edge-Case Matrix

| Scenario | Input | Result |
| --- | --- | --- |
| Exchange | CLI link with token | Redirect to query-free page, scoped HttpOnly cookie expires by link deadline |
| Status | Valid cookie | 200 ready with policy, stable pending setup key and QR, never active MFA |
| Unavailable status | Missing/unusable link | 200 unavailable and clear cookie |
| Status failure | Missing key, unreadable policy or retryable enrollment error | 503 and keep link |
| Refused fields | Malformed/wrong code, password rule or confirmation failure | 422 message under the field, policy on password refusal, no credential changes |
| Unavailable completion | Expired, replaced, consumed or otherwise unusable link | 404 and clear cookie |
| Transient completion | Policy read or retryable write failure | 503 and keep link |
| Success | Valid link, password and fresh TOTP | 200 with one-time recovery codes, clear cookie, revoke sessions/devices and siblings, no sign-in |

</intent-contract>

## Code Map

- Reuse 13.7 credential cookie, public apiRoute, contract, service, and client form patterns. The API wrapper applies same-origin and no-store.
- `src/app/account-recovery/page.tsx` must still redirect CLI token query to the open exchange before rendering a client status flow.
- `src/lib/admin-recovery-completion.ts` initializes a stable encrypted pending key on the authorization and owns locked completion. Follow 13.7 for database-session deletion and deadline guard.
- `src/app/account-recovery/codes-step.tsx` already handles focused one-time display, copy, download, and sign-in navigation.

## Tasks & Acceptance

- [x] Start with `src/lib/{admin-recovery-session,admin-recovery-completion}.test.ts` and `src/app/account-recovery/open/route.test.ts` for scope, bounded expiry, session deletion and expired deadline. Update matching source.
- [x] Add `src/lib/api/contract/admin-recovery.test.ts`, `src/lib/services/admin-recovery.test.ts`, and `src/app/api/v1/admin-recovery/{route,complete/route}.test.ts` for matrix cases, strict web inputs, no-store and CSRF. Implement matching files and domain responses in `src/data/types.ts`.
- [x] Update `src/app/account-recovery/{page,form}.test.tsx` and colocate `page-client.test.tsx` for status, field focus, policy updates, no-store API success and one-time display. Add a client status component with explicit props when applicable and preserve form labels, accessible focus, copy controls, and 44px targets. Use native POST, global Next mocks, and stale fetch protection.
- [x] Update `tests/e2e/features/admin-recovery-completion.feature` and `tests/e2e/steps/admin-recovery-completion.steps.ts` for scoped cookie, API response, no new session, and one-time recovery display. Update `tests/e2e/steps/password-policy.steps.ts` for 422 API refusals. Keep integrated recovery exercising prior-session revocation.
- [x] Replace legacy adapter session setup and snapshot in `tests/e2e/admin-recovery-issuance-fixture.ts` and `tests/e2e/steps/admin-recovery-issuance.steps.ts` with a scenario-owned database session. Register runtime paths in `tests/e2e/feature-map.mjs`.
- [x] Delete migrated action and test. Remove final source exception in `eslint.config.mjs` and retire `scripts/auth-boundary.test.mjs` now that the source-wide rule has dedicated tests in `scripts/eslint-use-server.test.mjs`. Document endpoints and auth transition in `docs/api-v1.md`.

- Given the recovery link, when opened on the production build, then the recipient receives a path-scoped cookie and sees the same pending MFA key after reload.
- Given a live prior session, when recovery completes, then the prior session receives 401 and the recipient can save the new codes before signing in.
- Given the link was consumed, when the recipient reloads or attempts completion again, then the codes cannot be obtained again.
- Given a refused password or code, when the form shows the message, then it focuses the corresponding field and leaves recovery available.

## Implementation Notes

- The CLI URL still exchanges its token and redirects to a query-free page. A recipient who exchanged a link before deployment can reopen the original link to get the new cookie.
- The status endpoint returns the stable pending authenticator key and a server-generated QR. Completion returns recovery codes once. Both responses use no-store.
- Recovery uses the request deadline across the consume transaction. Reset and setup retain their current deadline behavior.

## Plan Change Log

## Review Triage Log

### 2026-12-10 — Review pass

- Verdicts: 4 findings, high 0, medium 2, low 2, false 0, maybe-false 0.
- `medium` `patch` Malformed codes spent the submission budget. Format validation now precedes the link check, with a regression test.
- `low` `defer` Well-formed submissions still spend budget on a transient failure. This behavior predates the API migration.
- `medium` `patch` A deadline could expire during lock acquisition or final authorization writes. Recovery now guards the full consume transaction, and an expiry after the callback rolls back.
- `low` `patch` The E2E flow now uses the shared response waiter for success and replays the original consumed cookie, so a missing cookie cannot satisfy the replay assertion.

## Verification

- Targeted Vitest for recovery routes, libraries, page, form and invariant scripts.
- Production E2E for admin-recovery-completion, admin-recovery-issuance, integrated-recovery-and-deletion and password-policy.
- **Build-validator result** Lint, TypeScript and production build passed. Coverage passed all 9,665 tests with 98.60% lines, 98.05% functions, and 95.05% branches. Selected production E2E passed all 48 tests across recovery completion, recovery issuance, integrated recovery, password policy, and password reset. The automatic selector returned the full suite due to the ESLint config change. The full suite remains user-initiated.

## Auto Run Result

- Migrated admin recovery status and completion to the API, preserving link exchange and one-time recovery codes. Completion revokes prior sessions and sends the recipient to sign-in after acknowledgment.
- Updated the recovery routes, service, transaction, cookie, page, and form, plus the affected fixtures, E2E coverage, lint guard, and API reference.
- Review applied two medium and one low patch. One preexisting finding on submission budget during repeated server errors was deferred.
- Follow-up review recommended for real database contention around a recovery deadline. Unit coverage verifies rollback after sibling invalidation and production E2E verifies normal completion and replay refusal.
- Targeted tests, lint, TypeScript, production build, coverage, and selected production E2E passed.
