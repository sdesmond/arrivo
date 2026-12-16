# Check API responses and generate OpenAPI from the contracts

Date: 2026-12-10. Status: accepted.

A phone client cannot ship a fix the way the web app can, so it needs response shapes it can rely on and a machine-readable description to generate from. Both start with one endpoint pair (`GET /api/v1/meta` and `PATCH /api/v1/events/:eventId`); later entries add the rest.

- **Response schemas are server-only.** They live in `src/lib/api/response/` behind `server-only`, never in a contract, so the browser bundle does not carry them. `defineResponse<Type>()(name, fields)` needs a schema or `OMIT` for every field of the `src/data/types.ts` type, so a field added to the type fails to compile until the schema covers or omits it. The object is strict: an undocumented field fails.
- **Checks run only in tests.** `apiRoute({ response })` (and meta, which skips `apiRoute`) checks the serialized body when `NODE_ENV` is `test` or `E2E_MODE` is `"true"`. A mismatch is a 500 `server_error`, not a 422, because the caller did nothing wrong; the log names the endpoint and field paths, never values. Production sends the body unchanged: a schema bug must not turn a working response into an outage. A 204 is never checked.
- **Closed check, open document.** The OpenAPI output drops `additionalProperties: false` from responses, because v1 evolves additively and a generated client must tolerate new fields. Request schemas keep it, since the server refuses unknown fields.
- **One generated file.** `docs/openapi.json` (OpenAPI 3.1) is built by the pure `src/lib/api/openapi.ts` from every contract plus the options each route passes to `apiRoute`. `openapi.test.ts` loads the routes, validates the result, and compares it with the file; it fails, naming `npm run api:openapi`, on any drift. That command is the same test with Vitest's update flag, so there is one loader. The file is not served and carries no app version.
- **Unrepresentable contracts fail loudly.** A contract Zod type with no JSON Schema form throws, naming the endpoint, instead of becoming an empty schema. The reservation type was the only one, and is now a `z.enum` with the same values and message.
- **Every endpoint has one.** The test fails for any endpoint that sends a JSON body without a schema, naming it. Only 204 answers and the map tile image are exempt. The interim list of endpoints still without a schema is gone.
- **Operation ids** are the contract export names, which are unique.
