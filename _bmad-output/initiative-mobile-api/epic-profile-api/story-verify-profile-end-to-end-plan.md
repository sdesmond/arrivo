---
title: "Verify profile end to end"
type: "chore"
ticket: "6"
created: "2026-12-02"
status: "built"
baseline_revision: "7faf5f0983e28330615a52aa70c908e5d8ff8747"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: ["{project-root}/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Verify the migrated profile operations together against the production build. Prove persisted UI behavior, API authorization and isolation, avatar limits, encryption, and retirement of legacy action traffic.

## Boundaries & Constraints

Use scenario-owned users and synthetic data in the dedicated E2E environment. Keep account security work in epic 10. Branch is story/9-6-verify-profile-end-to-end and PR base is feature/api-v1.

</frozen-after-approval>

## Code Map

- `tests/e2e/steps/profile.steps.ts` already drives profile fields, avatar, loyalty, wishlist and companions. Reuse these steps and response waits. Use Playwright request events to check methods and paths and identify Next.js action POSTs by the Next-Action header.
- `tests/e2e/steps/api-profile.steps.ts` already reads /me with scenario-owned users and an anonymous API client. Reuse scenario-fixture and API support. Use the isolated policyApp fixture and signed-in enrollment-required pattern from `tests/e2e/steps/mfa-policy.steps.ts`.
- `src/lib/services/profile-avatar.ts` validates then limits avatar uploads. `src/lib/services/profile.ts` and `src/lib/services/companions.ts` encrypt passport and known traveler numbers. Read raw DB values via the scenario fixture's E2E connection and compare them against supported encryption format and decrypted round trips.

## Tasks & Acceptance

- [x] Extend `tests/e2e/features/profile.feature` and `tests/e2e/steps/profile.steps.ts` with one combined scenario. Save profile fields, upload photo, add loyalty and wishlist entries, and add and edit a companion. Reload and assert each value, then remove the avatar and entries and reload again. Arm request tracking before changes. Require the expected v1 verb and path for each operation and reject profile page POSTs carrying Next-Action during the migrated gestures. Wait for the successful mutation responses before reloading.
- [x] Extend `tests/e2e/features/api-profile.feature` and `tests/e2e/steps/api-profile.steps.ts` with the API cases below. Give rate-limit and upload cases separate users. Use valid small image fixtures for quota checks and assert the prior avatar stays current after rejection. Re-read foreign rows after denied mutations to verify values and ownership.
- [x] Extend the api-profile entry in `tests/e2e/feature-map.mjs` to cover the added list routes and services and the API step file. Run its existing contract test.
- [x] Mutation-check every new absence assertion with a controlled change to test observations or local fixture state. Run each affected assertion and confirm it fails at the intended check. For legacy traffic, feed a synthetic matching profile action request through the registered matcher. Restore test inputs and record the failure and clean pass per assertion in the invariant table.

- Given a signed-in user, when the combined browser flow completes and reloads, then saved values and subsequent removals persist and request evidence covers all migrated operations.
- Given anonymous and enrollment-required sessions, when the profile API is called, then it returns 401 unauthenticated or 403 mfa_enrollment_required respectively.
- Given another user's loyalty, wishlist and companion IDs, when deletion is requested, then it returns 204 and preserves the owned rows. A foreign companion PATCH returns 404 and preserves its fields.
- Given oversized and unsupported avatar uploads, when submitted, then each returns 413 payload_too_large or 422 validation_failed, respectively, and preserves the current avatar. Given the avatar quota is exhausted, when another valid image is submitted, then it returns 429 with Retry-After and preserves the last successful avatar.
- Given synthetic user and companion travel document numbers saved through the API, when reading the database and /me, then stored values are ciphertext and the owner receives the original values.

## Implementation Notes

- The combined browser scenario tracks same-origin requests from its first edit through the final reload. Each gesture awaits its v1 response. The recorded client-generated collection IDs must match the later item paths.
- Profile API scenarios each sign in as their own user. Required enrollment uses the isolated policy app. Foreign-row snapshots are re-read by ID after the denied requests so both row values and ownership are compared.

## Plan Change Log

- Follow-up test layering pass. Removed the standalone invalid-avatar and avatar-quota Playwright scenarios. The avatar route tests cover 413, 422, 429 and Retry-After. The avatar service tests exercise actual validation and quota enforcement and assert rejected requests cannot write storage, begin a database transaction, or remove the prior photo. The combined Playwright scenario still verifies real upload and removal. The original scenario and mutation results below document the baseline before this follow-up.

## Review Triage Log

| Lens and finding | Verdict and disposition | Evidence |
| --- | --- | --- |
| Blind, observer ignores other same-origin endpoints | False, rejected | The retirement invariant concerns migrated profile action POSTs. The observer detects those on the current route and verifies the ordered v1 calls. |
| Blind, idempotency headers | Low, rejected | This story checks route migration and persistence. Existing route tests cover keyed requests and the profile API feature exercises keyed replay. |
| Blind, stale Account avatar | Medium, patched | Existing initials assertion runs after reload and caught a retained Account photo. |
| Blind, combined foreign snapshots | Medium, patched | Check the companion immediately after PATCH and recheck all rows after DELETE. |
| Blind, same-URL avatar overwrite | Medium, patched | Compare the served WebP bytes after all three upload rejections. |
| Blind, companion document edit encryption | Low, rejected | Existing companion service coverage exercises document-field editing. The production scenario verifies representative user and companion writes. |
| Edge, same-URL avatar overwrite | Medium, patched | Byte comparison caught each injected change. |
| Edge, malformed collection body diagnostics | Low, rejected | The test fails on malformed input and the production client always sends JSON for these POSTs. |
| Edge, stale Account avatar | Medium, patched | Reload now verifies the Account fallback and sidebar. |
| Verification, collection API mapping can regress | Medium, patched | Contract covers each actual route and the profile API step file. |
| Verification, profile step changes miss profile feature | Medium, patched | The UI step file now selects the profile feature and has a contract assertion. |
| Intent, representative coverage versus each save variant | Low, rejected | One combined scenario covers all eight migrated action equivalents and both avatar operations. Standalone tests cover username and preferences. |

## Verification

- Run `npx vitest run scripts/feature-map.test.mjs`, then run profile and api-profile through the production E2E runner using `npm run test:e2e:affected`. Confirm selection includes both feature tags. Record the exact scenario for each invariant in a table here with baseline result and mutation evidence where applicable.
- Run build-validator after targeted checks pass.

The feature-map contract passed 22 tests. The production affected run selected `@feat:api-profile`, `@feat:app-activity`, `@feat:mfa`, and `@feat:profile` and passed all 86 tests.

All 16 injected regressions failed at their intended assertions. The other 23 tests selected by the mutation run passed. The four modified test inputs were restored byte-for-byte afterward.

After review, the expanded feature-map contract passed all 25 tests. The four updated E2E scenarios and authentication setup passed against the production build. All five additional mutants failed at the intended assertions, and the source inputs were restored.

| Scenario | Invariant | Clean baseline | Mutation evidence |
| --- | --- | --- | --- |
| Migrated profile changes persist exclusively through v1 | Saved name, photo, document fields, loyalty number, wishlist destination and companion age survive reload. The ordered v1 request paths include the exact created item IDs. | Pass | — |
| Migrated profile changes persist exclusively through v1 | No profile server-action POSTs occur. | Pass | A synthetic `POST /profile` with a `Next-Action` header entered the registered matcher. The legacy-traffic assertion received one request instead of an empty list. |
| Migrated profile changes persist exclusively through v1 | Removed avatar stays absent after reload. | Pass | An injected sidebar image caused the expected count of zero to receive one. |
| Migrated profile changes persist exclusively through v1 | The Account panel shows the initials state after avatar removal and reload. | Pass | An injected image in the Account avatar caused the expected count of zero to receive one. |
| Migrated profile changes persist exclusively through v1 | Removed loyalty number stays absent after reload. | Pass | The injected loyalty text caused the expected count of zero to receive one. |
| Migrated profile changes persist exclusively through v1 | Removed wishlist destination stays absent after reload. | Pass | The injected destination text caused the expected count of zero to receive one. |
| Migrated profile changes persist exclusively through v1 | Removed companion stays absent after reload. | Pass | The injected companion text was visible, failing the visibility assertion. |
| GET /me without a session is unauthenticated | Anonymous response is `401 unauthenticated`. | Pass | — |
| GET /me requires MFA enrollment for a signed-in session | Enrollment-required response is `403 mfa_enrollment_required`. | Pass | — |
| Foreign collection mutations leave owned rows intact | Foreign loyalty DELETE returns 204 and leaves the row and owner intact. | Pass | An absent loyalty row in the re-read failed snapshot equality. |
| Foreign collection mutations leave owned rows intact | Foreign wishlist DELETE returns 204 and leaves the row and owner intact. | Pass | An absent wishlist row in the re-read failed snapshot equality. |
| Foreign collection mutations leave owned rows intact | Foreign companion DELETE returns 204 and leaves the row and owner intact. | Pass | An absent companion row in the re-read failed snapshot equality. |
| Foreign collection mutations leave owned rows intact | Foreign companion PATCH returns 404 and leaves its fields intact. | Pass | Changed companion name and age in the re-read failed snapshot equality. |
| Foreign collection mutations leave owned rows intact | The foreign companion is unchanged immediately after PATCH, before any DELETE. | Pass | A changed age in the immediate re-read failed snapshot equality. |
| Invalid avatar uploads preserve the current photo | An oversized avatar returns `413 payload_too_large` and retains the last successful image. | Pass | A replacement URL in the post-rejection profile observation failed the current-avatar assertion. |
| Invalid avatar uploads preserve the current photo | An unsupported avatar returns `422 validation_failed` and retains the last successful image. | Pass | A replacement URL in the post-rejection profile observation failed the current-avatar assertion. |
| Avatar quota rejection preserves the last successful photo | The valid upload over quota returns `429 rate_limited` with positive `Retry-After` and retains the previous image. | Pass | A replacement URL in the post-rejection profile observation failed the current-avatar assertion. |
| Invalid avatar uploads preserve the current photo | The original URL serves the original avatar bytes after both 413 and 422. | Pass | The unchanged URL served an observation with one extra byte in each mutation. Both byte comparisons failed. |
| Avatar quota rejection preserves the last successful photo | The original URL serves the original avatar bytes after 429. | Pass | The unchanged URL served an observation with one extra byte. The byte comparison failed. |
| Profile and companion travel documents round trip through encrypted storage | The user's passport number is ciphertext and decrypts to the original. | Pass | A plaintext passport value in the row observation failed the user passport ciphertext assertion. |
| Profile and companion travel documents round trip through encrypted storage | The user's known traveler number is ciphertext and decrypts to the original. | Pass | A plaintext known traveler value in the row observation failed the user known traveler ciphertext assertion. |
| Profile and companion travel documents round trip through encrypted storage | The companion's passport number is ciphertext and decrypts to the original. | Pass | A plaintext passport value in the row observation failed the companion passport ciphertext assertion. |
| Profile and companion travel documents round trip through encrypted storage | The companion's known traveler number is ciphertext and decrypts to the original. | Pass | A plaintext known traveler value in the row observation failed the companion known traveler ciphertext assertion. |
| Profile and companion travel documents round trip through encrypted storage | The owner receives the original four numbers from `GET /me`. | Pass | — |

**Build-validator result:** PASS for lint, TypeScript, production build, coverage, and affected E2E. Coverage passed 8,957 tests with 98.47% lines, 97.98% functions, and 94.84% branches. Affected Playwright passed all 86 scenarios.

**Test layering follow-up build-validator result:** PASS for lint, TypeScript, production build, coverage, and all 9 affected API profile Playwright tests. The 39 targeted avatar tests passed. Coverage passed all 8,957 tests on retry with 98.47% lines, 97.98% functions, and 94.84% branches. The first coverage run failed an unchanged setup-link dialog assertion.
