---
title: "Rewrite AGENTS.md for API conventions"
type: "chore"
ticket: "5"
created: "2026-12-07"
status: "built"
baseline_revision: "d37ebaf56cf8b903ddccc9d11dde43bc7a618a2b"
route: "oneshot"
route_source: "auto"
risk: "low"
review: "quick"
review_source: "auto"
lenses_ran: ["quick"]
review_loop_iteration: 0
context: ["{project-root}/AGENTS.md", "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `AGENTS.md` and a few comments still describe server actions as the way to write features, although only the auth boundary uses them now, so agents are told to build the pattern lint rejects.

**Approach:** Replace the server-action conventions with route-handler conventions, document the `"use server"` allowlist and the wait-helper restriction as the auth exception temporary until phase 6a, and fix stale action references in `tests/e2e/feature-map.mjs`, `src/lib/invitations.ts` and `src/lib/api/idempotency.ts` (F19). Done when `AGENTS.md` and those comments mention server actions only as that exception and affected-e2e reports nothing to run.

Story branch `story/12-5-agents-md-api-conventions`, PR base `feature/api-v1`.

</frozen-after-approval>

## Implementation Notes

- Oneshot: documentation and comment edits only, well under 100 lines.
- No unit or E2E tests change: no runtime behavior changes.
- The `feature-map.mjs` header and `idempotency.ts` (F19) no longer name server actions; earlier stories fixed them. The stale references left in `feature-map.mjs` are three inline comments.
- Follow-up at the user's request (2026-12-07): fixed the deferred stale server-action comments and the others found by a sweep of `src`, comments only. Not covered by the quick review.

## Review Triage Log

- medium, patched: "Server Components call `assertTripAccess()`" was wrong; `queries.ts` makes the call, admin pages use `requireAdmin()`.
- medium, patched: `runTripWrite` bullet omitted `markChanged()` and `authorize`; `trip-write.ts` gates the after-commit effect on it.
- medium, patched: no revalidation rule for writes outside `runTripWrite`.
- low, deferred: stale server-action comments in files this story does not name.
- low, rejected: edits sit inside the `bmad:context` block; the stale lines were there, and a refresh regenerates from code.

## Verification

**Commands:**

- `node scripts/affected-e2e.mjs` (through `npm run test:e2e:affected`) -- expected: nothing to run
- `npx prettier --check AGENTS.md src/lib/invitations.ts tests/e2e/feature-map.mjs` -- expected: clean

**Build-validator result:** PASS. Lint, TypeScript and production build passed. Coverage: 9431 tests passed, lines 98.56%, functions 98.04%, branches 95.07%. The first coverage run had one focus assertion fail in `trip-notes-sortable.test.tsx`; the file passed alone and the full rerun was clean. Affected E2E: skipped, no impacted features. After the comment follow-up the gate passed again with the same numbers; the same focus assertion failed once more before a clean rerun.
