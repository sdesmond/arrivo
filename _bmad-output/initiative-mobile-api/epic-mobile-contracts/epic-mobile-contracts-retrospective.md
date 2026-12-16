---
epic: epic-mobile-contracts
date: 2026-12-16
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospective: Mobile API contracts and prerequisites (epic 14)

## Epic summary

| Ref | Title | plan status | `tickets.py` status / state |
| --- | --- | --- | --- |
| 14.1 | Prove one endpoint from response schema to OpenAPI | built | built / review |
| 14.2 | Give every trip row a version | built | (none) / planned |
| 14.3 | Refuse a stale event edit | built | (none) / planned |
| 14.4 | Refuse stale edits across the trip | built | (none) / planned |
| 14.5 | Open live updates and files to app sessions | built | (none) / planned |
| 14.6 | Keep retries safe for 30 days | built | (none) / planned |
| 14.7 | Settle the deferred contract answers | built | (none) / planned |
| 14.8 | Give phones the reads only pages have | built | built / review |
| 14.9 | Add response schemas for trip content | built | built / review |
| 14.10 | Add response schemas for sharing, places and profile | built | built / review |
| 14.11 | Finish response schemas and close the list | built | built / review |
| 14.12 | Measure the snapshot and decide on delta sync | built | (none) / planned |
| 14.13 | Refactor sweep | built | (none) / planned |
| 14.14 | Verify the phone flow end to end | built | built / review |

`pending_tickets` from the tool: 14.2–14.7, 14.12, 14.13. The user said to treat all stories as built. All 14 are at `built`, none called done.

Range: `c9b71c43..b06537e9` (14.1 baseline to the 14.14 merge): 57 commits, 15 merges (14 measured), 454 files. One epic range used; per-ticket ranges were not measured. PRs #709–#713 (deferred-work fixes, not epic 14 tickets) are cut from the range; findings were checked against `HEAD` (`64b13858`).

Evidence: epic file, 14 plans, `deferred-work.md`, `plan-close-deferred-work.md`, `full-suite-run-record.md`, epic 13 retrospective, git evidence.
Not available or not read: session logs (not checked, so no log-based process analysis); story files (none in the folder).
Narrowing: no subagents and no `bmad-review` run. Lenses were applied inline to the version trigger, `route.ts`, stream and storage routes, proxy diff, reservation update and plan records. The full diff was not read line by line.

## Findings

### Process and ticket state

1. **Eight plans are invisible to the ticket tool.** 14.2–14.7, 14.12 and 14.13 write `ticket: "14.x"`; `tickets.py` matches the entry id (`"2"`). `next` therefore lists 14.2 as ready to start and 14.3–14.7, 14.12, 14.13 as blocked (source: `tickets.py next`/`status` `problems`; plan frontmatter). A build session could redo shipped work. **Fix now.** Lesson: the plan-writing step should copy `find`'s `id`, never its `ref`.
2. **14.4 and 14.5 shipped without independent review.** 14.4's Implementation Notes say "self-review only"; 14.5 has an empty Review Triage Log; both have `review: ""`. They cover the conflict checks on 11 resources and the proxy change that makes stream and storage paths public. The inline check here found 24 handlers opting in and 24 `assertRowVersion` calls, and both newly public prefixes authenticate in the route. **Accept** the code; lesson: an empty `review` value should block `built`.
3. **Seven pinned reviews record no reason.** 14.8–14.14 have `review_source: "pinned"` and no reason in the plan, against the build's own rule. **Accept**; process lesson.
4. **The full-suite run record contradicts itself.** `full-suite-run-record.md` says "pending user run" in its header while its table cites a 2026-12-15 full run. The last full pass recorded elsewhere is 1,545 scenarios on follow-up story C (`plan-close-deferred-work.md:105`); none is recorded after stories D–F, which also removed nine scenarios. **Fix now:** run `npm run test:e2e` before the branch goes to `main` and record it.
5. **14.12 did not run the build validator.** The blocker is recorded (docs and scripts only). 14.13 and 14.14 later ran lint, TypeScript, build and coverage over the tree. **Accept.**

### Aggregate views

6. **Duplicated credential rule.** `stream-route.ts` repeats `route.ts`'s "bearer token or session cookie, not both" refusal, same message. **Defer:** extract one helper when either file next changes.
7. **`AGENTS.md` does not mention `streamRoute`.** It says route handlers authenticate through `apiRoute`; three GET routes now use a second wrapper with no CSRF check or rate limit. **Fix now:** one line in `AGENTS.md`.
8. **A versioned parent delete does not see child changes.** `If-Match` checks one row's `version`; deleting a checklist, packing list or day still removes children changed since the client read them. `docs/api-v1.md` Row versions says each row versions itself but does not spell out this consequence for deletes. Done when 4 is met per row. **Fix now (docs):** state it before the contract freezes.
9. **Retention sweep capacity.** 30-day retention keeps about 30 times more rows, while a pass still removes at most 20,000 every 12 hours (`idempotency-retention.ts`). `created_at` is indexed. Triaged and rejected in 14.6 (needs over 40,000 keyed writes a day). **Accept.**
10. **Response schema types are partly unchecked at compile time.** New optional fields on hand-written unions, and two `as z.ZodType<...>` casts, escape `tsc`; drift surfaces only in tests and E2E (14.10 and 14.11 triage logs). **Accept.**
11. **Size.** Largest new runtime source is `openapi.ts` (+253, 240 lines) and `response/admin.ts` (146 lines). No new god class. `src/data/types.ts` is 1,587 lines, mostly from before this epic. **Accept.**

