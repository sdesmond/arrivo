---
title: "Open live updates and files to app sessions"
type: "feature"
ticket: "14.5"
created: "2026-12-11"
status: "built"
baseline_revision: "df78849379b70fb203a49ca262da0f7928fd1eb4"
route: "full"
route_source: "auto"
risk: "high"
review: ""
review_source: ""
lenses_ran: []
review_loop_iteration: 0
context:
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The two live-update streams and the stored-file route sit outside `/api/v1`: the proxy redirects a request with no cookie to `/sign-in`, and the routes use page helpers that redirect or call `notFound()`. An app holding only a bearer token can neither stream nor download (E4).

**Approach:** Keep the three addresses. The proxy lets them through; a new `streamRoute` wrapper authenticates with `requireApiUser()` (bearer or cookie) and answers every failure in the API error envelope. `meta` gains `live-updates` and `stored-files`; `docs/api-v1.md` documents the three and their events.

## Boundaries & Constraints

**Always:** Branch `story/14-5-live-updates-and-files-to-app-sessions` from latest `feature/api-v1` (`git pull --ff-only` first); PR base `feature/api-v1`. Successful bodies, headers and addresses are unchanged for signed-in web users. Trip access uses `requireTripRole(tripId, userId, "viewer")` (404 for a stranger, never `notFound()`). A request with both a bearer token and a session cookie is 400 `bad_request`, as in `apiRoute`. A stream checks the session only when it opens; a later revocation does not close it (documented). Stored-file failures use the envelope: malformed key 400 `bad_request`, missing owner or file 404 `not_found`, unsupported extension 400 `bad_request`. A browser with no session now gets 401 JSON from these three paths instead of a sign-in redirect (the app shell already redirects pages). Avatars stay readable by any signed-in user, app sessions included.

**Never:** No CSRF/origin check, rate limit or `Idempotency-Key` on these routes (web GETs had none; EventSource cannot send headers anyway). No move to `/api/v1`, no new event types, no change to `trip-events.ts` fan-out, no session recheck inside an open stream. No change to `apiRoute` or its options.

## I/O & Edge-Case Matrix

| Scenario           | Input / State                                 | Expected Output / Behavior               | Error Handling                |
| ------------------ | --------------------------------------------- | ---------------------------------------- | ----------------------------- |
| App opens stream   | Bearer only, trip viewer or above             | 200 `text/event-stream`, heartbeat first | none                          |
| App gets event     | Open trip stream, another user edits the trip | `itinerary-changed` frame arrives        | none                          |
| App downloads file | Bearer only, document on a trip it can read   | 200 file bytes, same headers as web      | none                          |
| No session         | No bearer, no cookie                          | nothing sent                             | 401 `unauthenticated`         |
| Dead bearer        | Unknown, expired or revoked token             | nothing sent                             | 401 `unauthenticated`         |
| Pending MFA        | Session still owing enrollment                | nothing sent                             | 403 `mfa_enrollment_required` |
| Stranger           | Valid session, no access to the trip          | nothing sent                             | 404 `not_found`               |
| Two credentials    | Bearer and `arrivo_session` cookie            | nothing sent                             | 400 `bad_request`             |
| Signed-in web user | Cookie only, any of the three                 | exactly as before                        | none                          |

</frozen-after-approval>

## Code Map

