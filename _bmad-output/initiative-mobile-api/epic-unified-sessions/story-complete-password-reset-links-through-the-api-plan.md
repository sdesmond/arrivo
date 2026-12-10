---
title: "Complete password reset links through the API"
type: "feature"
ticket: "7"
created: "2026-12-10"
status: "built"
baseline_revision: "114b7c360804bb65208bc17852a3ba36dcccf0ee"
route: "full"
route_source: "auto"
risk: "high"
review: "quick"
review_source: "pinned"
lenses_ran: ["quick"]
review_loop_iteration: 0
followup_review_recommended: false
context: ["{project-root}/AGENTS.md", "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
warnings: []
deferred:
  - summary: >-
      A policy change overlapping reset completion can commit after the submitted password is validated.
    evidence: |-
      Both the previous action and the new API read the policy at submission, before hashing and acquiring the account lock.
    location: >-
      src/lib/services/password-reset.ts
    severity: low
---

<intent-contract>

## Intent

Move password reset from a server action to public link-scoped API endpoints. Completing reset consumes the link and revokes every existing session and trusted device. The recipient signs in separately.

## Boundaries & Constraints

Build on `story/13-7-password-reset-api` from latest `feature/api-v1`. PR base is `feature/api-v1`. Preserve emailed exchange URLs, throttles, live password policy, existing reset copy, accessibility, and activity audit. Keep recovery changes in 13.8.

## I/O & Edge-Case Matrix

| Scenario | Input | Result |
| --- | --- | --- |
| Exchange | Valid emailed link | 303 to query-free reset page with HttpOnly cookie scoped to /api/v1/password-reset and bounded by link expiry |
| Status | Valid cookie | 200 ready with current policy, or 503 when policy cannot be read |
| Invalid status | Unusable or missing cookie | 200 unavailable with clearing cookie |
| Invalid completion | Replaced, expired, consumed, throttled or otherwise unavailable link | Generic 404 and clearing cookie |
| Field refusal | Current rules or confirmation fail | 422 with field and current policy, link stays usable |
| Retry | Policy unavailable or retryable write conflict | 503, link stays usable |
| Success | Valid completion | 200, cookie cleared, sessions and devices removed, version bumped, activity recorded |

</intent-contract>

## Code Map

- `src/lib/credential-link-cookie.ts` and account-setup equivalents provide cookie, endpoint, service and client-flow patterns.
- `src/lib/password-reset.ts` has the guarded transaction. Add user session deletion alongside trusted device deletion within the existing lock.
- `src/app/account-reset/actions.ts` holds current ordering and error messages. Preserve link checks before policy, hash only after validation, and audit after commit.
- `src/app/account-reset/open/route.ts` exchanges the emailed URL. Keep its redirect and security headers.

## Tasks & Acceptance

- [ ] Update `src/lib/password-reset.test.ts`, `src/lib/password-reset-session.test.ts`, and `src/app/account-reset/open/route.test.ts` first for transactional session deletion and scoped set/clear. Then update matching source.
- [ ] Add `src/lib/api/contract/password-reset.test.ts`, `src/lib/services/password-reset.test.ts`, and `src/app/api/v1/password-reset/{route,complete/route}.test.ts` for the status and completion matrix, strict bodies, and public web CSRF. Then add matching source and necessary types in `src/data/types.ts`.
- [ ] Update `src/app/account-reset/{page,form}.test.tsx` first for status, errors, field focus, rule refresh and success navigation. Move page and form to api() in matching source. Keep explicit interfaces for components with props, client directive, labeled inputs, 44px targets, loading status, alert and current styling. Guard stale status requests.
- [ ] Update `tests/e2e/features/password-reset.feature` and `tests/e2e/steps/password-reset.steps.ts` for cookie scope and pre-reset session rejection, arm waits before gestures, and adapt `tests/e2e/steps/password-policy.steps.ts` for the new API. Register new files in `tests/e2e/feature-map.mjs`.
- [ ] Delete reset action and its migrated test. Update `eslint.config.mjs`, `scripts/auth-boundary.test.mjs`, `scripts/eslint-use-server.test.mjs`, `scripts/eslint-server-action-wait.test.mjs`, and `docs/api-v1.md`.

- Given a valid link and preexisting signed-in browser, when the recipient completes reset, then the recipient lands on sign-in without a new session and the prior browser receives 401 from /api/v1/me.
- Given a foreign-origin request or an unusable link, when completion is attempted, then the password remains unchanged.
- Given a policy change after the page loads, when submission fails the new rules, then the form displays current requirements and focuses the refused field.

## Implementation Notes

- The reset cookie now follows the API path. A recipient who exchanged a link before deployment can reopen the original link to get a cookie at the new path.
- The API completion transaction increments the session version and deletes database sessions and trusted devices before consuming the link. The browser uses POST as its native form method and navigates to sign-in after successful API completion.

## Plan Change Log

## Review Triage Log

### 2026-12-10 — Review pass

- Verdicts: 4 findings, high 0, medium 1, low 2, false 1, maybe-false 0.
- `medium` `patch` A lock wait could exhaust the request deadline before the reset writes. The request guard now rejects an expired deadline before the mutation, with a regression test.
- `low` `defer` A policy save that overlaps a reset can commit between validation and lock acquisition. The action already read rules at submission time, before hashing. Serializing policy reads with credential writes would change the shared transaction behavior.
- `false` `reject` A supported browser supplies Sec-Fetch-Site on the status request. The production browser test completes the flow with the page's no-referrer policy in place. Headerless clients would require a change to shared CSRF behavior.
- `low` `patch` Form and service tests overrode global Next.js mocks. Both now use the global mocks.

## Verification

- Run targeted Vitest for reset API, helpers, page and form, API invariants, and affected scripts.
- Run production E2E for the reset and password-policy flows through affected validation.
- **Build-validator result** Lint, TypeScript and production build passed. Coverage passed all 9,649 tests with 98.59% lines, 98.05% functions, and 95.05% branches. Production E2E passed all 32 selected tests across password reset, password policy, and integrated recovery. The automatic selector returned the full suite because the ESLint config changed, so the full suite was left user-initiated.

## Auto Run Result

- Migrated the link exchange cookie, reset status, and completion through the API. A successful reset consumes the authorization, revokes sessions and trusted devices, and returns the recipient to sign-in.
- The change covers the reset API contracts and routes, transaction and session helpers, reset page and form, API docs and auth lint rules, and production feature tests.
- Review applied one medium and one low patch, deferred the existing overlapping policy-write limitation, and rejected the supported-browser header finding. Follow-up review recommended is false.
- Targeted tests, lint, TypeScript, production build, coverage, and selected production E2E passed.
