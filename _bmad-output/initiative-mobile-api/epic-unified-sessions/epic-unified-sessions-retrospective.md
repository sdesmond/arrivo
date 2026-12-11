---
epic: epic-unified-sessions
date: 2026-12-10
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospective: Unified web and app sessions (epic 13)

## Epic summary

Tickets (build order from `tickets.py status`):

| Ref | Title | status / state |
| --- | --- | --- |
| 13.1 | Sign in with a password on a database session | built / review |
| 13.2 | Complete MFA sign-in through the API | built / review |
| 13.3 | Sign out through the API | built / review |
| 13.4 | End sessions on user_sessions for signed-in security operations | built / review |
| 13.5 | Create the first admin through the API | built / review |
| 13.6 | Complete account setup links through the API | built / review |
| 13.7 | Complete password reset links through the API | built / review |
| 13.8 | Complete admin recovery links through the API | built / review |
| 13.9 | Issue and accept app bearer sessions | built / review |
| 13.10 | List browsers and apps together in Profile, Security | built / review |
| 13.11 | Retire Auth.js and the last server actions | built / review |
| 13.12 | Drop the adapter tables and document the upgrade | built / review |
| 13.14 | Refactor sweep | built / review |
| 13.15 | Verify unified sessions end to end | done / done |
| 13.13 | Security review of database sessions and auth endpoints | in-review / review |

Tickets still at `built`: 13.1–13.12, 13.14 (finished by the build, not yet called done).

Unfinished (`pending_tickets`): 13.13. The user said in the interactive run that this story is finished and asked to proceed. The ticket's plan still reads `status: "in-review"`, so the machine verdict is **rejected**; the user's statement is the human override recorded in the verdict below.

Ranges (each plan records `baseline_revision`; one epic-wide range used, inferred, end at `HEAD` = `1a77e246`):
`bab9af10..HEAD` (13.1 baseline to HEAD): 58 commits, 14 merges (13 measured), 271 files. Per-ticket ranges were not run separately; the epic range was used and the narrowing is recorded here. 13.13 and the fix plan share baseline `6020fc7a`. 13.15 has no baseline (no code).

Extra plans in the epic folder not tied to a ticket row: `plan-auth-security-review-fixes.md` (done; fixes from 13.13), `plan-epic-13-size-and-e2e-audit.md` (built).

Evidence inventory:
- Available: epic file, ticket plans for all 15 tickets, git evidence for the epic range, `deferred-work.md`, previous retro (epic 12), `docs/api-v1.md`, `docs/self-hosting.md`, `docs/decisions/`.
- Missing: session logs (not checked; process-lesson analysis from logs skipped). Story files were not read separately; the plans were. Per-ticket diff ranges were not derived.
- Sub-agents and `bmad-review` were not run; the lenses were applied inline over the plans, the churn ranking and targeted source greps. Narrowed scope: no line-by-line read of the full diff.

## Findings

Disposition: fix now / defer / accept.

**Spec-to-implementation (Done when)**

1. Done when 1 (one resolver for cookie and bearer, lifetime, hourly write limit, revocation, device rules). `src/lib/db-session.ts` (163 lines) holds the resolver; 13.9 commit `763ac31c` "Accept bearer sessions in the resolver, apiRoute and proxy". Met on the plans and tests; rules not re-derived line by line. Accept.
2. Done when 2 (scoped API cookies; migrated flows pass security regression checks). Sign-in, MFA, sign-out, first admin, setup, reset and recovery all moved to `/api/v1` (commits `9d51f87f`, `560ecae7`, `480e8b57`, `e42b272f`). The security review (13.13) found three gaps and they were fixed in `446e3163`, `79a425ec`, `2b579d3a`. Met after fixes. Accept.
3. Done when 3 (migrations and upgrade instructions; AUTH_SECRET stays). `drizzle/0017`–`0019`; `0018_mixed_giant_man.sql` drops `accounts`, `sessions`, `verification_tokens`; `docs/self-hosting.md:200-203` documents the drop and "sign in once after upgrading"; `AUTH_SECRET`/`NEXTAUTH_SECRET` still documented (`docs/self-hosting.md:53-58`, `.env.example:6`). Met. Accept.
4. Done when 4 (security review complete; Auth.js deps, `use server`, old E2E waits retired). `package.json` and `src` have no `next-auth`/`@auth/` match; `"use server"` appears only in a guard test's regex (`src/lib/api/admin-routes-invariant.test.ts:107`). Old E2E waits were not checked. The review exists (13.13) but its ticket is not closed (finding 5). Mostly met. Accept, with finding 5 open.

