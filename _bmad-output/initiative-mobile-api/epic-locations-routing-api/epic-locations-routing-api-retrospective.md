---
epic: epic-locations-routing-api
date: 2026-11-30
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospective: Location search and routing through the API (epic 8)

## Epic summary

Eight tickets, build order 8.1 to 8.8, one linear PR chain (#598-#606) onto `feature/api-v1`, followed by epic-scoped fixes #607 (`fix/epic-8-deferred-work`), #609 (`fix/epic-8-logging-cover-search`) and the closure PR #610 (`chore/close-epic-8`). `pending_tickets` is empty (`tickets.py status`, 2026-11-30). The epic file is `status: done` with a 2026-11-30 closure decision, but every ticket row is still `status: built`, `state: review`.

| Ticket | Title                                                             | Status                 |
| ------ | ----------------------------------------------------------------- | ---------------------- |
| 8.1    | Search and retrieve locations through the API                     | built (state `review`) |
| 8.2    | Day route summary through the API                                 | built (`review`)       |
| 8.3    | Schedule conflicts through the API                                | built (`review`)       |
| 8.4    | Event distance through the API and remove legacy routing handlers | built (`review`)       |
| 8.5    | Move the cover picker to the location endpoints                   | built (`review`)       |
| 8.6    | Serve static map covers through the API                           | built (`review`)       |
| 8.7    | Refactor sweep                                                    | built (`review`)       |
| 8.8    | Verify locations and routing end to end                           | built (`review`)       |

All eight are finished (`built`); none has been called `done`.

**Ranges** (baselines form one chain; `git_evidence.py` per range):

| Ticket | Range                                   | Commits / merges     | Note                                                                                                                                                                                     |
| ------ | --------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 8.1    | `1eb42382..2591c07d`                    | 7 / 1                |                                                                                                                                                                                          |
| 8.2    | `2591c07d..26fe18e9`                    | 3 / 1                |                                                                                                                                                                                          |
| 8.3    | `26fe18e9..3d562eb2`                    | 42 / 15 (2 measured) | Includes #601 `chore/merge-main-api-v1` (main merged in: `update-check`, packing, lockfiles). Story's own work is PR #600 (`a8ef330e`, 14 files +686/-171 under src/tests/docs/scripts). |
| 8.4    | `3d562eb2..928f26a4`                    | 6 / 1                |                                                                                                                                                                                          |
| 8.5    | `928f26a4..df9549bb`                    | 2 / 1                |                                                                                                                                                                                          |
| 8.6    | `df9549bb..ddd57a3f`                    | 3 / 1                |                                                                                                                                                                                          |
| 8.7    | `ddd57a3f..b30c167d`                    | 9 / 1                |                                                                                                                                                                                          |
| 8.8    | `b30c167d..HEAD` (`fc68f42c`), inferred | 22 / 6 (5 measured)  | Includes #606 (8.8), #607 and #609 (epic 8 follow-ups), #610 (closure), and #608 `fix/template-reuse-flake` (not this epic).                                                             |

Whole epic `1eb42382..fc68f42c`: 94 commits, 27 merges (13 measured), 215 files. Per-PR first-parent diffs under `src tests docs scripts drizzle` (excluding #601/#608): #598 +2963/-888, #599 +565/-99, #600 +686/-171, #602 +502/-674, #603 +344/-686, #604 +469/-248, #605 +861/-100, #606 +434/-274, #607 +3651/-6 (3,241 of it `drizzle/meta/0016_snapshot.json`), #609 +244/-25.

**Evidence inventory.** Available: epic file with Done when and dated decisions, initiative file, eight plans (all with Review Triage Log and Verification), follow-up plans `plan-8-3-linked-event-conflicts.md`, `plan-epic-8-deferred-work.md`, `plan-epic-8-logging-cover-search.md`, `deferred-work.md`, epic 7 retrospective, git history. Missing: story files (none pulled; entries hold intent), session logs (process-lesson analysis from logs skipped; process findings below come from plans only).

You gave no going-in concerns (the run did not pause for them).

## Findings

Sources: plans, `git_evidence.py`, current tree at `fc68f42c`, and `bmad-review` (adversarial, edge-case, verification-gap) over the per-PR diffs of #598-#600, #602-#607, #609 under `src`, `tests/e2e`, `docs/api-v1.md`, `drizzle/*.sql` (14,848-line staged diff). The verification-gap lens failed once with an API error and was rerun over the final-state files plus the 8.8 invariant table instead of the full diff (narrowed scope). Every lens finding below was re-checked against the current file before it was kept; findings already in a story Review Triage Log or `deferred-work.md` were dropped.

### Spec reconciliation (Done when)

- **D1 met.** Every location and routing caller uses `api()` with a v1 contract: `use-location-autocomplete.ts:95,159`, `cover-location-search.tsx:67,102`, `use-day-route-summary.ts:69`, `use-schedule-conflicts.ts:49`, `use-route-for-event.ts:139`. No `"use server"` file mentions Mapbox or the routing engine (`grep`); `src/app/api/trips/*/` holds only `events`; `route-client.ts` and `src/app/(app)/trips/actions.ts` are gone; `/api/mapbox/static` survives only as the read-side rewrite constant `db-mappers.ts:65` and the docs note `docs/api-v1.md:753`.
- **D2 met.** `map-tab.feature` "View in Itinerary is not undone by slow route lookups finishing afterwards" (8.2, kept by 8.8) passed in the closure full run; routing hooks stay off server actions.
- **D3 met.** 8.8 invariant table names a passing test for provider failure, timeout, stale drop, navigation, anonymous and foreign-trip denial, and rate limiting; the verification-gap lens confirmed every named test exists (one exception, L13). Full E2E 1368/1368 on `d7e5b357` (epic file Decision 2026-11-30).

### Process and plan evidence

- **P1 (fixed at closure; process lesson). 8.8's "no legacy request" guard could not fail.** At `da0794d9` the combined scenario's watcher matched `/api/routing/`, a path that never existed (legacy handlers were `/api/trips/:id/routing/*`). 8.8's invariant table row "Combined flow, no legacy `/api/mapbox/` or `/api/routing/` request" was therefore unproven, and its four-lens review did not catch it. Fixed in `4bc675e7` (#610), which also mapped `services/mapbox.ts` to the two routing features after #609 made `route.ts` import it. The closure full run predates `4bc675e7`; this retro reran the combined scenario on `fc68f42c`: 2 passed. Lesson: an absence assertion needs the same mutation check 8.8 applied to its unit guards (plan Implementation Notes).
- **P2 (fix now, low). Ticket status still not updated at merge — fourth epic running.** Epic file `status: done`, every ticket `built`/`review` (`tickets.py status`). Same as epic 7 F7 and epic 6 action 4.
- **P3 (accept). No validator pass marker for 8.5, 8.6 or 8.7.** 8.5 and 8.6 hit the `template-reuse` flake (now diagnosed as a product refresh stall, `deferred-work.md` "Fix the trip page's refresh stall", still `@fixme`); 8.7's affected run was cut short by low memory, then passed on the committed code (927/927) without a marker. Covered by the closure full run.
- **P4 (accept, already decided). Migration 0016 under an epic whose decisions leaned on "no migrations".** Epic Decision 2026-11-27 chose rewrite-on-read for cover URLs because initiative Done when 4 allowed no migration; #607 then added `drizzle/0016_glamorous_the_hood.sql`. Accepted as an exception (epic Decision 2026-11-30). The rewrite-on-read decision still stands on its own.
- **P5 (accept, already decided). Foreign-event and denial checks rest on unit tests.** 8.2 triage patched in a real-HTTP foreign-event scenario, 8.3 extended it, 8.8 moved it to `route-request.test.ts` and route tests by intent. Accepted by epic Decision 2026-11-30; recorded so later retros stop re-flagging it.

### Aggregate views

- **A1 architecture delta (clean).** No `src/lib` file imports `@/app` (`grep`). Legacy routing handlers, `route-client.ts` and the location server actions are deleted. One new `apiRoute` exemption, `GET /api/v1/maps/static`, is recorded in `handler-coverage.test.ts` `EXEMPT` and the docs. New shared modules (`services/mapbox.ts`, `api/auth-redirect.ts`, `route-cache-retention.ts`) sit in `src/lib` and are classified in `feature-map.mjs`.
- **A2 duplication (defer, low).** The tile fetch exists twice: `api/v1/maps/static/route.ts` (stub, 10 s header deadline, client abort, upstream content type) and `services/trip-cover-generation.ts:68-81` (no `E2E_MAPBOX_STUB`, no `mapboxStatic` budget, whole body read, saved as `image/jpeg` regardless of content type). 8.7 intent-11 rejected sharing only the URL; the behavioral drift is wider. The three routing routes' duplicated body `.catch` was triaged (8.4 BH13) — accepted.
- **A3 size growth (accept).** No god class. Largest epic runtime files: `route.ts` 300 lines, `cover-location-search.tsx` 251, `use-location-autocomplete.ts` 238, `cover-search.ts` 219; 8.1 split `reservation-edit-drawer.tsx` to 78. Large churn is config and docs: `feature-map.mjs` +163/-79 (1,431 lines), `docs/api-v1.md` +174/-35 (1,060).
- **A4 pattern divergence (defer, low-medium).** #598/#605 gave location and cover search the shared `authRedirectPath`; the three routing hooks (`use-schedule-conflicts.ts:59-60`, `use-day-route-summary.ts:80-81`, `use-route-for-event.ts`) and the cover tab's photo and destination loads (`cover-image-picker-search-tab.tsx` catches) still swallow 401/403/429 as empty or unavailable. A lost session shows "no conflicts" instead of redirecting.

### Diff-scope lenses (cross-ticket boundaries)

- **L1 (defer, medium). Transit trips never get the walk-threshold fallback.** `route.ts:112-115` (8.7) makes uncached transit `unavailable`; `resolveHopRoute` (`route.ts:191`) returns on a non-ready first route, so the walk re-lookup never runs even for hops under `walkThresholdMeters`. Pre-8.7 the transit call also failed, so not a regression, but 8.7 closed the transit entry without seeing the interaction. Clients also keep polling distance every 60 s and posting summary/conflicts for a fixed `unavailable` (adversarial 3). Edge-case and adversarial lenses both found it.
- **L2 (defer, medium; decide before epic 14). One routing token buys up to 198 Directions calls.** `day-summary` and `conflicts` spend one `mapboxRouting` token (120/min, `rate-limit.ts:19`) per request, but `resolveDayHopRoutes` (`route.ts:219-229`) fires up to 99 hops at once, each possibly with a second walk lookup, on client-posted coordinates. Same cost model as the legacy handlers; now on a public contract mobile clients will call. Both lenses.
- **L3 (defer, medium). Live-origin cache rows outrun the #607 sweep.** Distance lookups key on GPS rounded to 6 decimals (`route.ts:27`), so jitter makes most 60 s polls a new row holding a live position; the sweep deletes at most 20 × 1,000 rows per pass (`route-cache-retention.ts:9-10`), one pass per 12 h per process (`activity-maintenance.ts:47`). Pre-#607 backlog also drains slowly. Contradicts the closure note "deleted by the next maintenance pass".
- **L4 (accept; note for self-hosters). 0016 builds its index without `CONCURRENTLY`** (`drizzle/0016_glamorous_the_hood.sql:1`) on a table never pruned before, blocking route upserts during the deploy migration. The migration is applied; do not edit it. Worth a line in the release notes.
- **L5 (defer, low). DB errors in `getRouteDistanceTime` are logged as Directions failures and discard a fetched route.** One try/catch spans cache read, fetch and upsert (`route.ts:88-171`): a failed upsert after a paid Directions response returns `unavailable` and logs `[maps] Directions lookup failed: request failed`. Both lenses.
- **L6 (defer, low). Per-hop error logging is unthrottled** except `not configured` (`route.ts:118-122,131,138,169`): a revoked token or a Mapbox 429 writes one line per hop per render. Both lenses.
- **L7 (defer, low). `[covers] Trip cover failed: request failed` covers storage, DB and `RateLimitError` alike** (`trip-cover-generation.ts:36-40,90-92`, #609). Both lenses.
- **L8 (fix now, low). Docs say transit is unavailable for distance only.** `docs/api-v1.md:862`; the day-summary and conflicts sections (`:866-890`) do not, so a mobile client reads `unavailable` as an outage (8.7 blind-3 patched one section).
- **L9 (defer, low). The membership check model differs across the three routing routes.** `day-summary` and `conflicts` check event IDs only (`route-request.ts:14-28`) while routing client-posted coordinates; `distance` checks none. The query costs a DB round-trip and turns a collaborator's just-deleted event into a whole-day 404. Pick one model before mobile contracts.
- **L13 (fix now, medium; verification gap). Nothing tests the Directions timeout.** `route.ts:129` passes `AbortSignal.timeout(DIRECTIONS_TIMEOUT_MS)` (3000, `:26`); the invariant table's Timeout row cites `route.test.ts` "returns unavailable when the API call times out", which stubs `fetch` to reject with a ready-made `TimeoutError` and never inspects the init object (`grep` for `signal|AbortSignal|3000` in `route.test.ts`: no hit). Removing the signal passes every test. Siblings do check it (`trip-cover-generation.test.ts:96-106`, `maps/static/route.test.ts:196-213`).
- **Accepted, low:** static tile spends `mapboxStatic` before validation and the token check (`maps/static/route.ts:52-63`) — the 8.6 frozen matrix requires the limit before validation; route-cache freshness mixes DB `now()` on insert with app time on update and purge (`schema.ts:197`, `route.ts:104,164`, `route-cache-retention.ts:22`) — drift-only; retention uses the wall clock not `getNow()` — correct for retention, same reasoning as `adr-overview-freshness-uses-real-clock-not-get-now.md`.
- **Dropped:** failed tile body not cancelled (8.6 triage, rejected); `linked-events.ts` unmapped from `schedule-conflict` (8.8 B2, patched deliberately); no real-Mapbox tile test (exact URL is a unit concern; not verified as missing, not kept).

## Behavior verification

- Vitest over the epic's 25 test files (locations, mapbox, cover-search, contracts, v1 location/routing/maps routes, `route`, `route-request`, `route-cache-retention`, `url-policy`, `db-mappers`, `auth-redirect`, the five client hooks/components, `trip-cover-generation`, `feature-map`): 763 passed.
- E2E: `locations-routing.feature` combined scenario on a fresh production build at `fc68f42c` (`node scripts/run-e2e.mjs --grep="A searched event location"`): 2 passed (with auth setup), with the corrected legacy-path watcher.
- Not rerun: the full suite. Relied on the user's 1368/1368 on `d7e5b357`; between it and `fc68f42c` only `feature-map.mjs` (+2 mappings) and the watcher regex changed (`git diff --stat`).

## Previous-retro follow-through

Epic 7 retrospective (`epic-reservations-budget-api-retrospective.md`), Action items:

1. **Process owner: mark 7.1, 7.2, 7.4-7.9 done.** Landed: all 7.x rows `state: done` (`tickets.py status`).
2. **Developer: mark `deferred-work.md:345-347` and `:349-351` completed.** Landed: both entries carry `completed: 2026-11-26` lines (`deferred-work.md:348-349`, `:354`).
3. **Developer: account-deletion deletion-record audit before epic 10.** Landed: #588 (`67f31acd`), `deferred-work.md:373` `completed: 2026-11-26 on fix/account-deletion-records`.
4. **Process owner: decide AV1 and AV2.** Landed: AV2 by #589 (`3c73b1e6`, `api.steps.ts` split into 39 `api-*.steps.ts` files; `api.steps.ts` no longer exists); AV1 by `refactor/lib-without-app-imports` (no `@/app` import under `src/lib`).

## Action items

1. **Process owner: mark 8.1-8.8 done** through `bmad-ticket` (P2). The epic is already `done`; the rows lag. Consider making "mark done at merge" part of the story PR checklist — four epics have now needed this afterwards.
2. **Developer: add a Directions timeout test** in `src/lib/route.test.ts` (L13): spy `AbortSignal.timeout`, assert 3000 and the `timed out` log, as `trip-cover-generation.test.ts` does. Proposed, not applied.
3. **Developer: add the transit sentence to the day-summary and conflicts sections of `docs/api-v1.md`** (L8). Proposed.
4. **Developer: decide and fix the transit walk fallback** (L1): route sub-threshold transit hops as `walk` directly, or document that transit trips get no routing and stop clients polling. Proposed; needs your call.
5. **Process owner: schedule before epic 14 (mobile contracts)** — routing cost per request (L2; you chose per-lookup budget charging plus coarser origin rounding on 2026-11-30, recorded as one `deferred-work.md` entry "Bound Mapbox Directions spend…" together with L3's rounding), one membership model for the three routing routes (L9), and routing-hook auth handling (A4). Add to `deferred-work.md` as one entry; proposed.
6. **Developer: route-cache volume** (L3): coarser origin rounding is now in the action 5 `deferred-work.md` entry; a sweep that loops until under a full batch within a time budget stays optional; plus the release-note line for 0016's blocking index build (L4). Proposed.
7. **Developer (low, batch): logging hygiene** — split DB from Directions errors and keep the fetched route (L5), throttle per-hop error lines (L6), distinct cover-generation causes (L7), and share or align the tile fetch with the static route (A2). Proposed as one `deferred-work.md` entry.
8. **Process lesson (P1):** verify stories must mutation-check every absence assertion (a watcher that should stay empty) — break it once and see it fail — and record that in the invariant table. Owner: process owner; apply in the epic 9 verify story.

## Decision records

All three approved by you (2026-11-30) and written, uncommitted: `docs/decisions/adr-routing-reads-are-post-queries-without-idempotency.md`, `docs/decisions/adr-static-map-proxy-is-an-apiroute-exemption.md`, `docs/decisions/adr-legacy-cover-urls-are-rewritten-on-read.md`. None was covered by an existing ADR:

1. **`adr-routing-reads-are-post-queries-without-idempotency.md`** — Day summary and conflicts stay `POST` with the client's `events[]` body, reject `Idempotency-Key`, and answer body errors with 400 rather than v1's usual 422. Source: epic Decision 2026-11-27, plan 8.2 (Intent, Code Map), commit `d6c0d263`. The recorded reason is only "keeping the client's events[] body"; the 400 mapping preserves the legacy status. The record will say no fuller rationale was written down.
2. **`adr-static-map-proxy-is-an-apiroute-exemption.md`** — `GET /api/v1/maps/static` is an unwrapped handler with cookie auth and JSON error envelopes because `apiRoute` cannot return a non-JSON body and `<img>` cannot send `X-Arrivo-Client`. Source: plan 8.6 Intent, commit `0c2431fa`.
3. **`adr-legacy-cover-urls-are-rewritten-on-read.md`** — Stored `/api/mapbox/static?` cover URLs are rewritten in `dbTripToType`, with no migration and no alias route; pre-deploy tabs and replays may hold the old path for up to 24 h. Source: epic Decision 2026-11-27, plan 8.6 Design Notes, commit `0c2431fa`.

## Acceptance verdict

**accepted-with-open-items**, criteria declared. D1-D3 are met on the evidence above; all eight tickets are finished (`built`); no finding blocks a Done when item (L1-L3 are cost, capacity and fallback gaps outside the declared criteria; L13 is a missing test for behavior that exists). Open items: action items 1-8. The epic file already records your closure decision (2026-11-30); this verdict agrees with it.

## Open questions

- L1: should transit trips route walkable hops as walk, or should clients skip routing for transit entirely? Either changes the docs in action item 3.
- L2/L9: should epic 14 own routing cost and the membership model, or should a fix land before mobile clients ship?
