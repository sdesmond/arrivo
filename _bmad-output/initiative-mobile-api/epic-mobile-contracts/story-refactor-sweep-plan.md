---
title: "Refactor sweep"
type: "chore"
ticket: "14.13"
created: "2026-12-15"
status: "built"
baseline_revision: "f3036b13526ebe0e9d13ca3aa2a936427eaf733b"
route: "oneshot"
route_source: "auto"
risk: "low"
review: "quick"
review_source: "pinned"
lenses_ran: ["quick"]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** Review findings deferred during epic 14 left stale wording: a JSDoc in `idempotency-retention.ts` sits on the wrong declaration and says packing's template window reads the constant (nothing does); the API contracts ADR says packing's 30-day window is "untouched" while the same page says the sweep covers packing; `docs/api-v1.md` does not say a cross-day event move raises `version`; one `deferred-work.md` entry from story 14.2 (response schemas and the cross-day bump rule) is settled by later stories.

**Approach:** Fix those comments and docs, and mark the settled entry `completed:`. No behavior change.

## Boundaries & Constraints

**Always:** Branch `story/14-13-refactor-sweep` from latest `feature/api-v1`; PR base `feature/api-v1`. Behavior unchanged: the emitted JavaScript is identical.

**Never:** Change runtime code, contracts, schemas, `docs/openapi.json`, or the `expectedVersion` parameters (24 service files; a signature rewrite is not cleanup). Do not touch the client `version: 1` placeholders (they matter only once a web client sends `If-Match`) or the restore-path question (a behavior decision).

</intent-contract>

## Implementation Notes

Also removed two unused-variable lint warnings left by earlier stories (`limited` in `src/lib/api/contract/profile.ts`, an unused `SESSION_COOKIE` import in `src/lib/session-policy.test.ts`); behavior unchanged.

Oneshot: about 15 changed lines across comments, docs and one tracking file; no runtime branch to test first, so no test file changes (docs-only/comment-only exception).

## Plan Change Log

## Review Triage Log

### 2026-12-15 — Review pass

- verdicts: 7 findings — high 0, medium 0, low 1, false 6, maybe-false 0
- findings:
  - `[low]` `[reject]` JSDoc sits on a re-export, not the declaration — the re-export is the name consumers import, and the comment says where the value lives; moving it adds nothing.
  - `[false]` `[reject]` New wording about deletion-record and invitation-intent readers — reviewer confirmed it matches the code.
  - `[false]` `[reject]` Moving the `export` line changes behavior — pure reordering.
  - `[false]` `[reject]` Cross-day move bump unverified — migration trigger excludes only `position`, `version`, `updated_at` from the row diff, so a `day_id` change bumps.
  - `[false]` `[reject]` `completed:` claim about response schemas unverified — `version` appears in the response schemas for every listed resource.
  - `[false]` `[reject]` Validator result pending / no colocated test edit — filled at finalize; comment-only exception in the plan.
  - `[false]` `[reject]` ADR wording — reviewer found it consistent.

## Verification

**Commands:**

- `npm run lint` -- expected: pass
- `npx tsc --noEmit` -- expected: pass
- `npx vitest run src/lib/idempotency-retention.test.ts src/lib/api` -- expected: pass
- `build-validator` -- expected: pass or self-skips on comment-only change

**Build-validator result:** LINT PASS; TSC PASS; BUILD PASS; COVERAGE PASS (10181 tests; lines 98.63%, functions 98.07%, branches 95.09%); E2E PASS (1097 scenarios).

## Auto Run Result

- Summary: fixed stale idempotency retention JSDoc and ADR wording, documented that a cross-day event move changes `version`, closed the settled `deferred-work.md` entry, removed two unused-variable lint warnings.
- Files: `src/lib/idempotency-retention.ts` (JSDoc), `docs/decisions/adr-api-contracts.md`, `docs/api-v1.md`, `_bmad-output/initiative-mobile-api/deferred-work.md`, `src/lib/api/contract/profile.ts` and `src/lib/session-policy.test.ts` (unused code), this plan.
- Review (quick): 7 findings; 0 patched, 0 deferred, 7 rejected with reasons in the triage log.
- Follow-up review recommended: false.
- Not done by design: `expectedVersion` options object (24 files), client `version: 1` placeholders, restore-path version question.
- Residual risk: none known.