**Process and ticket state**

5. 13.13's plan is stale against the work. `story-security-review-...-plan.md` still lists findings 1, 2 and 4 as "Open" and `status: "in-review"`, although `plan-auth-security-review-fixes.md` is `done` and the fixes are in `446e3163`, `79a425ec`, `15c24da2`. Source: both plans. Fix now: update the 13.13 plan and close it through `bmad-ticket`.
6. Review Triage Log of the fix plan has an unresolved "awaiting human" item (`deleteAccount` checks only the session version). The code now passes `lockCurrentSession` (`src/lib/services/account-password.ts:65-68`), added in `446e3163`, so the item is resolved in code but not in the log. Fix now: record it as patched.
7. Thirteen tickets sit at `built/review` instead of `done`. The same "mark done" gap was an open action in the epic 12 retro. Source: `tickets.py status`. Defer to `bmad-ticket` closure; process lesson in the actions below.

**Open / deferred security hardening**

8. Account-setup completion does not reserve a throttle attempt before bcrypt (13.13 finding 3; `deferred-work.md`). Overlapping submissions with a valid link can each hash; only one commits. Defer, availability only.
9. `POST /api/v1/setup` has no name length cap or per-IP limit, maps any unique violation to "That username is taken", and may answer 500 on a null character in `name` (`deferred-work.md`, 13.5 entries; the null character one is unverified). Defer; the route is public until setup closes. Needs an owner.
10. Populated-upgrade migration checks are manual. Migration 0018 passed a separate PostgreSQL 17 populated upgrade, but nothing automates this (`deferred-work.md`, 13.12). Defer.

**Verification gaps**

11. 13.15's full E2E pass (1,461 scenarios, zero failures) is user-reported and was taken before the review fixes and the audit's E2E removals. Later runs were affected-only: 1466 of 1467 passed on the fix plan (the one failure was the known `password-reset` "A replacement makes an opened reset context unavailable" race, analysed as a client-side status fetch race in the plan) and 845 of 845 after the audit. The full suite was not rerun on `HEAD`. Defer to the user's call before `feature/api-v1` merges to main.
12. 13.13 was a static review; it inspected code and assertions and did not rerun any suite or exercise a flow (plan Verification). The fixes got their own review lenses (`lenses_ran` on the fix plan). Accept.
13. The review fixes' cleanup test checks SQL text only (fix plan triage log: "Cleanup verified only by SQL text"). Defer: add a retention-fixture row check if wanted.

**Size and duplication**

14. Files over 250 lines: only `auth-forms.tsx` breached the component cap and was split (`auth-forms.tsx` 154, `admin-setup-form.tsx` 113). `src/lib/authorize-credentials.ts` is 333 lines and was left whole by the audit plan as one cohesive module. Accept (recorded in `deferred-work.md`).
15. Duplication across 13.6–13.8 (identical password-policy lookup and 503 mapping) was found and consolidated by 13.14 (`credential-link-policy.ts`). Resolved. Accept.
16. Churn leaders are snapshots (`drizzle/meta/0017`–`0019_snapshot.json`, about 3,200–3,400 lines each, generated) and tests (`db-session.test.ts` +496, `auth-session.test.ts` +318, `authorize-credentials.test.ts` +242). No runtime god-class: the largest runtime source growth is `db-session.ts` (+224/−61). Accept.

**Flaky E2E handling**

