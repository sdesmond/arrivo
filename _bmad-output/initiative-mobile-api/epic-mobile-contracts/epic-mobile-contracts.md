---
type: epic
status: done
title: "Mobile API contracts and prerequisites"
parent: initiative-mobile-api
covers: [R9, R7]
after: []
assignee: ""
risk: high
---

# Mobile API contracts and prerequisites

## Description

Finish what a phone client needs from `/api/v1`: app sessions on live-update streams and stored files, capability metadata, retries that stay safe for 30 days, detection of conflicting edits, the reads only pages have today, settled contract answers, runtime response schemas, and generated OpenAPI with drift detection. Delta sync needs snapshot-size evidence.

## Outcome

A phone API consumer can authenticate, discover capabilities, read snapshots, and safely replay operations against the production build.

## Requirements

- E1 (R9): Every /api/v1 endpoint has a runtime response schema, checked against what the server sends in tests and E2E.
- E2 (R9): A committed OpenAPI 3.1 document is generated from the contracts; a test fails when it drifts.
- E3 (R9): GET /api/v1/meta tells a client which capabilities the server has.
- E4 (R9): Live-update streams and stored files accept app bearer sessions and answer 401 instead of redirecting.
- E5 (R9): A keyed write can be retried safely for 30 days, including on an instance only phones use.
- E6 (R9): A client can ask that an edit or delete of trip content be refused when the row changed since it was read; clients that do not ask keep today's behavior.
- E7 (R9): Pending invitations, two-factor status and cross-trip expenses are readable through the API.
- E8 (R9): Contract answers that earlier epics deferred (body errors, admin unavailable/missing answers, profile limits) are settled before the contract is frozen.
- E9 (R9): Measured snapshot sizes decide whether delta sync is needed.
- E10 (R9): A phone client using only app sessions completes the whole flow on the production build.
- E11 (R7): Each change ships its colocated tests, API E2E coverage, scenario-owned fixtures and feature-map entries.

## Done when

1. A phone API consumer can authenticate, discover capabilities, read snapshots, receive live updates, download files and safely replay operations with only a bearer token, against the production build.
2. Every endpoint has a runtime response schema, and the generated OpenAPI agrees with the contracts; drift checks pass.
3. The 30-day idempotency window is in place and verified; snapshot measurements determine whether delta sync is needed.
4. A stale edit or delete of any trip content sent with the version it was read at is refused and changes nothing; web editing is unchanged.
5. The contract items deferred to this epic are settled and documented.

## Boundaries

No native phone UI. Delta sync is not built here; entry 12 decides whether it becomes new work. Conflict detection is opt-in per request: web editing, packing templates, profile, sharing and admin stay last-write-wins. The streams and stored files keep their addresses outside `/api/v1`.

Not here: `POST /api/v1/setup` hardening, events ending before they start (issue 504), one membership model for the routing routes (epic 8 retro L9), and the order of the admin check and rate limit (epic 11 retro L-4).

R7 ownership covers tests and feature-map registration for this epic's own changes; the pilot owns shared API test infrastructure and cleanup owns final enforcement.

## References

- parent — `_bmad-output/initiative-mobile-api/initiative-mobile-api.md`, Requirements R9, R7.
- source — `docs/plans/mobile-api.md`, Architecture, Endpoint inventory, Phases (6b), and Testing.
- decision — `docs/decisions/adr-api-contracts.md`, Idempotency-Key replay and Request deadline.
- input — `_bmad-output/initiative-mobile-api/deferred-work.md`, entries deferred to epic 14.
- constraint — `AGENTS.md`, tests first, colocated tests, scenario-owned fixtures, affected E2E, and validation.
- shared contract — `docs/plans/mobile-api.md`, Architecture; pilot entry 1.1 records the shared ADRs before later migration work.

## Notes

- Branch workflow: Base branch: feature/api-v1. Build each story on its own branch created from the latest feature/api-v1; open its PR with feature/api-v1 as the base/target. Do not build or commit stories directly on feature/api-v1, and do not target main. After opening the PR, switch back to feature/api-v1; before creating the next story branch, pull the latest feature/api-v1.
- Story inheritance: Every new story entry and story file in this epic must explicitly carry this branch workflow; retain it when pulling, refining, or handing off a story.

- Decision: 2026-12-10 — Incepted: 14 entries in `tickets.toml`. The deferred start is lifted; building may begin.
- Decision: 2026-12-10 — Add all three phone reads (pending invitations, two-factor status, cross-trip expenses); the admin user list stays web-only.
- Decision: 2026-12-10 — Settle every deferred contract item before the contract is frozen. Malformed JSON is 400 and a failed field is 422 on every JSON endpoint. This reverses the deferred note that would have spread 422, and changes `adr-routing-reads-are-post-queries-without-idempotency.md`.
- Decision: 2026-12-10 — The retry window is 30 days, matching the app session's idle lifetime.
- Decision: 2026-12-10 — Detect edit conflicts now, closing the question `adr-api-contracts.md` left open. A client opts in by sending `If-Match` with the row's version and gets 412 when it is stale; the web does not send it.
- Decision: 2026-12-10 — No delta sync while a very large trip's snapshot is at or under 200 KB compressed.
- Decision: 2026-12-10 — Live-update streams check the session only when they open, so a revoked client keeps its open stream until it disconnects, as on the web today. Documented, not changed.
- Decision: 2026-12-10 — Tracer bullet is entry 1 (response schema to OpenAPI on two endpoints). Entries 2–4 (conflicts) come next as the least certain work and so the version field lands before the response schemas. One lane, because most entries edit `src/lib/api` and `docs/api-v1.md`; only entry 12 can run in parallel.
- Decision: 2026-12-10 — Kept as one epic at 14 entries rather than splitting conflict detection out.
- Carried from epic 12: `/api/users/me/events`, `/api/trips/:id/events` and `/api/storage/` (entry 5).