### Done when

| # | Criterion | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Bearer-only phone flow on the production build | Met | `api-phone-flow.feature`; passed here |
| 2 | Every endpoint has a response schema; OpenAPI agrees | Met | `openapi.test.ts` passed here |
| 3 | 30-day window; snapshot measured | Met | `adr-trip-snapshot-delta-sync.md` (large trip 133,003 B gzip, under 200 KB); 14.6 validator record |
| 4 | Stale edit or delete refused; web unchanged | Met per row (finding 8) | `api-edit-conflicts` passed here |
| 5 | Deferred contract items settled and documented | Met | 14.7 and follow-up PRs #709–#710 |

## Behavior verification

At `HEAD`, on a production build: `@feat:api-phone-flow`, `@feat:api-edit-conflicts` and `@feat:api-live-updates`, 32 of 32 passed (including setup). `openapi.test.ts` and `feature-map.test.mjs`, 46 of 46 passed. Not exercised: the full E2E suite, a real phone client, the 30-day expiry over elapsed time.

## Previous-retro follow-through

Previous: `epic-unified-sessions/epic-unified-sessions-retrospective.md`.

| Item (owner) | Landed? |
| --- | --- |
| Update and close 13.13 (process owner) | Yes: 13.13 is `done`; its plan reads `status: done`. The `deleteAccount` log line was not rechecked |
| Mark 13.1–13.12 and 13.14 done (process owner) | Yes: `tickets.py status` shows all `done` |
| Decide on a full E2E rerun (user) | Yes: a 2026-12-15 full run is cited in the run record |
| Owner for setup hardening and completion throttling (developer) | Yes: name cap and unique-violation mapping built in follow-up story D; per-IP limit and throttling declined with reasons (`plan-close-deferred-work.md`) |
| Decide the merge-time "mark done" step (process) | No evidence found; epic 14 is again 14 of 14 at `built` |

## Action items

1. Developer: change the eight plans' `ticket` values to the entry ids (`"2"`–`"7"`, `"12"`, `"13"`). (Finding 1)
2. User: run `npm run test:e2e` on the merge candidate and update `full-suite-run-record.md`. (Finding 4)
3. Developer: document the parent-delete behavior in `docs/api-v1.md`. (Finding 8)
4. Developer: add `streamRoute` to the `AGENTS.md` route-handler convention. (Finding 7)
5. Process owner: close `plan-close-deferred-work.md` (still `draft`; its PRs #709–#713 are merged) and mark epic 14's tickets done through `bmad-ticket`.
6. Process owner: require a review result and, when pinned, its reason before a plan is `built`; decide the mark-done step, open for three epics. (Findings 2, 3)

Applied 2026-12-16 at the user's request, on `chore/epic-14-retro`:

1. Done: eight plans now use the entry id.
2. Done: 1,540 of 1,540 passed on `64b13858`; recorded in the run record.
3. Done: `docs/api-v1.md`, Row versions.
4. Done: `AGENTS.md`.
5. Done: the plan is `done`; all 14 tickets are marked `done`.
6. Done: three rules added to the initiative `AGENTS.md` (ticket id, review recorded before `built`, mark `done` on merge).

## Decision records

- Approved and written: `docs/decisions/adr-row-versions-are-maintained-by-a-database-trigger.md` (14.2 plan Design Notes; `drizzle/0021_row_version_trigger.sql`). No existing record mentions the trigger or its `arrivo.keep_version` opt-out.
- Already recorded, not proposed: opt-in `If-Match`, response schemas and OpenAPI, no delta sync, 30-day expiry (`adr-api-contracts.md`).

## Acceptance verdict

**accepted-with-open-items**, criteria declared (Done when 1–5 met).

Machine verdict: **rejected**, forced by eight tickets the tool reports unfinished (14.2–14.7, 14.12, 14.13). Human override: the user directed that all stories be treated as built; the plans read `built` and their merges are in the range. Open items at the verdict: findings 1, 4, 7, 8, all since resolved (see Action items). Finding 6 stays deferred.

## Open questions

- Should a versioned delete of a checklist, packing list or day ever refuse on changed children, or is documenting it enough?
