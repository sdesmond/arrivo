---
title: "Profile API guard parity"
type: "bugfix"
ticket: ""
created: "2026-12-02"
status: "built"
baseline_revision: "feb412b6e9d56866a15bbe47fb8dba0b28b819fa"
route: "oneshot"
route_source: "auto"
risk: "medium"
review: 'quick'
review_source: 'auto'
lenses_ran: ["quick"]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The epic 9 retrospective found three defects. (1) A NUL character in the profile name, nationality, loyalty or wishlist text reaches Postgres and returns 500 instead of 422; the guard covers companion fields only. (2) `PATCH /api/v1/me` checks for the encryption key before the replay lookup, so a keyed retry after the key is removed gets 422 instead of its stored response, and when both document numbers are sent it flags only the passport field. (3) A whitespace-only display name crashes the Profile page in `getInitials`.

**Approach:** Apply the existing NUL refine to every free-text profile, loyalty and wishlist field, giving 422 with `fields.<name>`. Share one travel-document key check between `profile.ts` and `companions.ts` that reports every offending field, and call it inside `mutate` after the replay lookup, encrypting there too. Fall back to the username initial when the trimmed name is empty. Work on branch `fix/profile-api-guard-parity` with PR base `feature/api-v1`. Tests come first. Leave the other deferred items alone (UI save races, API limits).

</frozen-after-approval>

## Implementation Notes

Oneshot: about 80 lines across the contract, two services, one component, their tests and one docs line. The fixes mirror patterns 9.4 already shipped for companions.

- The NUL refine now lives in the shared builders (`limited`, `required`, `limitedCompanionText`) plus profile `name`, so it also covers companion passport and known traveler numbers, which the docs line names.
- `assertTravelDocumentsKey` in `services/profile.ts` replaces both the inline check and `checkDocumentKey` in `companions.ts`. Building the encrypted patch (`toDbPatch`) moved into `mutate` with it, since `encryptOptionalField` needs the key.
- `POST /api/v1/me/companions` replay still checks the key: `matchesExisting` decrypts the stored numbers to compare them (9.4 design). The docs say so.

## Review Triage Log

- low / patch — the docs replay sentence covered all profile endpoints, but add-companion replay needs the key to compare stored numbers (`companions.ts:68`). Scoped the sentence to the two PATCH endpoints and named the POST exception.
- medium / patch — the replay test skipped `authorize`, so moving the check into `authorize` (before the replay lookup in `withIdempotency`) would still pass. The mock now runs `authorize` and then returns the stored result.

## Verification

**Commands:**

- `npx vitest run src/lib/api/contract/profile.test.ts src/lib/services/profile.test.ts src/lib/services/companions.test.ts "src/app/(app)/profile/identity-section.test.tsx"` -- expected: pass

**Build-validator result:** PASS 2026-12-02. Lint PASS, TypeScript PASS, production build PASS, coverage PASS (8,969 tests; lines 98.47%, functions 97.92%, branches 94.82%), affected E2E PASS (948 scenarios across 15 features). Branch `fix/profile-api-guard-parity`, PR base `feature/api-v1`.
