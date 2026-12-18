---
title: "Stored files answer with validators and byte ranges"
type: feature
ticket: "1"
created: "2026-12-17"
status: built
baseline_revision: "1c1a790ce62100829d6398f273bca4319b0b8446"
route: full
route_source: auto
risk: medium
review: thorough
review_source: auto
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
context: ["docs/api-v1.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E1

**Problem:** `GET /api/storage/**` sends no `ETag` and ignores `Range`, so the mobile app cannot verify, revalidate or resume a download. `meta.capabilities` is a free `string[]`.

**Approach:** Add validators, conditional GET and single byte ranges to the storage route, advertise `stored-file-validators`, and make capabilities an enum in types and response schema.

## Boundaries & Constraints

**Always:** Authentication and trip authorization run before any stat, 304, 206 or 416. Status, body and headers of an unconditional, unranged GET stay as today apart from the added `ETag` and `Accept-Ranges`. `Cache-Control` behaviour is unchanged. Files go through the storage adapter.

**Never:** No `offline-structure-writes` (entry 4). No multipart/byteranges, `Last-Modified` or content hashing. No change to stream routes or the proxy.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
| -- | -------- | ------------- | -------------------------- | -------------- |
| E1 | Full read | no conditional headers | 200, all bytes, `ETag`, `Accept-Ranges: bytes` | none |
| E1 | Revalidate | `If-None-Match` matches (list, `W/`, `*`) | 304, `ETag`, no body, file not opened | none |
| E1 | Range | `bytes=a-b`, `a-`, `-n`; end past size is clamped | 206, those bytes, `Content-Range: bytes a-b/size` | none |
| E1 | Unsatisfiable | start ≥ size, `-0`, any range on an empty file | 416 with `Content-Range: bytes */size` | error envelope, code `range_not_satisfiable` |
| E1 | Ignored range | malformed, other unit, several ranges, `a > b` | 200 full file | none |
| E1 | Stale resume | `Range` with `If-Range` not equal to the strong `ETag` | 200 full file | none |
| E1 | Precedence | matching `If-None-Match` plus `Range` | 304 | none |
| E1 | HEAD | HEAD request | same headers, no body, file not opened | none |

</frozen-after-approval>

## Code Map

- `src/app/api/storage/[...path]/route.ts` -- the GET; keep its key parsing, `requireTripRole`, not-found mapping, avatar `Cache-Control`. Check the MIME type before touching the file.
- `src/lib/storage/storage-adapter.ts` -- `StorageAdapter.read(key)`; add `stat` and an optional range.
- `src/lib/storage/local-filesystem-adapter.ts:187` -- `read`; already stats and throws `StorageNotFoundError`.
- `src/lib/api/route.ts:55` -- private `matchesEtag`; move to `src/lib/api/etag.ts` and reuse.
- `src/lib/api/stream-route.ts` -- hands `request` to the handler; unchanged.
- `src/lib/api/errors.ts` -- `errorResponse` builds the envelope; the 416 adds `Content-Range` to it.
- `src/lib/api/contract/meta.ts`, `src/lib/api/response/meta.ts`, `src/data/types.ts:743` -- capability list and types.
- `tests/e2e/feature-map.mjs` -- `STORAGE` (line 65) already maps the route and `src/lib/storage/**`; register `etag.ts` wherever `route.ts` is.
- `src/lib/overview-readers.test.ts:32` -- `fakeStorage` needs `stat` for the type.

## Tasks & Acceptance

**Execution:**

- [x] `src/lib/storage/byte-range.ts` (+ `.test.ts`) -- parse a `Range` header against a size: range, unsatisfiable or ignore -- matrix range rows.
- [x] `src/lib/storage/local-filesystem-adapter.ts`, `storage-adapter.ts` (+ adapter test) -- `stat(key)` returns `{ size, modifiedAt }`; `read(key, { start, end })` with inclusive bounds; `stat` throws `StorageNotFoundError` for missing or outside-root keys.
- [x] `src/lib/api/etag.ts` (+ `.test.ts`), `route.ts` -- move `matchesEtag`; update `tests/e2e/feature-map.mjs`.
- [x] `src/app/api/storage/[...path]/route.test.ts`, then `route.ts` -- every matrix row, plus authorization refused before `stat`.
- [x] `src/data/types.ts`, meta contract and response schema, contract `meta.test.ts`, response `meta.test.ts` (schema rejects an unknown capability), `v1/meta/route.test.ts` -- `ApiCapability` const object + union; `z.enum`; append `stored-file-validators`; regenerate `docs/openapi.json` with `npm run api:openapi`.
- [x] `tests/e2e/features/api-documents-covers.feature`, new `tests/e2e/steps/api-storage.steps.ts`, `api-session.steps.ts` -- upload a PDF, ranged GET, conditional GET; meta list includes the capability.
- [x] `docs/api-v1.md` -- meta example and paragraph, `GET /api/storage/:path` headers/206/304/416, error table row.

**Acceptance Criteria:**

- E1: WHEN an uploaded file is fetched with `Range: bytes=0-3`, the system shall answer 206 with its first four bytes.
- E1: WHEN it is fetched with its `ETag` in `If-None-Match`, the system shall answer 304.
- E1: WHEN `GET /api/v1/meta` is read, the system shall list `stored-file-validators`, and `openapi.json` shall declare capabilities as an enum.

## Implementation Notes

- **Resolved deviation (human accepted 2026-12-17):** `Content-Length` does not reach clients. Next 16.4.6 strips it from route-handler responses (`node_modules/next/dist/server/send-response.js`, `FORBIDDEN_HEADERS`). The handler sets it on 200, 206 and HEAD and the unit tests assert that, but the Full read, Range and HEAD matrix rows are not met for this header in a running server. `docs/api-v1.md` says not to rely on it; `Content-Range` carries the size.
- HEAD ignores `Range` (RFC 9110 defines it for GET only) and answers the full-read headers.
- `etag.ts` is registered in `feature-map.mjs` beside `route.ts` and also with the storage globs, since the storage route imports it.

## Plan Change Log

- 2026-12-17: human accepted that `Content-Length` never reaches clients (Next 16.4.6 strips it from route-handler responses). Removed it from Problem, Always and the Full read and Range matrix rows; clients read the size from `Content-Range`. Frozen block amended on human instruction.

## Review Triage Log

| Finding | Lens | Verdict | Route | Evidence |
| ------- | ---- | ------- | ----- | -------- |
| Handler still sets dead `Content-Length`; unit tests assert it; e2e HEAD check passes when header absent | edge-case, blind, intent-alignment | medium | patch | Plan amended to drop the header; Next strips it, so code, comment and assertions were misleading. Removed from route, unit tests, e2e step. |
| Unsupported-extension 400 now precedes 404 for a missing file | edge-case, intent-alignment | low | rejected | The plan's Code Map says to check MIME before touching the file; keys with unsupported extensions are never stored. |
| stat/read race and double stat | blind, edge-case | low | rejected | Stored files are UUID-named and never rewritten; fix adds adapter API surface. |
| `If-Range` whitespace | edge-case | false | rejected | HTTP parsers trim header values. |
| 304 lacks `Accept-Ranges` | edge-case | false | rejected | RFC 9110 requires only `ETag`/`Cache-Control` and similar on 304. |
| Adapter range bounds unvalidated | edge-case | low | rejected | Only the route calls it, and `parseByteRange` guarantees valid bounds. |
| Directory key stat | edge-case | low | rejected | Pre-existing behavior of `read`; keys are validated names. |
| `matchesEtag` splits on commas | edge-case, blind | low | rejected | Moved unchanged; only affects foreign tags and yields a mismatch. |
| Missing `Cache-Control`/`Vary` on documents | blind | false | rejected | No `Last-Modified`, so no heuristic freshness; auth runs before any 304. |
| Docs "any range on empty file" vs `bytes=5-2` | blind | low | rejected | Malformed range is ignored per matrix row; negligible. |
| Huge-number ranges untested | blind | false | rejected | `Number` overflow clamps to end or yields 416 correctly. |
| ETag weaker than a content hash | blind | false | rejected | Chosen in Design Notes; hashing excluded by Never. |
| HEAD via Next, thin e2e, `api-storage` map entry | blind, intent-alignment | false | rejected | E2E exercises HEAD on the real build; matrix rows covered by unit tests. |
| `openapi.json` absent from diff | blind, intent-alignment | false | rejected | Excluded from the staged diff; regenerated and checked by `openapi.test.ts`. |
| `API_META` literals vs `ApiCapability` | blind | false | rejected | `satisfies ApiMeta` type-checks them. |

## Design Notes

`ETag` is a strong tag from size and modification time, `"<size hex>-<mtime ms hex>"`: stored files are UUID-named and never rewritten, so hashing the content buys nothing. A restore that changes mtimes only costs one re-download. `If-Range` is included because without it a resumed download could splice two versions.

## Verification

**Commands:**

- `npx vitest run src/app/api/storage src/lib/storage src/lib/api src/app/api/v1/meta` -- expected: pass
- `build-validator` (lint, TypeScript, coverage, build, affected E2E) -- expected: pass

**Build-validator result:** Final run after the review patch: lint pass; TypeScript pass; production build pass; coverage pass (10391 tests; lines 98.6%, functions 98.04%, branches 95.08%); affected E2E (full suite) 1540 of 1541 — the one failure, `app-activity` "Recorder persistence failure ... on mobile", timed out opening the New trip dialog, is unrelated to storage, and passed 3/3 re-run alone; logged in `deferred-work.md`. Earlier full run before the patch: 1541 of 1541. Pass marker not recorded.
