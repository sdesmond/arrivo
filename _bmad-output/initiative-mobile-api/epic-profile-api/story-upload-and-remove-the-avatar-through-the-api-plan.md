---
title: "Upload and remove the avatar through the API"
type: "feature"
ticket: "2"
created: "2026-12-01"
status: "built"
baseline_revision: "849352106389fe10e8b996d4baf244a7e8084d9f"
route: "full"
route_source: "auto"
risk: "high"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context:
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
  - "{project-root}/docs/api-v1.md"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Avatar upload and removal run as `uploadAvatar`/`removeAvatar` server actions, so mobile cannot change a profile photo and the web bypasses `/api/v1`. Invalid uploads surface as plain `Error`, which would become 500 over HTTP.

**Approach:** Move both into `src/lib/services/profile-avatar.ts` behind `PUT` and `DELETE /api/v1/me/avatar`, switch `identity-section` to `api()`, and delete `avatar-actions.ts`.

## Boundaries & Constraints

**Always:** Branch `story/9-2-upload-and-remove-the-avatar-through-the-api` from latest `feature/api-v1`; PR base `feature/api-v1`. Tests first. PUT is multipart (`MAX_AVATAR_UPLOAD_BYTES`), returns 200 `{image}`; DELETE returns 200 `{image:null}`. No Idempotency-Key on either. `assertValidAvatarUpload` throws `UploadInvalidError`/`UploadTooLargeError` like `assertValidCoverUpload`. Rate limit `avatarUpload` via `assertWithinRateLimit` (429), checked after validation, before decode. Keep `processAvatarImage`, row lock in `swapImage`; discard the new file when the DB write fails; queue the old file with `queueFileDeletions` inside `swapImage`'s transaction, then `removeQueuedFiles` after commit. Update `docs/api-v1.md` (avatar sections, `avatarUpload` rate-limit row, multipart Content-Type row) in the same change. Register the new route/service in `feature-map.mjs` under profile features.

**Never:** Touch profile field PATCH, loyalty, wishlist, companion, password code. Register `api/v1/me/**`. Call the storage adapter's `del` bare for the old file. Use `fs` or blob imports directly.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Upload | PUT valid jpeg/png/webp | 200 `{image}`; 256x256 WebP stored; old file queued for deletion | — |
| Remove | DELETE with avatar set | 200 `{image:null}`; old file queued | — |
| Oversize | File > MAX_AVATAR_UPLOAD_BYTES | 413 | `payload_too_large` |
| Wrong type | gif or text | 422, `fields.file` | `validation_failed` |
| Format mismatch | Bytes do not match declared type, or undecodable | 422, nothing stored | `validation_failed` |
| Missing file / extra field | No `file` part | 422 | `validation_failed` |
| Rate limit | 11th upload in a minute | 429 + Retry-After | `rate_limited` |
| Unauthenticated | No session | 401 | `unauthenticated` |
| DB write fails | Swap throws | New stored file discarded; error surfaces | 500, no orphan |
| Idempotency-Key sent | Header present | 400 | existing apiRoute rule |

</frozen-after-approval>

## Code Map

- `src/app/(app)/profile/avatar-actions.ts` (+ `.test.ts`) -- source logic: `uploadAvatar`, `removeAvatar`, local `swapImage` (row lock), `deleteStoredFile`; delete after move. Importers: `identity-section.tsx:14`, mocks in `identity-section.test.tsx:11,45`, `account-section.test.tsx:19`.
- `src/lib/upload-policy.ts` L188 `assertValidAvatarUpload` (plain Error today), L198 `assertValidCoverUpload` (exemplar), `assertUploadContentMatchesType` (magic bytes); `AVATAR_UPLOAD_REJECTED_MESSAGE` used by client. Update `upload-policy.test.ts`.
- `src/lib/avatar-image.ts` L21 `processAvatarImage`, `AvatarImageError` -- map to `UploadInvalidError`.
- `src/lib/file-cleanup.ts` `queueFileDeletions(tx, urls)`, `removeQueuedFiles`, `discardStoredFile`.
- `src/lib/services/covers.ts` ~L105-150, `contract/covers.ts`, `app/api/v1/trips/[tripId]/cover/image/route.ts` + `route.test.ts` -- exemplar for multipart contract/service/route/test.
- `src/lib/api/errors.ts` L33-39 -- Upload*Error and RateLimitError mapping, already present.
- `src/lib/rate-limit.ts` L22 `RATE_LIMITS.avatarUpload`, L85 `assertWithinRateLimit`.
- `src/lib/api/contract/profile.ts`, `src/app/api/v1/me/route.ts` -- extend contract; new `src/app/api/v1/me/avatar/route.ts`.
- `src/lib/api/client.ts` `api()` multipart via `file`; `use-api-mutation.ts`; exemplar `components/arrivo/cover-image-picker-upload.tsx`.
- `src/app/(app)/profile/identity-section.tsx` L~88-137 photo handlers; add `router.refresh()` for the sidebar avatar (old action used `revalidatePath("/", "layout")`; keep revalidate in service).
- `tests/e2e/steps/profile.steps.ts` L~533, 546 -- swap to `waitForApiResponse(page,{method:"PUT"|"DELETE",path:"/api/v1/me/avatar"})`; import it if missing.
- `tests/e2e/feature-map.mjs` L909 `api-profile`, L928 `profile`, plus entries at L236-243, L340-343 listing profile service/contract -- add new route, service.
- `docs/api-v1.md` L16 Content-Type row, L67-75 rate-limit table, after `### PATCH /api/v1/me` (L260); `api-reference.test.ts` needs `### METHOD path` and `Idempotency-Key** no`.

