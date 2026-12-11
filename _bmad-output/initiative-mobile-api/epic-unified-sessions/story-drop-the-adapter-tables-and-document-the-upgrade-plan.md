---
title: "Drop the adapter tables and document the upgrade"
type: "chore"
ticket: "12"
created: "2026-12-10"
status: "built"
baseline_revision: "4e0b8662751814c3e1f541b45ab578cc439d36d1"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: ["intent-alignment", "blind-hunter", "edge-case-hunter", "verification-gap"]
review_loop_iteration: 0
context: ["AGENTS.md", "_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent">

## Intent

Complete story 13.12 by removing the retired Auth.js adapter tables and explaining the unified-session upgrade to operators and account holders. Existing `user_sessions` must survive migration. People signed in solely through the retired Auth.js flow must sign in once after upgrading.

## Boundaries & Constraints

**Always** Verify runtime consumers are absent before removing tables. Keep current endpoint behavior, secret and URL aliases, and session policy. Use a disposable PostgreSQL database for migration verification.

**Never** Edit existing migrations, revoke active Arrivo sessions, or run upgrade fixtures against dev, production, or the shared E2E database.

</frozen-after-approval>

## Code Map

- `src/db/schema.ts` declares the three legacy tables and the active `userSessions` table. `tests/e2e/global-setup.ts` still includes legacy tables in its truncate list. `src/lib/db-session.ts` resolves Arrivo sessions and `src/lib/mfa.ts` signs MFA tickets with the configured auth secret.
- `drizzle/0016_glamorous_the_hood.sql` is the test upgrade starting point. `drizzle/0017_worthless_wolf_cub.sql` creates `user_sessions`. `.github/workflows/ci.yml` compares a migrated PostgreSQL schema to a fresh Drizzle push.
- `site/scripts/sync-content.mjs` generates the site's self-hosting page from `docs/self-hosting.md`. `site/src/content/docs/guide/account.mdx` is maintained directly.

## Tasks & Acceptance

- [x] Start in `scripts/migrations.test.mjs`. Add a runtime-reference check for legacy schema symbols and direct SQL references across app, server, and executable tooling. Allow the declarations and E2E truncate reference only for the initial baseline audit, then require their removal in the final check. Add assertions for the new migration dropping exactly the three legacy tables and the resulting snapshot retaining `user_sessions`.
- [x] Remove the three table declarations in `src/db/schema.ts` and update `tests/e2e/global-setup.ts`. Run `npm run db:generate`, inspect its SQL, and keep the generated migration, snapshot and journal together. Reject broad cascading drops that could silently remove unrelated dependencies.
- [x] Verify on disposable PostgreSQL. Apply through 0016, insert a user and legacy session, apply 0017, insert a trusted device and active Arrivo session, then apply the new migration. Verify the legacy tables are absent and the user, device and Arrivo session retain their seeded values. Re-run migrations and compare the schema against a fresh Drizzle push using the CI comparison method.
- [x] Update `SETUP.md`, `docs/self-hosting.md`, `.env.example`, `README.md`, and `docs/api-v1.md` for database sessions, current auth routes, secret usage and upgrade impact where relevant. Name every epic migration in the operator upgrade docs. Retain alias guidance and verify the generated site self-hosting content via the sync task. Update `site/src/content/docs/guide/account.mdx` for account holders.
- [x] Record the story branch `story/13-12-drop-auth-adapter-tables` and PR base `feature/api-v1`. Verify the PR base before opening it. Describe operator impact and the one-time sign-in in PR text.

**Acceptance criteria**

- Given the application and executable SQL, when the runtime-reference check runs, then it reports no usage of the three retired tables.
- Given a populated upgrade starting at 0016, when the epic migrations finish, then all three retired tables are absent, current session data survives, and the migrated schema matches the fresh schema.
- Given an operator or account holder reading the updated docs, when they follow the upgrade guidance, then they can identify the migrations and determine who needs to sign in again. The secret guidance identifies MFA ticket signing and the API reference identifies the active auth routes.

## Implementation Notes

- Story branch is `story/13-12-drop-auth-adapter-tables`. PR base is `feature/api-v1`. Both local refs pointed to the recorded baseline at implementation start.
- Migration `0018_mixed_giant_man` uses restrictive drops. The historical password-policy fixture applies 0012 in isolation to verify data preservation at that migration.
- Disposable PostgreSQL 17 upgrade from 0016 preserved the seeded user, trusted device and Arrivo session after 0018. Reapplying migrations succeeded and the schema matched a fresh Drizzle push under CI dump options. A supplemental PostgreSQL 18 run showed pre-existing named NOT NULL metadata on `app_state` differs after replay.

## Plan Change Log

- Review expanded the runtime reference audit, clarified account upgrade and rollback guidance, and corrected descriptions of the shared auth secret.

## Review Triage Log

| Lens | Finding | Verdict | Route and evidence |
| --- | --- | --- | --- |
| Intent alignment | Account sign-in notice is conditional and under MFA | Low | Patch wording and placement to identify legacy-only users. |
| Intent alignment | SQL and schema access forms bypass audit | Low | Patch representative valid forms. |
| Blind hunter | Populated verification missing from plan | False | Disposable PostgreSQL 17 results were recorded after the implementation handoff completed. |
| Blind hunter | Rollback across deletion lacks recovery instruction | Medium | Patch operator guidance to restore the pre-upgrade backup. |
| Blind hunter | ONLY and later DROP targets bypass audit | Low | Patch SQL matcher. |
| Blind hunter | Namespace and transaction alias accesses bypass audit | Low | Patch property matcher. |
| Blind hunter | Extension-bearing imports bypass audit | Low | Patch schema module matcher. |
| Blind hunter | Schema heading attributes tables to Auth.js | Low | Patch stale heading. |
| Blind hunter | E2E origin comment attributes callback checks to Auth.js | Low | Patch stale comment. |
| Blind hunter | Account upgrade notice is under MFA | Low | Patch placement. |
| Blind hunter | Secret docs omit deletion preview fingerprints | Low | Patch both descriptions. |
| Blind hunter | Historical fixture lacks a seeded session assertion | False | Fixture inserts a session, applies only 0012, and asserts its session token. |
| Edge case hunter | TRUNCATE ONLY and COPY bypass audit | Low | Patch SQL matcher. |
| Verification gap | Future data-only migrations can escape schema-only checks | Low | Defer the pre-existing regression gap. Exact SQL assertions and populated run cover 0018. |
| Verification gap | FROM ONLY bypasses audit | Low | Patch SQL matcher. |

## Verification

- Run `npx vitest run scripts/migrations.test.mjs scripts/docker-config.test.mjs` and the disposable upgrade and drift checks before broad validation. Run the docs site build and inspect generated self-hosting content.
- Apply `npm run db:migrate:e2e` before affected E2E. Story 13.11 already covers the legacy-cookie rejection in `tests/e2e/features/auth.feature` and `tests/e2e/steps/auth.steps.ts`. Reuse that coverage because this story changes schema and setup with no new user-facing flow. Let the validator select coverage using the repository map.
- Targeted Vitest passed with 75 tests across the migration, E2E server, and Docker config files.
- PostgreSQL 17 upgrade and drift checks passed. Docs site built and generated upgrade content was inspected. E2E database migration applied successfully.
- **Build-validator result:** Lint, TypeScript, production build, and coverage passed. Coverage ran 9,722 tests with 98.6% lines, 98.05% functions, and 95.06% branches. Affected E2E had 1,460 passes and one timeout in “A replacement makes an opened reset context unavailable” while waiting for the Password field. The isolated rerun passed (2 tests including setup).
