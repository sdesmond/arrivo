---
title: "Prove one endpoint from response schema to OpenAPI"
type: "feature"
ticket: "1"
created: "2026-12-10"
status: "built"
baseline_revision: "c9b71c43224a8b439bcd3024ff9e0c75b06b14d6"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context:
  - "{project-root}/AGENTS.md"
  - "{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** A phone client cannot rely on `/api/v1` response shapes: nothing checks them at runtime and no machine-readable description exists. `GET /api/v1/meta` has no contract and does not advertise app sessions.

**Approach:** Tracer. Give meta a contract, add response schemas for it and `PATCH /api/v1/events/:eventId`, check responses in unit tests and E2E, and generate a committed OpenAPI 3.1 file guarded by a drift test. Later entries add the remaining schemas.

## Boundaries & Constraints

**Always:**

- Response schemas live in `server-only` modules, never imported by contracts or client code, and are type-checked against `src/data/types.ts`: a type field the schema neither covers nor explicitly omits is a compile error.
- Responses are checked when `NODE_ENV` is `test` or `E2E_MODE` is `"true"`. Otherwise the check does not run and the response is sent unchanged.
- Meta stays callable with no headers: no session, origin, rate-limit or API-header check.
- The OpenAPI file covers every v1 method and path, with auth mode, admin, `Idempotency-Key`, `ETag`, multipart and the shared error envelope.
- The list of endpoints without a response schema must equal the actual set, so it may only shrink.

**Never:** Schemas for other endpoints; serving the OpenAPI file; changing any body, status or error except meta's added capability; converting meta to `apiRoute`; adding the app version to the file.

## I/O & Edge-Case Matrix

| Scenario         | Input / State                             | Expected Output / Behavior                               | Error Handling                                   |
| ---------------- | ----------------------------------------- | -------------------------------------------------------- | ------------------------------------------------ |
| Meta             | `GET /api/v1/meta`, no headers            | 200, `no-store`, capabilities now include `app-sessions` | None                                             |
| Valid body       | Checks on, body matches                   | Sent unchanged                                           | None                                             |
| Bad body         | Checks on; wrong, missing or extra field  | 500 `server_error`, not 422                              | Log endpoint and field paths only, never values  |
| Production       | Checks off, body does not match           | 200, sent unchanged                                      | None                                             |
| No body          | Status 204, or `null` with opt-in         | 204, no check                                            | None                                             |
| Stale file       | Contract, option or schema edited         | Drift test fails, naming the npm command                 | Regenerate                                       |
| New endpoint     | No response schema, not on the list       | Test fails naming it                                     | Add its schema                                   |
| Unrepresentable  | Contract Zod type has no JSON Schema form | Generator throws, naming the endpoint                    | Never emitted as an empty schema                 |

</frozen-after-approval>

## Code Map

- `src/lib/api/route.ts` -- `apiRoute`; two option interfaces; check goes after the 204 branch, before the ETag and JSON branches.
- `src/lib/api/errors.ts` -- `errorResponse`: `ZodError` becomes 422, so throw a plain `Error` subclass for 500. It logs only error names.
- `src/lib/storage/local-filesystem-adapter.ts:33` -- existing `NODE_ENV === "test" || E2E_MODE === "true"` precedent; `scripts/e2e-server.mjs` already sets the flag.
- `src/lib/api/contract/{meta,events}.ts`, `src/app/api/v1/{meta,events/[eventId]}/route.ts` -- the two endpoints.
- `src/lib/db-mappers.ts` `dbEventToType` -- the fields the event PATCH sends. It never fills `location`, `docs`, `expense`, `linkedReservationId`, `reservationType`, `createdAt`, `updatedAt`.
- `src/lib/validation-schemas.ts:136` -- `z.custom` reservation type: the only contract part (of 129 endpoints) that `z.toJSONSchema` rejects.
- `src/lib/api/idempotency-expiry-cap.test.ts` -- pattern to reuse: mock `apiRoute`, glob-load every route, read its options.
- `src/lib/api/api-reference.test.ts`, `handler-coverage.test.ts` -- meta special cases. `group-c-invariants.test.ts` -- only listed modules may name `allowEnrollment`.
- `src/app/api/v1/maps/static/route.ts` -- the other `apiRoute` exemption: session auth, returns an image.
- `tests/e2e/steps/{api-app-sessions,api-session}.steps.ts` -- app client; exact meta assertion. Playwright cannot import `server-only` modules.