## Tasks & Acceptance

**Execution:**

- [ ] `src/lib/upload-policy.test.ts`, `src/lib/services/profile-avatar.test.ts`, `src/app/api/v1/me/avatar/route.test.ts` -- write first: every matrix row, failed write discards file, old file queued in the same transaction -- tests-first
- [ ] `src/lib/upload-policy.ts` -- `assertValidAvatarUpload` throws Upload*Error; `identity-section.tsx` also calls it client-side, so keep its rejection toast (`AVATAR_UPLOAD_REJECTED_MESSAGE`) working with the new error types
- [ ] `src/lib/services/profile-avatar.ts` -- `uploadAvatar`, `removeAvatar`, `swapImage` queueing old file; magic-byte check, rate limit, revalidate
- [ ] `src/lib/api/contract/profile.ts`, `src/app/api/v1/me/avatar/route.ts` -- PUT multipart 200, DELETE 200
- [ ] `identity-section.tsx` + `identity-section.test.tsx`, `account-section.test.tsx` -- `useApiMutation`, refresh, same toasts and focus behavior
- [ ] `avatar-actions.ts`, `avatar-actions.test.ts` -- delete
- [ ] `tests/e2e/steps/profile.steps.ts`, `tests/e2e/feature-map.mjs` -- per Code Map; add API-level avatar scenarios to `api-profile` feature if cheap
- [ ] `docs/api-v1.md` -- avatar sections, rate-limit row, Content-Type row

**Acceptance Criteria:**

- Given the production build, when a user uploads then removes a photo, then PUT/DELETE hit `/api/v1/me/avatar` and the state persists after reload.
- Given `api-reference.test.ts` and `feature-map.test.mjs`, when they run, then both pass.
- Given an invalid or oversized upload, when sent, then the response is 422/413, never 500.

## Implementation Notes

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| Photo-specific failure toasts replaced by hook's generic "Could not save changes" (blind, edge, intent) | low | reject | Hook shows the toast itself (`use-api-mutation.ts:169`); restoring would double-toast. Project-wide convention; copy only. |
| Sidebar avatar may stay stale; no refresh test (blind, edge, intent) | false | reject | Hook calls `router.refresh()` on success (`use-api-mutation.ts:132`), tested in `use-api-mutation.test.tsx`. |
| Unmount mid-request skips refresh (edge) | low | reject | Hook's deliberate unmount contract; service `revalidatePath` covers next navigation. |
| Post-commit `removeQueuedFiles` throw gives 500 (edge, blind) | false | reject | `removeQueuedFiles` catches and logs every delete/clear failure (`file-cleanup.ts:35-47`); `revalidatePath` does not throw in practice. |
| Non-storage previous URL queued forever (edge) | maybe-false | reject | Would be low; old action also deleted the previous URL; fix adds a branch. |
| Overlapping-upload test dropped (edge) | low | reject | `selectForUpdate` assertion pins the lock that provides the guarantee. |
| `file!` in route (edge, blind) | false | reject | Contract multipart requires `file`; route test covers missing file 422. |
| Upload with no user row leaves orphan file (blind) | low | reject | Session user always has a row; fix adds a guard branch. |
| `previousUrl === nextUrl` untested (blind, verification-gap) | false | reject | Unreachable: each upload gets a fresh storage name. |
| No API-level E2E scenarios (edge, blind, intent) | low | reject | Plan said "if cheap"; route and service tests cover every matrix row; UI E2E runs the real routes. |
| Rate-limit copy changed; per-user/DELETE-not-limited tests (edge, blind) | low | reject | Shared `RateLimitError` text is the API convention; per-user budgeting is covered by `rate-limit.test.ts`. |
| Docs gaps (blind) | low | reject | Docs match the covered behavior; extra prose is cosmetic. |
| Plan file status/Pending field (blind) | false | reject | Fix would edit this build's plan; status is updated by the workflow. |

## Design Notes

PUT 200 (not 204) because `identity-section` needs the new URL. `queueFileDeletions` inside the swap transaction makes the old file's deletion survive a crash; `removeQueuedFiles` runs after commit.

## Verification

**Commands:**

- `npx vitest run src/lib/upload-policy.test.ts src/lib/services/profile-avatar.test.ts src/app/api/v1/me "src/app/(app)/profile"` -- expected: pass
- `npm run test:e2e:affected` -- expected: profile features pass

**Build-validator result:** PASS (per implementer run, tree unchanged since): lint PASS, TypeScript PASS, production build PASS, coverage PASS (lines 98.44%, branches 94.79%, functions 97.88%), affected E2E PASS (958 scenarios). Branch `story/9-2-upload-and-remove-the-avatar-through-the-api`, PR base `feature/api-v1`.