17. Four intermittent E2E failures surfaced during the epic and were investigated on repeat as AGENTS.md requires (trip-cover menu, MFA sign-out menu, packing label Enter, activity invitation row); fixes are in step definitions (`deferred-work.md`). The `password-reset` replacement timeout recurred in 13.12 and again in the fix plan and was fixed there as a test race. Accept.

**Stale-reference check**

18. The deferred note that `AGENTS.md` says "four auth-boundary `actions.ts` files" no longer matches: a grep of `AGENTS.md` for "auth-boundary" returns nothing. Resolved.

## Behavior verification

Runtime behavior was not exercised in this retrospective. The evidence is indirect: the user-reported full E2E pass (13.15), the validator results recorded in the fix plan, audit plan and sweep plan (lint, TypeScript, build, coverage 97.76–98.60% lines, 95.05–95.06% branches, affected E2E), and static checks for Auth.js removal and migrations done here.

## Previous-retro follow-through

Previous retro: `epic-web-api-cleanup/epic-web-api-cleanup-retrospective.md` (epic 12).

1. Developer: build `plan-epic-12-retrospective-remediation.md`. Landed: the plan is `status: "built"` and `deferred-work.md` records entries completed on `story/12-9-retro-remediation` on 2026-12-07 (repeat-failure rule in `AGENTS.md`, `scenario-fixture.ts` lock).
2. Process owner: mark 12.1–12.8 done through `bmad-ticket`. Epic 12 reads `status: done` in `tickets.py status`; individual ticket states were not checked.
3. Process owner: decide or drop epic 8's carried items, a merge-time "mark done" step, and merge-base affected-E2E. No evidence found. The mark-done gap recurs here (finding 7).

## Action items

1. Process owner: update the 13.13 plan (findings 1, 2, 4 resolved by the fix plan; log the `deleteAccount` item as patched) and close 13.13 through `bmad-ticket`. Awaiting human.
2. Process owner: mark 13.1–13.12 and 13.14 done through `bmad-ticket` after the epic is accepted. Awaiting human.
3. User: decide whether to rerun `npm run test:e2e` on `HEAD` before `feature/api-v1` merges to main (finding 11).
4. Developer: owner for `POST /api/v1/setup` hardening (name cap, per-IP limit, unique-violation mapping, null-character check) and setup completion throttling (findings 8, 9). Awaiting a decision to build or accept.
5. Process lesson: decide the merge-time "mark done" step. The gap has now shown up in epic 12 and epic 13.

None of these were applied by this run.

## Decision records

- Approved and written: `docs/decisions/adr-mfa-tickets-are-single-use-through-consumed-challenges.md` (plan `plan-auth-security-review-fixes.md`, commits `2b579d3a`, `79a425ec`).
- Approved and written: `docs/decisions/adr-security-writes-lock-the-actors-session-row.md` (same plan, commit `446e3163`).
- Not proposed: epic note decisions on dual-read cut-over and `trusted_devices`/`user_sessions` split, which the epic file already records; the setup-cookie ADRs already exist.

Neither ADR is committed.

## Acceptance verdict

**accepted-with-open-items**, criteria declared (epic file Done when 1–4).

Machine verdict: **rejected**, forced by unfinished ticket 13.13 (`status: in-review`). Human override: the user stated 13.13 is finished and asked to proceed. On that basis, with the review's three open findings fixed and tested (`446e3163`, `79a425ec`, `15c24da2`, `6d53f5ca`) and four Done-when items met on the evidence above, the verdict is accepted-with-open-items. Open items: findings 5–6 (13.13 plan and ticket state), 8–10 (deferred hardening), 11 (full E2E not rerun on `HEAD`). If 13.13 is not actually closed, the machine **rejected** verdict stands.

## Open questions

- Should `POST /api/v1/setup` and setup completion get throttling before release, or stay deferred as availability-only?
- Is a full `npm run test:e2e` on `HEAD` wanted before the merge to main?
- Old E2E waits (Done when 4) were not checked; confirm they are gone.
