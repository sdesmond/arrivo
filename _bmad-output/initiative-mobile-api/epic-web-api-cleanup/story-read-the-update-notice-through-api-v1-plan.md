---
title: "Read the update notice through /api/v1"
type: "refactor"
ticket: "2"
created: "2026-12-07"
status: "built"
baseline_revision: "2306a4d1392cf656c7b780ca3633ac463d22a83b"
route: "oneshot"
route_source: "auto"
risk: "low"
review: "quick"
review_source: "pinned"
lenses_ran: ["quick"]
review_loop_iteration: 0
followup_review_recommended: false
context: ["{project-root}/AGENTS.md", "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** `update-notice.tsx` still reads the legacy `GET /api/admin/update-status`, a client read outside `/api/v1`.

**Approach:** Add `GET /api/v1/admin/update-status` (`getUpdateStatus` in `contract/admin.ts`, route with `{ admin: true }`) returning `{ update: AvailableUpdate | null }`, read it with `api()`, and delete the legacy route. Non-admins get 403 and the notice hides, as does any failed or malformed read; a response arriving after unmount is ignored. No change to `client.ts`.

</intent-contract>

## Implementation Notes

Oneshot: small, mechanical move that follows story 1's pattern.

Story branch: `story/12-2-update-notice-api-v1`. PR base: `feature/api-v1`.

Tests first:

- `src/app/api/v1/admin/update-status/route.test.ts` (new): admin 200 with `no-store`, non-admin 403 without checking for updates, signed out 401, no update answers `{ update: null }`.
- `src/lib/api/contract/admin.test.ts`: method, path, empty strict inputs.
- `src/components/arrivo/update-notice.test.tsx`: v1 GET with web client header, 403 hide path, post-unmount response ignored.
- `src/components/arrivo/sidebar-nav.test.tsx`: new path in the fetch mock.
- E2E `update-notice.feature` scenarios cover the flow unchanged.

Also update `docs/api-v1.md` (Admin section) and the `update-notice` entry in `tests/e2e/feature-map.mjs`.

## Review Triage Log

### 2026-12-07 — Review pass

- verdicts: 1 findings — high 0, medium 0, low 1, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` The after-unmount test passes with or without the `active` guard — React 19 ignores a state update on an unmounted component; removed the guard and the test.

## Verification

**Commands:**

- `npx vitest run src/app/api/v1/admin src/components/arrivo/update-notice src/components/arrivo/sidebar-nav src/lib/api scripts/feature-map` -- expected: pass
- `build-validator` -- expected: lint, TypeScript, coverage, build and affected E2E pass

**Build-validator result:** PASS. Lint pass; TypeScript pass (rerun alone; the concurrent run raced the build on `.next-validate/types`); production build pass; coverage pass (9369 tests; lines 98.57%, functions 98.04%, branches 95.1%); affected E2E pass (1046 scenarios).

## Auto Run Result

**Summary:** The update notice reads the new `GET /api/v1/admin/update-status` through the API client; the legacy `/api/admin/update-status` route is gone. A non-admin gets 403 and sees nothing.

**Files changed:**

- `src/app/api/v1/admin/update-status/route.ts` (+ test): new admin endpoint.
- `src/lib/api/contract/admin.ts` (+ test): `getUpdateStatus`.
- `src/components/arrivo/update-notice.tsx` (+ test), `sidebar-nav.test.tsx`: reads through `api()`.
- `src/app/api/admin/update-status/`: route and test deleted.
- `docs/api-v1.md`, `tests/e2e/feature-map.mjs`: documented and mapped.

**Review:** 1 patch applied (low), 0 deferred, 0 rejected.

**Follow-up review recommended:** false (patched: high 0, medium 0, low 1).

**Residual risks:** the request is no longer aborted on unmount; it ends on the client's 30s timeout.
