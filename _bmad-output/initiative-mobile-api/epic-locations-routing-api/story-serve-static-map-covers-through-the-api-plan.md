---
title: "Serve static map covers through the API"
type: "refactor"
ticket: "6"
created: "2026-11-29"
status: "built"
baseline_revision: "df9549bb83ca5f4ef6f378045953f70af329be51"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: ["{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The static map cover proxy still lives at `/api/mapbox/static`, outside the versioned API, and stored `trips.coverImageUrl` values carry that path.

**Approach:** Move the proxy to `GET /api/v1/maps/static` as a recorded `apiRoute` exemption (the wrapper cannot return a non-JSON body, and `<img>` cannot send `X-Arrivo-Client`). Rewrite stored old-prefix values on read, switch every producer and validator to the new prefix, and delete the old route.

## Boundaries & Constraints

**Always:** Keep cookie-session auth, the `mapboxStatic` per-user limit (applied before coordinate validation), today's coordinate rules (extra params ignored, first repeat wins), upstream style/zoom/size and `Cache-Control: private, max-age=3600` on success. Follow v1 conventions for the rest: `requireApiUser`, the `api` bucket, JSON error envelope with `no-store`. Branch `story/8-6-static-map-covers`, PR base `feature/api-v1`.

**Never:** No DB migration, alias route, new env var or proxy config. Do not extend `apiRoute`. Do not change picker layout, cover save behavior, `trip-cover-generation.ts`, or the `mapboxStatic` bucket name.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Tile | Signed in, valid `lat`/`lng` | 200 streamed image, upstream content type (else `image/jpeg`), private one-hour cache | None |
| Session | None, or MFA enrollment pending | No upstream call | 401 `unauthenticated` / 403 `mfa_enrollment_required` |
| Limit | Either bucket exhausted | No upstream call | 429 `rate_limited` with `Retry-After` |
| Coordinates | Missing, blank, non-finite or out of range | No upstream call | 422 `validation_failed` with the field |
| No token | `MAPBOX_ACCESS_TOKEN` unset | No upstream call | 500 `server_error` |
| Provider | Non-OK, empty body, or fetch rejects | Token never appears in response or logs | 502 `upstream_error`, "Could not load map tile." |
| Stored legacy | Row holds `/api/mapbox/static?lat=1&lng=2` | Trip reads `/api/v1/maps/static?lat=1&lng=2`; other values unchanged | None |
| Legacy write | Cover PUT sends the old prefix | Refused | 422 `validation_failed` |

</frozen-after-approval>

## Code Map

- `src/app/api/mapbox/static/route.ts` (+ `route.test.ts`) -- source of `parseCoordinate`, upstream URL and success headers; move, then delete.
- `src/lib/api/auth.ts` `requireApiUser`, `src/lib/api/errors.ts` `ApiError`/`errorResponse`, `src/lib/rate-limit.ts` `assertWithinRateLimit` -- reuse. Do not use `requireUser`/`rateLimitedResponse`: `/api/v1` is public in `src/proxy.ts` and errors must be envelopes.
- `src/lib/api/endpoint.ts` `defineEndpoint` -- contract shape; `src/lib/api/contract/covers.ts` is the pattern.
- `src/lib/api/handler-coverage.test.ts:58-69` -- `EXEMPT` list and comment; `src/app/api/v1/meta/route.ts:3-4` claims to be the only exemption.
- `src/lib/api/api-reference.test.ts` -- needs a contract and a docs section for every route, exempt or not.
- `src/lib/api/idempotency-expiry-cap.test.ts:29-31` -- imports every v1 route; a real `@/lib/api/auth` import would build the Drizzle adapter on `{}`.
- `src/lib/url-policy.ts:46-64` `MAP_TILE_COVER_PATH`/`isMapTileCover`; `contract/covers.ts` and `services/covers.ts` inherit it and hold no literal.
- `src/lib/db-mappers.ts:72` `dbTripToType` -- every user-visible read passes here. Raw reads in services are compare/delete only; leave them.
- `src/components/arrivo/cover-image-picker-search-tab.tsx:28` `buildMapTileUrl`; `trip-cover-controls.tsx:25` `getCoverType`.
- `src/lib/services/locations.ts:56` -- `E2E_MAPBOX_STUB` precedent.
- `tests/e2e/steps/trip-cover-overflow.steps.ts:103-140` -- intercepts the old path and never checks the image rendered; `naturalWidth` poll at `:183-191`.
- `tests/e2e/feature-map.mjs:1053`; `docs/api-v1.md` (conventions `:11-74`, cover section near `:737-820`).

## Tasks & Acceptance

**Execution (tests first):**

- [x] `src/lib/db-mappers.test.ts`, `src/lib/url-policy.test.ts` -- legacy rewrite (query kept; other values untouched); new prefix accepted, old refused.
- [x] `src/app/api/v1/maps/static/route.test.ts`, `src/lib/api/contract/maps.test.ts` -- new; cover every matrix row for the route, order of limit before validation, and the E2E stub.
- [x] `tests/e2e/features/trip-cover-overflow.feature` + steps -- in the Paris map scenario remove the intercept, assert the new prefix and a rendered image after reload.
- [x] `src/lib/api/contract/covers.test.ts`, `src/lib/services/covers.test.ts`, and `src/components/arrivo/` `cover-image-grid`, `cover-image-picker`, `cover-image-picker-search-tab`, `trip-cover-controls`, `trip-cover` tests -- new prefix; add old-prefix refusal in the contract test.
- [x] `src/lib/url-policy.ts` -- export the new prefix constant; use it in the two components and as the contract `path`.
- [x] `src/lib/api/contract/maps.ts` -- `getStaticMap` (GET, `lat`/`lng` schema) used by the route.
- [x] `src/app/api/v1/maps/static/route.ts` -- unwrapped `GET`; after coordinate validation and before the token check, return a small PNG when `E2E_MAPBOX_STUB === "true"`.
- [x] `src/app/api/mapbox/static/` -- delete route and test.
- [x] `src/lib/api/handler-coverage.test.ts`, `meta/route.ts` comment, `idempotency-expiry-cap.test.ts` -- record the exemption; mock `@/lib/api/auth`.
- [x] `src/lib/db-mappers.ts` -- rewrite the exact `/api/mapbox/static?` prefix in `dbTripToType`.
- [x] `tests/e2e/feature-map.mjs` -- replace the old glob with `src/app/api/v1/maps/**`.
- [x] `docs/api-v1.md` -- add `### GET /api/v1/maps/static` with its `Idempotency-Key` no line; note its CSRF/origin and cache exceptions, ignored extra params, `mapboxStatic` bucket, `upstream_error`, and the new map-cover path under cover PUT.

**Acceptance Criteria:**

- Given a trip without a cover, when a user picks the Paris map and reloads, then the image from `/api/v1/maps/static` renders.
- Given the finished change, when `src` is searched for `/api/mapbox/static`, then only the mapper rewrite and tests proving rewrite or refusal contain it.

## Implementation Notes

- Branch `story/8-6-static-map-covers`, PR base `feature/api-v1`.
- PR description: the map cover proxy moved to `/api/v1/maps/static`; stored covers need no update action.
- The route refuses `Idempotency-Key` with 400, following the v1 convention for endpoints without replay (the old route ignored it).
- `trip-cover-overflow.feature` is unchanged: its Paris map steps already read correctly; only the step definitions changed.
- A stale `.next-validate/types/validator.ts` referencing the deleted route failed the first E2E build's type check; the generated directory was removed. Other checkouts with old build output can hit the same.
- Review patches: provider failures log only the upstream status; the unused `rateLimitedResponse` helper was deleted.

## Plan Change Log

## Review Triage Log

| Finding (lens) | Verdict | Evidence | Route |
| --- | --- | --- | --- |
| Upstream tile fetch has no timeout or abort (edge, gap, blind, intent) | medium | `fetchTile` passes no signal; the deleted route passed none either. | defer |
| Non-OK upstream body never cancelled (edge) | low | Real, carried from the old route; unlikely to be met, fix adds a branch. | reject |
| Non-OK upstream body never cancelled (blind) | low | Same code and claim as above. | reject |
| 200 with zero-length body served and cached (edge) | low | `!upstream.body` misses an empty stream, as before; no sign Mapbox sends one, fix adds a guard. | reject |
| Provider failures leave no log (edge) | low | `errorResponse` logs nothing for `ApiError`; a revoked token is silent. | patch |
| Provider failures silent, 429/404 collapse to 502 (blind) | low | Silence is real; the collapse to 502 is what the matrix requires. | patch (log only) |
| Any upstream content type passed through (blind) | low | Matrix requires the upstream type; old behavior; a proxy HTML page is unlikely. | reject |
| Cover PUT accepts a blank coordinate the route refuses (edge) | low | `isMapTileCover` accepts `lat=%20`; the old route also refused it. | defer |
| Same blank coordinate mismatch (blind) | low | Same claim; predates this change. | defer |
| Same blank coordinate mismatch (intent) | low | Same claim. | defer |
| Re-saving a legacy row's cover counts as a change (edge) | low | `writeCover` compares raw values; one extra write that migrates the row; cover save behavior is frozen. | reject |
| Same legacy compare (blind) | low | Same claim. | reject |
| Same legacy compare (intent) | low | Same claim. | reject |
| Map classification not pinned by its test (gap) | medium | Fixture has no photographer, so a `photo` classification also passes. | patch |
| `rateLimitedResponse` has no production caller (gap) | low | Only its definition and its own test remain in `src`. | patch (delete) |
| E2E stub PNG is corrupt (blind) | low | IDAT CRC stored `eed9d10d`, computed `efa2a75b`. | patch |
| Docs deadline claim untrue for the tile (blind) | low | Section lists exceptions but not the missing request deadline. | patch |
| Deadline not replicated or noted (intent) | low | Same claim. | patch |
| Tile loads spend the shared `api` bucket (blind) | low | Frozen intent requires it; 600/min with hour-long caching is unlikely to be hit. | reject |
| No `Sec-Fetch-Site` check (blind) | low | Old route had none; plan records the exception; a guard adds a branch for an unlikely same-site abuse. | reject |
| Origin exception absent from the recorded reason; test name hides cross-site (intent) | low | `EXEMPT` reason names only the header; the test sends `cross-site`. | patch |
| Docs "each request spends both buckets" overstated (blind) | low | An `Idempotency-Key` or `api` refusal never reaches `mapboxStatic`. | patch |
| Docs intro still says all calls pass the origin check (blind) | low | Line 5 not updated. | patch |
| `mobile-api.md` exemption list stale (blind) | low | It names only `meta` and the token endpoints. | patch |
| `contract/maps.ts` unmapped to the cover feature (blind) | low | A contract-only edit would skip the one scenario loading a tile. | patch |
| Same feature-map gap (intent) | low | Same claim. | patch |
| No HTTP-level 401/422 or legacy-row E2E (blind) | low | Route and mapper unit tests cover the behavior; scenarios add more than a correction. | reject |
| Legacy rewrite tested at mapper only (intent) | low | Every user-visible read passes through the mapper. | reject |
| No HTTP-level unauthenticated test (intent) | low | Route test proves the auth call gates the fetch. | reject |
| Empty-string cover now maps to `undefined` (blind) | false | No consumer distinguishes them and v1 omits empty optionals. | reject |
| Old path holders break; keyed retry gets 422 (blind) | low | Accepted by the frozen legacy-write row and Design Notes; fix needs an alias. | reject |
| Idempotency replay returns the old path (intent) | low | Transient, at most 24 h; remapping replays adds complexity. | reject |
| Stale tab fails to load or save (intent) | low | Same accepted deploy window. | reject |
| `defineEndpoint<Blob>` usable with the JSON client (blind) | low | No caller; misuse would fail loudly. | reject |
| Behavior changed beyond a move (intent) | false | Each change is a matrix row or a frozen v1 convention. | reject |
| E2E stub branch not in intent (intent) | false | Env-gated like the other Mapbox stubs; no bad outcome. | reject |
| Bare old path left unrewritten (intent) | false | The validator always required `?`, so no such row is a map cover. | reject |

## Design Notes

A pre-deploy tab or a replayed idempotent trip response may still hold the old path for up to 24 h; its image falls back to stripes and a save returns 422. Accepted: no alias route is an epic decision. The PR description must note that stored covers need no update action.

## Verification

**Commands:**

- `npx vitest run` on the test files above plus `src/lib/api` and `scripts/feature-map.test.mjs` -- expected: pass.
- `npm run test:e2e:affected` scoped first to `@feat:trip-cover-overflow` -- expected: pass.
- **Build-validator result:** run on 2026-11-29 after the review patches, uncommitted changes on `df9549bb`. E2E had one non-reproducing failure, so no pass marker was recorded.
  - Lint: PASS (0 errors, 7 warnings)
  - TypeScript: PASS
  - Production build: PASS
  - Coverage: PASS (536 files, 8765 tests; lines 98.4%, functions 97.92%, branches 94.68%)
  - Affected E2E (full suite selected): FAIL (1367 passed, 1 failed: `template-reuse`, checklist "Reuse Kit" not shown in day 1). The feature alone passed on rerun (2 passed).
