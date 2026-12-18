---
title: "API docs state the wall-clock time convention"
type: chore
ticket: "5"
created: "2026-12-18"
status: built
baseline_revision: "f9a6437cc8a4ee1fbac375fa6bc28658a97e14c6"
route: oneshot
route_source: auto
risk: low
review: quick
review_source: auto (no subagents authorized; diff reviewed inline, no findings)
lenses_ran: []
review_loop_iteration: 0
context: ["docs/api-v1.md", "src/lib/utils.ts"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E4

**Problem:** `docs/api-v1.md` types `startAt` as "ISO 8601, UTC", so a client reads event and reservation times as instants and shifts them into the device zone.

**Approach:** Add a "Times" convention section to the API reference: `startAt`/`endAt` are destination wall-clock times carried as `YYYY-MM-DDTHH:mm:00.000Z`, where `Z` carries no meaning. Point the `TripEvent` type comment at it.

</frozen-after-approval>

## Implementation Notes

Oneshot: docs-only, ~10 lines. Verified against the code: `combineDateAndTimeToIso` (`src/lib/utils.ts`) builds the `...:00.000Z` form, columns are `timestamptz`, and `db-mappers.ts` returns `toISOString()`, so a non-`Z` offset comes back shifted to UTC. Added `### Times` under Conventions in `docs/api-v1.md`. `openapi.json` unchanged (no contract change).

## Verification

**Commands:**

- `npx vitest run src/lib/api/api-reference.test.ts` -- expected: pass
- `npx prettier --check docs/api-v1.md` -- expected: pass

**Build-validator result:** Not run: docs-only change, no runtime source touched, affected E2E resolves to NONE. Targeted `api-reference.test.ts` (58 tests) and prettier pass.