- `src/proxy.ts` -- redirects cookie-less requests; add `/api/storage`, `/api/users/me/events` and `/api/trips/:id/events` as public (routes authenticate). Keep prefix rule: `/api/storagex` stays protected.
- `src/proxy.test.ts` -- lists `/api/storage/x.jpg` and `/api/users/me/events` as redirected; move them to public.
- `src/lib/api/auth.ts` -- `requireApiUser()` resolves bearer or cookie, 401/403; reuse. `src/lib/api/errors.ts` -- `errorResponse` maps `TripNotFoundError` to 404; reuse. `src/lib/api/route.ts:148-155` -- two-credential check to copy.
- `src/lib/api/stream-route.ts` (new) -- `streamRoute(handler)` returning a route handler; colocated `stream-route.test.ts`.
- `src/app/api/users/me/events/route.ts`, `src/app/api/trips/[tripId]/events/route.ts`, `src/app/api/storage/[...path]/route.ts` -- swap `requireUser`/`assertTripAccess` for `streamRoute` and `requireTripRole`; keep `server-only` and addresses. Colocated `route.test.ts` each mock `@/lib/auth-helpers`; rewrite for the new seams.
- `src/lib/services/trip-access.ts` -- `requireTripRole`; do not change.
- `src/lib/api/contract/meta.ts`, `contract/meta.test.ts`, `src/app/api/v1/meta/route.test.ts`, `tests/e2e/steps/api-session.steps.ts` -- capabilities list; add the two strings. Regenerate `docs/openapi.json` only if the test says it drifted.
- `docs/api-v1.md` -- Metadata section (line ~283) and a new "Live updates and files" section; events come from `LiveSyncEvent` in `src/data/types.ts:1146`.
- `tests/e2e/features/api-live-updates.feature` + `tests/e2e/steps/api-live-updates.steps.ts` (new); register in `tests/e2e/feature-map.mjs` (entry `api-live-updates`; add the three routes and `stream-route.ts` to `dashboard-live-sync`, `trip-live-refresh` and the `STORAGE` group as needed). `src/proxy.ts` is already in `SHARED_GLOBS`, so the full suite runs.
- Do not touch: `src/lib/trip-events.ts`, `src/lib/use-live-sync.ts`, `src/lib/storage/**`.

## Tasks & Acceptance

**Execution:**

- [ ] `src/proxy.test.ts` -- public cases for the three paths, protected case for `/api/storagex` and `/api/trips/id/events/x` -- tests first
- [ ] `src/lib/api/stream-route.test.ts` -- 401, 403, 404, both-credentials 400, cookie and bearer success, handler error mapping
- [ ] `src/app/api/**/route.test.ts` (three) -- envelope answers and unchanged success headers
- [ ] `src/lib/api/contract/meta.test.ts`, `src/app/api/v1/meta/route.test.ts` -- expect the two new capabilities
- [ ] `tests/e2e/features/api-live-updates.feature`, `tests/e2e/steps/api-live-updates.steps.ts` -- bearer-only stream receives a change, bearer-only download, no session 401, stranger 404
- [ ] `src/proxy.ts`, `src/lib/api/stream-route.ts`, the three routes, `contract/meta.ts` -- implement until green
- [ ] `docs/api-v1.md`, `tests/e2e/feature-map.mjs`, `tests/e2e/steps/api-session.steps.ts` -- docs and registration

**Acceptance Criteria:**

- Given an app session token and no cookie, when it opens either stream or requests a stored file it may read, then it gets the same body a web user gets.
- Given no session, a dead token, a stranger, or a session owing MFA enrollment, when it calls any of the three, then it gets 401, 401, 404 and 403 in the API error envelope and no redirect.
- Given `GET /api/v1/meta`, then `capabilities` includes `live-updates` and `stored-files` and `docs/api-v1.md` matches.

## Implementation Notes

## Plan Change Log

## Review Triage Log

## Design Notes

`/api/trips/:id/events` is not a prefix of anything public, so the proxy matches it with one anchored pattern; the other two use the existing prefix list.

## Verification

**Commands:**

- `npx vitest run src/proxy.test.ts src/lib/api src/app/api` -- expected: pass
- `npm run test:e2e:affected` -- expected: pass (proxy edit may select the full suite)

**Manual checks (if no CLI):**

- On the production build, `curl -N -H "Authorization: Bearer <token>"` against both streams and a document URL succeeds; the same without the header is 401.

**Build-validator result:** PASS — lint pass; tsc pass; production build pass; coverage pass (9929 tests; lines 97.79%, branches 95.09%, functions 98.07%); affected E2E pass (full suite via shared `src/proxy.ts`, 1056 scenarios). Extra: `@feat:api-live-updates` 18/18; web live-sync/documents features 21/21. Not E2E-covered: pending-MFA 403 (unit-tested only). Branch `story/14-5-live-updates-and-files-to-app-sessions`, PR base `feature/api-v1`; not committed or pushed.
