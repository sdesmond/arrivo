---
title: "Retire Auth.js and the last server actions"
type: "refactor"
ticket: "11"
created: "2026-12-10"
status: "built"
baseline_revision: "2b0b1708df11cab37a0d7f63b780fdcac21aabfe"
route: "full"
route_source: "auto"
risk: "high"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: ["AGENTS.md", "_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Retire Auth.js JWT sessions and the server-action test exception now that browser and app authentication run through Arrivo's API. Removing a shared authentication path makes this high risk for browser redirects, session resolution, and CSRF.

## Boundaries & Constraints

**Always:** Preserve database session lifetimes, revocation, MFA enrollment, and bearer precedence. Keep configured origin and secret aliases. Report the one-time upgrade sign-in for legacy JWT users in PR text.

**Never:** Bulk-revoke database sessions or change schema. Adapter tables and operator upgrade docs belong to 13.12.

</frozen-after-approval>

## Code Map

- `src/proxy.ts` handles redirects and link privacy headers. `src/lib/request-origin.ts` already builds browser URLs from configured origin or forwarded headers.
- `src/lib/db-session.ts` owns issuance, resolution, and revocation. `src/lib/session-policy.ts` is shared by Proxy and API CSRF. `src/lib/session-version.ts` keeps security-version lock/bump helpers for API writes.
- `src/lib/services/auth-session.ts` maps credential error classes to API responses. The prior account-link and session-list stories already use API routes and database sessions.

## Tasks & Acceptance

**Execution:**

- [x] Edit tests first. `src/proxy.test.ts`: genuine NextRequest, legacy-only and empty cookies redirect, Arrivo cookie passes, public v1 and link privacy headers survive, and configured/forwarded hosts produce browser redirects. `src/lib/request-origin.test.ts`: raw internal URL with configured and forwarded origins. `src/lib/db-session.test.ts`: legacy-only resolves unauthenticated, bearer precedence, sign-out clears Arrivo cookie or revokes bearer. `src/lib/session-policy.test.ts` and `src/lib/api/route.test.ts`: recognize only nonempty Arrivo cookies for browser CSRF, preserve bearer defenses. `src/lib/session-version.test.ts`: preserve lock/bump coverage and retire JWT lookup cases. `src/lib/authorize-credentials.test.ts` and `src/lib/services/auth-session.test.ts`: verify typed lockout and MFA errors retain payload and API mapping.
- [x] `tests/e2e/features/auth.feature` / `tests/e2e/steps/auth.steps.ts`: legacy-cookie-only redirect and v1 parallel password lockout. `tests/e2e/features/app-activity.feature` / `tests/e2e/steps/app-activity.steps.ts`: exercise v1 password and invalid MFA audit outcomes using web headers and path-scoped MFA cookie. Narrow `tests/e2e/session-cookie.ts` and clean stale cookie checks in account-setup, app-bootstrap, MFA, and integrated-onboarding step files.
- [x] Read bundled Next.js Proxy guide. Replace Auth.js wrapper in `src/proxy.ts` with cookie-presence check and existing `browserUrl`. Remove JWT resolution, cleanup and revocation from session modules above. Replace credential error inheritance while retaining retry and ticket data. Clean stale comments/types in `src/data/types.ts`, `src/lib/request-origin.ts`, and `src/lib/services/auth-session.ts` as applicable.
- [x] Remove obsolete `@/auth` mocks from `src/lib/api/idempotency-expiry-cap.test.ts` and `src/app/api/v1/admin/activity/route.test.ts`. Retarget `src/lib/auth-helpers.test.ts`, `src/lib/api/auth.test.ts`, `src/app/api/v1/admin/update-status/route.test.ts`, and `src/app/api/v1/me/app-role/route.test.ts` to the database resolver where needed, preserving authorization outcomes.
- [x] Delete `src/auth.ts`, `src/auth.config.ts`, their tests, legacy `src/app/api/auth/[...nextauth]/route.ts`, and `src/lib/auth-logger.ts` with its test. Remove Auth.js dependencies and override from `package.json` and regenerate `package-lock.json`.
- [x] In `eslint.config.mjs`, keep the unconditional app directive ban and remove obsolete wait restrictions. Update `scripts/eslint-use-server.test.mjs` for former auth paths. Delete `tests/e2e/server-action.ts`, its test, and `scripts/eslint-server-action-wait.test.mjs`. Update `tests/e2e/feature-map.mjs` and `scripts/feature-map.test.mjs` for deleted files and route.
- [x] Update `AGENTS.md` and current cookie/CSRF contract in `docs/api-v1.md`. Story branch `story/13-11-retire-authjs`, PR base `feature/api-v1`.

**Acceptance Criteria:**

- Given only a legacy JWT cookie, when a protected page or authenticated API endpoint is requested, then the page redirects to sign-in and the API returns 401.
- Given a valid Arrivo browser or app session, when it accesses protected content or signs out, then authentication and database revocation follow the existing contract.
- Given a former auth path with a server-action directive, when lint runs, then it rejects the directive. Given the updated dependency tree and source, when inspected, then Auth.js imports, dependencies, and mocks are absent.

## Implementation Notes

- Upgrade: people signed in only through Auth.js must sign in once after upgrading. Existing Arrivo database sessions continue to work.
- The Activity assertions use the scenario actor filter so concurrent audit writes cannot push the scenario's row off the first page.

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Disposition |
| --- | --- | --- |
| BMad customization deletions | false | An escalated Git read confirmed the files are present and unchanged. |
| Blind Hunter: legacy test sends an invalid JWT | medium | Patched with a scenario-owned credential accepted by the former decoder. |
| Edge Case Hunter: old decoder also rejects the test value | medium | Patched with the valid legacy credential. |
| Verification Gap: redirect and API 401 do not exercise a formerly valid credential | medium | Patched both checks to carry the same valid legacy credential. |
| New sign-in scenarios lack pre-upgrade database rows | false | Stored browser and app session schema, token hashes, and validation are unchanged. Existing resolver tests exercise already-issued credentials. |
| No authenticated request to the retired callback verifies 404 | low | Route inventory and production route listing verify the handler is absent. |
| Validator field missing | false | Verification already contains the required field. |
| Cookie CSRF ADR predates the cutover | low | Historical decision retained. Current behavior is documented in the API reference. |
| Staged auth ADR lists intermediate migration behavior | low | Historical staging record retained. |
| Session ending ADR describes the former Auth.js cleanup | low | Historical decision retained. Current sign-out behavior is documented in the API reference. |
| Docker and E2E still set `AUTH_TRUST_HOST` | low | Inert flag. Deployment configuration cleanup belongs to the operator upgrade story. |
| RT-2 remains open for legacy sessions | low | Closed the deferred entry after confirming the fallback was removed. |
| README advertises NextAuth | low | Replaced it with the current database session mechanism. |
| Self-hosting description of secret use is stale | medium | Deferred to 13.12, which owns operator upgrade documentation. |

## Verification

Run the named Vitest files and affected Playwright auth/activity scenarios first. Run build-validator afterward, including production-build affected E2E. Check the dependency tree, source imports, and removed route inventory.

**Build-validator result:** PASS. ESLint and TypeScript passed. The production build compiled and generated 55 static pages. Coverage passed all 9,706 tests with 98.60% lines, 98.05% functions, and 95.06% branches. Affected E2E passed all 1,461 checks on the production build, including rejection of a JWT accepted by the former Auth.js decoder. The first broad run exposed a pagination race in the invitation Activity test. The actor-filtered assertion passed the scoped Activity run and the broad rerun.