## Tasks & Acceptance

**Execution:** tests first in each pair.

- [ ] `src/lib/api/response/define-response.ts` + test -- typed strict-object helper, named schema, `checkResponse` on the serialized JSON.
- [ ] `src/lib/api/response/{meta,events,error}.ts` + tests -- the two schemas and the error envelope (tested against `errorResponse`); `ApiMeta` in `src/data/types.ts`.
- [ ] `src/lib/api/route.ts` + `route.test.ts` -- typed `response` option on both option interfaces; matrix check rows.
- [ ] `src/lib/api/contract/meta.ts`, both `route.ts` files + their tests -- `getMeta` contract, `app-sessions`, schemas wired. Meta calls `checkResponse` itself.
- [ ] `src/lib/validation-schemas.ts` + test -- make the reservation type representable; same accepted values and messages.
- [ ] `src/lib/api/openapi.ts`, `src/lib/api/response/pending.ts`, `src/lib/api/openapi.test.ts`, `docs/openapi.json` -- pure builder; the test collects routes, validates, compares the file snapshot and checks the pending list. Includes matrix rows for stale, new and unrepresentable.
- [ ] `package.json`, `.prettierignore` -- `api:openapi` script (the drift test with Vitest's update flag); dev dependency `@seriousme/openapi-schema-validator`; keep Prettier off the generated file.
- [ ] `src/lib/api/{api-reference,handler-coverage,group-c-invariants}.test.ts` -- drop meta's no-contract exception, fix its stale reason, allow `openapi.ts` to name `allowEnrollment`.
- [ ] `tests/e2e/features/api.feature`, both steps files -- new scenario "An app reads metadata, signs in and edits an event, and both bodies match the OpenAPI schemas", using `z.fromJSONSchema` on `docs/openapi.json` and a scenario-owned event; update the exact meta assertion. Feature-map entries already cover these files.
- [ ] `docs/decisions/adr-api-response-schemas-and-openapi.md`, `adr-api-contracts.md`, `docs/api-v1.md`, `AGENTS.md` -- record the choices, replace the "deferred" sentence, update meta, document the command.

**Acceptance Criteria:**

- Given the committed file, when an OpenAPI 3.1 validator reads it, then it passes and lists every v1 method and path.
- Given a `TripEvent` field added without touching its response schema, when TypeScript runs, then it fails.
- Given the production build, when the browser bundle is inspected, then it holds no response schema module.
- Given the E2E build, when an app client reads meta before signing in, then signs in and edits an event, then both bodies match the file's schemas.

## Implementation Notes

## Plan Change Log

## Review Triage Log

## Design Notes

- **Closed check, open document.** Server checks use strict objects so an undocumented field fails. The OpenAPI output drops `additionalProperties: false` from responses, because v1 evolves additively and a generated client must tolerate new fields.
- **Request schemas** use `io: "input"`, since some contracts transform values.
- **Drift test as generator.** Vitest already loads routes without a database, so a file snapshot (`toMatchFileSnapshot`) avoids a second loader. The snapshot must fail, not write, on a mismatch without the update flag.
- **Auth mapping.** Session: bearer, or cookie plus `X-Arrivo-Client: web`. Map tile: bearer or cookie. Public: no credentials, client header required. Meta: nothing.
- **Operation ids** are contract export names, already unique.

## Verification

Branch: `feat/14-1-response-schema-openapi` (created from the latest `feature/api-v1` before any code). PR base: `feature/api-v1`.

**Commands:**

- `npx vitest run src/lib/api src/app/api/v1/meta src/app/api/v1/events src/lib/validation-schemas.test.ts` -- expected: pass
- `npm run api:openapi`, then `git diff --exit-code docs/openapi.json` -- expected: no change after the first commit
- Edit a contract, then an option, then a response schema without regenerating -- expected: drift test fails each time; revert
- Search `.next/static` after the build for a string unique to the response modules -- expected: none

**Build-validator result:** lint PASS, tsc PASS, build PASS, coverage PASS (611 files, 9801 tests), affected E2E PASS (full scope, 1464 scenarios). Review: 4 lenses; 2 low findings patched, rest rejected.
