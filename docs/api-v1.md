# API v1 reference

To send requests from Hoppscotch, follow the [OpenAPI import and sign-in guide](./hoppscotch.md).

Every endpoint under `/api/v1`, what it takes, what it returns and how it fails. The contracts in `src/lib/api/contract/*.ts` are the source of truth; `src/lib/api/api-reference.test.ts` fails when a route is added, removed or changes its `Idempotency-Key` support without this page following. Design decisions live in the ADRs: [contracts, replay, deadlines and uploads](decisions/adr-api-contracts.md), [authentication staging](decisions/adr-api-staged-auth.md), [client UUIDs and deletion records](decisions/adr-client-uuids-are-locked-before-the-trip-lock.md), [document scope](decisions/adr-documents-have-one-scope.md). The roadmap is [plans/mobile-api.md](plans/mobile-api.md).

**Who can call it.** The Arrivo web app, with an `arrivo_session` cookie, and a native app, with a bearer token from [app sign-in](#app-sign-in). Browser requests must pass the same-origin check below. Native bearer requests to protected endpoints are exempt when they carry no nonempty Arrivo session cookie. Every endpoint, the admin ones included, accepts both.

## Conventions

### Requests

| Header                 | Required                                                                                                                                                                               | Notes                                                                                                                                                                                                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `arrivo_session`       | Every endpoint except `GET /api/v1/meta` and the [sign-in](#sign-in) endpoints                                                                                                         | A missing session is 401 `unauthenticated`; a session that must still enroll in MFA is 403 `mfa_enrollment_required`.                                                                                                                                                |
| `Authorization`        | An app's alternative to the session cookie, on the same endpoints                                                                                                                      | `Bearer <sessionToken>`. An unknown, expired or revoked token is 401 `unauthenticated` with no cookie fallback. Sent with a nonempty `arrivo_session` cookie: 400 `bad_request`.                                                                                     |
| `X-Arrivo-Client: web` | A cookie request to any endpoint except `GET /api/v1/meta` and the [map tile](#get-apiv1mapsstatic)                                                                                    | With the origin check, this is the CSRF guard. Missing or wrong: 403 `forbidden`. A bearer request is exempt.                                                                                                                                                        |
| Same origin            | A cookie request to any endpoint except `GET /api/v1/meta` and the [map tile](#get-apiv1mapsstatic)                                                                                    | `Sec-Fetch-Site: same-origin`, or when the browser sends no `Sec-Fetch-Site`, an `Origin` (or for a GET, `Referer`) matching the app's public URL.                                                                                                                   |
| `Content-Type`         | Every non-GET                                                                                                                                                                          | `application/json`, or `multipart/form-data` for the three document uploads, the cover image upload and the avatar upload; any other endpoint refuses multipart. Anything else is 403 `forbidden`.                                                                   |
| `Idempotency-Key`      | Optional, only where an endpoint says **yes**                                                                                                                                          | 1 to 255 characters after trimming. Sending it to an endpoint that does not accept it is 400 `bad_request`. See [Idempotency-Key](#idempotency-key).                                                                                                                 |
| `If-Match`             | Optional, on the edit (PATCH) and delete of trip content: trip, day, event, day note, trip note, checklist, checklist item, reservation, expense, document, packing list, packing item | One strong entity-tag holding the row `version` you read, such as `"3"`. A different stored version is 412 `version_mismatch` and nothing is written. Malformed, or sent to any other endpoint (GET included): 400 `bad_request`. See [Row versions](#row-versions). |

- **JSON bodies** must be a JSON object, including on `DELETE` (most deletes name the trip in the body, see [Deletes](#deletes)). Malformed JSON or a non-object body is 400 `bad_request` on every endpoint, nothing written. Top-level body fields are checked strictly, and a failed field, an unknown one included, is 422 `validation_failed` on every endpoint. `multipart/form-data` is accepted only where an endpoint says so (the uploads); sent to any other endpoint it is 403 `forbidden`, like any other wrong content type.
- **GET parameters** go in the query string. A field repeated in the query is 400 `bad_request`.
- **Ids** are UUIDs and are compared case-insensitively; responses use lowercase. A malformed id in the path is 422 with the error under the parameter's name (for example `eventId`).
- **Partial updates.** `PATCH` changes only the fields sent. Where a field is listed as nullable, `null` clears it; an absent field is kept.
- **Absolute values.** Writes send the new value, never a delta, and ordering endpoints send the complete list.
- **Times** are ISO 8601 date-times: `YYYY-MM-DDTHH:mm`, optional seconds and fraction, optional `Z` or `±HH:mm`. Send an offset; a time without one is read in the server's time zone. Responses are UTC with `Z`. Dates are `YYYY-MM-DD`.
- **Text limits** count UTF-16 code units, the same as a browser `maxLength`.

### Responses

Every response carries `Cache-Control: no-store`, except `GET /api/v1/trips/:tripId` (see its `ETag`) and a successful [map tile](#get-apiv1mapsstatic). Success is `200` with the JSON body named under each endpoint (the map tile returns an image), or `204` with no body. Optional fields are omitted when empty rather than sent as `null`.

A failure is always this envelope:

```json
{
  "error": {
    "code": "validation_failed",
    "message": "Check the submitted fields.",
    "fields": { "name": ["Event name is required."] }
  }
}
```

`fields` appears only for 422 and maps a field path (nested paths joined with `.`, the whole body as `body`) to its messages. `requiredRole` appears only on a 403 for a trip role, naming the role that was needed. `policy` appears only on the 422 for a refused new password and carries the password rules the server applied.

| Status | `code`                        | Meaning                                                                                                                                                                                                                                                                            |
| ------ | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `bad_request`                 | Malformed JSON or multipart, a non-object body, a repeated query field, an `Idempotency-Key` the endpoint does not accept, or an `If-Match` the endpoint does not accept or that is not one strong tag holding a positive integer (`"3"`; not `3`, `W/"3"`, `*`, `"0"` or a list). |
| 401    | `unauthenticated`             | No signed-in session.                                                                                                                                                                                                                                                              |
| 401    | `invalid_credentials`         | [Sign-in](#post-apiv1authsession) refused the username and password.                                                                                                                                                                                                               |
| 401    | `invalid_code`                | The [two-factor code step](#post-apiv1authsessionmfa) refused the code or the ticket.                                                                                                                                                                                              |
| 401    | `sign_in_expired`             | The [two-factor code step](#post-apiv1authsessionmfa) received no ticket; sign in with the password again.                                                                                                                                                                         |
| 403    | `forbidden`                   | Failed the origin or content-type check, the caller is a trip member without the needed role (`requiredRole` says which), or an admin endpoint was called by a non-admin (no `requiredRole`).                                                                                      |
| 403    | `mfa_enrollment_required`     | The session is limited to MFA enrollment, which only `POST /api/v1/me/mfa`, `POST /api/v1/me/mfa/confirm` and `DELETE /api/v1/auth/session` accept.                                                                                                                                |
| 404    | `not_found`                   | The resource does not exist, or belongs to a trip the caller is not a member of. The two are deliberately indistinguishable.                                                                                                                                                       |
| 409    | `conflict`                    | The write lost a race or would overwrite newer state: a stale order list, a reused client id with different content, a recently deleted id, a busy retry.                                                                                                                          |
| 409    | `confirmation_required`       | The write would destroy content; resend with the confirmation flag the endpoint names.                                                                                                                                                                                             |
| 412    | `version_mismatch`            | The `If-Match` version is not the stored row's: someone changed it since you read it. Nothing was written; read the row again and redo the edit.                                                                                                                                   |
| 413    | `payload_too_large`           | The upload is over the endpoint's file limit.                                                                                                                                                                                                                                      |
| 416    | `range_not_satisfiable`       | The `Range` asked for no byte of the file. Only the [stored-file route](#get-apistoragepath) returns it.                                                                                                                                                                           |
| 422    | `validation_failed`           | A field failed validation; see `fields`.                                                                                                                                                                                                                                           |
| 429    | `rate_limited`                | Too many requests; wait the `Retry-After` seconds.                                                                                                                                                                                                                                 |
| 429    | `locked_out`                  | Too many failed attempts on an account credential; wait the `Retry-After` seconds. Unlike `rate_limited` it is not a request budget.                                                                                                                                               |
| 500    | `server_error`                | Unexpected failure. The message is always generic.                                                                                                                                                                                                                                 |
| 502    | `upstream_error`              | A provider the server proxies failed. Only the [map tile](#get-apiv1mapsstatic) returns it.                                                                                                                                                                                        |
| 503    | `deadline_exceeded`           | The request ran past its deadline and was rolled back; nothing was committed, so retrying is safe. See [Deadlines](#deadlines).                                                                                                                                                    |
| 503    | `origin_unavailable`          | No trusted address is configured for setup links (`NEXTAUTH_URL` or `AUTH_URL`); nothing was written.                                                                                                                                                                              |
| 503    | `app_unavailable`             | An admin operation could not start because Arrivo is not set up yet; nothing was changed.                                                                                                                                                                                          |
| 503    | `retry_later`                 | An admin operation found Arrivo busy; nothing was changed. Retry shortly.                                                                                                                                                                                                          |
| 503    | `activity_unavailable`        | The Activity history or its retention could not be read or saved (an admin Activity read, or a retention read or save); nothing was changed. Retry shortly.                                                                                                                        |
| 503    | `key_unavailable`             | Requiring two-factor authentication needs `DATA_ENCRYPTION_KEY` on the server; nothing was changed.                                                                                                                                                                                |
| 503    | `mfa_policy_unavailable`      | The two-factor policy could not be read or saved (enrollment, or an admin policy save); nothing was changed. Retry shortly.                                                                                                                                                        |
| 503    | `password_policy_unavailable` | The password rules could not be read or saved (judging a new password, or an admin read or save); nothing was changed. Retry shortly.                                                                                                                                              |

The code alone does not tell the three `forbidden` cases apart. A trip refusal carries `requiredRole`, but an origin or content-type refusal and an admin refusal look the same. The web admin screens read a `forbidden` without `requiredRole` from an admin endpoint as lost admin access. A client that sends `X-Arrivo-Client: web` and a supported `Content-Type` still gets the origin refusal when the origin check fails: without `Sec-Fetch-Site` (for example on a plain-HTTP install), `Origin` (or, on a GET, `Referer`) must match the configured or forwarded address. A wrong `NEXTAUTH_URL` or a proxy that strips these headers therefore reads as lost admin access on the admin screens, and refuses other endpoints too.

### Roles

Sharing reads and invitation creation require **manager**; insufficient member roles receive 403 with `"requiredRole": "manager"`. Other trip-scoped writes need the **editor** role or above (`viewer` < `editor` < `manager`). A caller who is not a member gets 404; a viewer gets 403 with `"requiredRole": "editor"`. Access is checked again inside the write's transaction, after the trip lock, so a role removed mid-request still refuses.

**Admin** endpoints sit outside trip roles. The caller's app role is read from the database on every request, and a signed-in caller who is not an admin gets 403 `forbidden` with no `requiredRole`, before anything is read. This is the same check the `/admin` pages make, except those answer 404.

### Rate limits

Per user, in fixed one-minute windows, held in the server's memory (a restart resets them):

| Bucket           | Limit   | Applies to                                                                                                                                                                           |
| ---------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `api`            | 600/min | Every endpoint except `GET /api/v1/meta` and the [sign-in](#sign-in) endpoints                                                                                                       |
| `unsplashSearch` | 30/min  | `GET /api/v1/cover-images`, on top of `api`                                                                                                                                          |
| `mapboxSearch`   | 120/min | `GET /api/v1/cover-images/destination`, `GET /api/v1/locations/search` and `GET /api/v1/locations/retrieve`, on top of `api`                                                         |
| `mapboxStatic`   | 120/min | `GET /api/v1/maps/static`, on top of `api`                                                                                                                                           |
| `mapboxRouting`  | 120/min | One per Mapbox Directions lookup made by `POST /api/v1/trips/:tripId/routing/distance`, `.../routing/day-summary` and `.../routing/conflicts` ([details](#routing)), on top of `api` |
| `avatarUpload`   | 10/min  | `PUT /api/v1/me/avatar`, checked after the file passes validation and before it is decoded, on top of `api`                                                                          |

### Deadlines

The server runs each request under a deadline set ahead of the web client's own timeout: 20 seconds for JSON (client 30 s) and 90 seconds for multipart (client 120 s). A write still running at its deadline is rolled back and answered 503 `deadline_exceeded`, so a request the client gave up on can never commit later. Time before the handler starts (network, queueing) is not counted.

### Idempotency-Key

Endpoints marked **`Idempotency-Key`**: yes replay a retried request instead of running it twice.

- A record belongs to the caller and the key, and remembers a fingerprint of the method, the concrete path and the validated body (object key order ignored, array order not).
- **Same request within 30 days:** the stored response is returned, with no write and no side effects.
- **Same key, different method, path or body within 30 days:** 409 `conflict`.
- **After 30 days:** the request runs again.
- **Two retries at once:** the second waits up to 3 seconds for the first, then gets 409 `conflict`; retry it.
- If the write fails, nothing is recorded, so a retry with the same key can succeed.

Uploads never accept the header: retry safety for a document comes from its client `id`, and a cover upload simply replaces the cover again.

### Client ids and retries

Creates take an optional client-generated `id` (a UUID). Keep one id per draft and reuse it on every retry:

- **Same id, same content:** the stored row is returned with no write. `position` is not compared, since other inserts can shift it; the response carries the row's current position.
- **Same id, different content:** 409 `conflict`.
- **An id held by a row in a trip the caller cannot see:** 404.
- **An id whose row was deleted within the last 30 days:** 409 `conflict`, so a retry that arrives after a delete cannot bring the row back. Mint a new id on any 409.

### Deletes

Deletes are idempotent: deleting a row that is already gone succeeds (204) once the caller is authorized for the trip. That is why most delete bodies name `tripId`: it authorizes the request even when the row no longer exists to say which trip it was in. A `tripId` that does not match the row's trip is 404.

### Ordering

Ordering never changes an event's `version` (a change of `position` alone does not), so a client that read an event before its day was reordered can still save it with `If-Match`. Moving an event to another day does change `version`.

Ordering endpoints replace the whole order with the list sent. The list must name exactly the items there now; a missing, extra or foreign id means the client's view is stale, and the answer is 409 `conflict` so it refreshes instead of overwriting another editor's change.

### Times

Event and reservation `startAt` and `endAt` are wall-clock times at the place they happen, not instants. They are carried as `YYYY-MM-DDTHH:mm:00.000Z`, and the `Z` has no meaning: `2026-03-14T09:30:00.000Z` is 09:30 on 14 March wherever the trip is and wherever the reader is. Read the date and time from the UTC components of the string (the characters), and never convert it to the device's time zone.

- **Send** the same form: the date, `T`, the time as `HH:mm`, then `:00.000Z`. The server stores the string as the instant it names and returns it with `toISOString()`, so a value sent with another offset (`+02:00`) comes back shifted to UTC and no longer shows the wall-clock time the user meant.
- **Compare** two times by their strings or as UTC instants. Their difference is the elapsed wall-clock time, so it is wrong across a time-zone change (a flight that lands in another zone).
- **Trip and day dates** are plain `YYYY-MM-DD` calendar dates with no time and no zone.

### Row versions

Every trip-content row carries `version`, an integer that starts at 1: the `Trip`, `DayRecord`, `TripEvent`, `Reservation`, `Expense`, `Document`, `TripPackingList`, `PackingItem`, `Checklist`, `ChecklistItem`, `Note` (a day note) and `TripNote` returned by every endpoint and by the trip snapshot. Other rows (collaborators, invitations, templates) have none.

A database trigger raises `version` by exactly 1 when a row's content changes, whichever path wrote it, including indirect ones: a trip date change that renumbers days, an expense conversion, a reservation that widens the trip, a removed packing section, an ownership transfer. These leave it unchanged: a write that stores the same values, a change of `position` alone (day, packing and note ordering), and `updated_at` alone. The cover the server fills in right after a trip is created does not count either, so a new trip stays at 1 until someone edits it.

Each row versions itself: toggling a checklist item raises the item's version, not its checklist's. So a delete with `If-Match` checks only the row being deleted: deleting a checklist, packing list, day or trip still removes children that changed after you read them. A client can send the version it read as `If-Match: "<version>"` on the edit and the delete of any of those rows to refuse a change that would overwrite someone else's (see [the decision](decisions/adr-if-match-refuses-stale-trip-content-edits.md)); reorders, packing sections, creates, templates, the profile, sharing and admin endpoints do not accept it. A stale edit is refused even when its body would change nothing, and a stale trip date change is 412 rather than a preview. Deleting a row that is already gone is still 204, whatever `If-Match` says. The check runs after authorization and after the `Idempotency-Key` replay lookup, so a retry of a save that already landed replays its stored response. Without the header a write behaves as before. Because the snapshot `ETag` hashes the payload, a version change also changes the tag.

## Types

The response bodies, as defined in `src/data/types.ts`. Optional fields (`?`) are omitted when empty. Some types carry more optional fields than listed here (for example `TripEvent.docs`); these endpoints do not fill them.

```ts
interface TripEvent {
  id: string;
  version: number; // row version, see Row versions
  tripId?: string;
  dayId?: string;
  name: string;
  note?: string;
  startAt?: string; // wall-clock time as YYYY-MM-DDTHH:mm:00.000Z, see Times
  endAt?: string;
  locationName?: string;
  locationAddress?: string;
  locationLat?: number;
  locationLng?: number;
  confirmationNumber?: string;
  position: number;
  createdAt?: string;
  updatedAt?: string;
}

interface DayRecord {
  id: string;
  version: number; // row version, see Row versions
  tripId: string;
  dayNumber: number; // 1-based
  date?: string; // YYYY-MM-DD, when the trip has dates
  label: string;
  subtitle?: string;
  weather?: string;
  travelSummary?: string;
}

interface DayItemOrder {
  dayId: string;
  items: { type: "event" | "note" | "checklist"; id: string }[];
}

interface Note {
  // a note on a day's timeline
  id: string;
  version: number; // row version, see Row versions
  tripDayId: string;
  position: number;
  content: string;
  createdAt?: string;
  updatedAt?: string;
}

interface TripNote {
  // a note on the trip's Notes tab
  id: string;
  version: number; // row version, see Row versions
  tripId: string;
  position: number;
  title?: string;
  body?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface TripNoteOrder {
  tripId: string;
  noteIds: string[];
}

interface Checklist {
  id: string;
  version: number; // row version, see Row versions
  tripDayId: string;
  position: number;
  title?: string;
  items: ChecklistItem[];
  createdAt?: string;
  updatedAt?: string;
}

interface ChecklistItem {
  id: string;
  version: number; // row version, see Row versions
  checklistId: string;
  content: string;
  isChecked: boolean;
  createdAt?: string;
}

interface Document {
  id: string;
  version: number; // row version, see Row versions
  name: string;
  kind: "pdf" | "image" | "doc";
  size?: string; // display string, e.g. "1.2 MB"
  scope: "trip" | "event" | "reservation";
  url?: string;
  addedAt?: string;
}

interface CoverImageSearchResult {
  id: string;
  url: string;
  photographer: string;
  photographerUrl?: string;
  alt: string;
  downloadUrl?: string; // send back as coverDownloadUrl when this photo is picked
}

interface LocationSuggestion {
  // a destination search result
  placeName: string;
  country: string; // empty when unknown
  countryCode: string; // empty when unknown
  mapboxId: string;
}

interface LocationLookupSuggestion {
  // an address search result
  name: string;
  fullAddress: string;
  mapboxId: string;
  resolvedLocation?: RetrievedLocation; // when present, no retrieve is needed
}

interface RetrievedLocation {
  name: string;
  fullAddress: string;
  placeName: string;
  country: string; // empty when unknown
  countryCode: string; // empty when unknown
  center: [number, number]; // [longitude, latitude]
}
```

## Metadata

### GET /api/v1/meta

**Auth** none · **`Idempotency-Key`** no · **Success** `200`

The one public endpoint, so a client can discover the API before signing in. It skips the session, origin and rate-limit checks and reveals no version, user or environment data.

```json
{
  "apiVersion": 1,
  "capabilities": [
    "idempotency-key",
    "sharing-invitations",
    "app-sessions",
    "edit-conflicts",
    "live-updates",
    "stored-files",
    "stored-file-validators",
    "offline-structure-writes"
  ],
  "idempotencyRetentionHours": 720
}
```

`idempotencyRetentionHours` is how long a retry stays safe: a keyed write replays its stored response, a create that reuses a deleted id is refused, and an invitation intent is remembered for 30 days (720 hours). Rows older than that are deleted by a maintenance pass that any authenticated API request can schedule, at most once per server process every 12 hours. `app-sessions` means the [sign-in](#sign-in) endpoints issue bearer session tokens to an app. `edit-conflicts` means every trip-content edit and delete honors `If-Match` (see [Row versions](#row-versions)). `live-updates` and `stored-files` mean the two event streams and the stored-file route accept a bearer session (see [Live updates and files](#live-updates-and-files)). `stored-file-validators` means [the stored-file route](#get-apistoragepath) sends `ETag`, and answers conditional and byte-range requests. `offline-structure-writes` advertises guarded day removal, guarded trip date changes and replayable cover uploads. `capabilities` is a closed list in the OpenAPI description; a later server can add values, so a client ignores one it does not know. The body is checked against its schema in tests; the machine-readable [OpenAPI 3.1 description](openapi.json) of every endpoint is generated from the contracts with `npm run api:openapi`. Every endpoint that sends a JSON body has a response schema, and a test fails for one that lacks it.

## Sign-in

Use `POST /api/v1/auth/session` to sign in, `POST /api/v1/auth/session/mfa` to complete a two-factor
challenge, and `DELETE /api/v1/auth/session` to sign out. Web and app sessions share the PostgreSQL
`user_sessions` table. The retired Auth.js `/api/auth/*` routes and cookies are no longer accepted.
The server signs two-factor sign-in tickets using `AUTH_SECRET`, falling back to `NEXTAUTH_SECRET`.

A signed-in web browser uses `arrivo_session`, which names a server-side session. An absent, empty, unknown, expired, or revoked Arrivo session returns 401 `unauthenticated` on protected endpoints without a bearer token. A bearer token sent with a nonempty `arrivo_session` cookie returns 400 `bad_request`.

A server session ends when it expires, on sign-out, when the same browser signs in again, when the browser is removed or the account deleted, and when the account's sessions are revoked (sign out all devices, a password or two-factor change). With `keepSignedIn` it expires 30 days after it was last used (recorded at most once an hour); without, 12 hours after sign-in however much it is used.

### POST /api/v1/auth/session

**Auth** none · **`Idempotency-Key`** no · **Success** `200` `{ mfaRequired: boolean }`

Signs in with a password. It needs no session, but the `X-Arrivo-Client: web` and same-origin checks apply (they stop another site signing a visitor in) and the `Content-Type` must be `application/json`, otherwise 403 `forbidden`. There is no per-user request budget; failed attempts are throttled instead.

Body (strict): `client` (`"web"`), `username`, `password` and optionally `keepSignedIn` (default `false`). The strings have no schema limits: empty or oversize ones are refused like any wrong password.

- `mfaRequired: false`: signed in. The response sets `arrivo_session` (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` over HTTPS; `Max-Age` 400 days with `keepSignedIn`, otherwise 12 hours). An account that must still enroll in two-factor authentication gets a session limited to enrollment.
- `mfaRequired: true`: no session yet. The response sets the `arrivo_mfa` cookie (`HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth/session/mfa`, `Secure` over HTTPS, five minutes), which [the code step](#post-apiv1authsessionmfa) finishes with.

401 `invalid_credentials` ("Invalid username or password.") for a wrong, empty or oversize username or password. 429 `locked_out` with `Retry-After` after too many failed attempts.

### POST /api/v1/auth/session/mfa

**Auth** none · **`Idempotency-Key`** no · **Success** `204`

Finishes a two-factor sign-in with the `arrivo_mfa` cookie set by [password sign-in](#post-apiv1authsession); the ticket is never sent in a body. The same origin, client header and `Content-Type` checks apply as there, and there is no per-user request budget; failed codes are throttled per account instead.

Body (strict): `client` (`"web"`), `code` (a code from the authenticator app or an unused recovery code) and optionally `remember` (default `false`: do not ask this browser for a code for 30 days). `code` has no schema limits: an empty one is refused like any wrong code. `keepSignedIn` is the one chosen at the password step.

On success the response sets `arrivo_session` as password sign-in does and expires `arrivo_mfa`.

- 401 `sign_in_expired` ("Your sign-in timed out. Enter your username and password again.") when no `arrivo_mfa` cookie arrives. Start again at the password step.
- 401 `invalid_code` ("That code didn't work. Try again.") for a wrong, empty or used code, or a ticket that is tampered with, past its five minutes, issued before the account's sessions were revoked, already completed, or issued before tickets were single-use. A refused code keeps the ticket for another try; a completed one cannot be used again, so two submissions of one ticket (even with two valid factors) issue at most one session and the other gets this refusal. A client holding a refused ticket from before an upgrade, or one whose sign-in failed after the code was accepted, starts again at the password step; existing sessions are unaffected.
- 429 `locked_out` with `Retry-After` after too many wrong codes.

### DELETE /api/v1/auth/session

**Auth** signed in, or a session limited to MFA enrollment · **`Idempotency-Key`** no · **Success** `200` `{ signedOut: true, redirectTo: string }`

Signs this browser out. Body (strict): `{}`, sent as `application/json`. The same origin and `X-Arrivo-Client: web` checks apply as on every write.

Sign-out deletes the server session named by `arrivo_session` and expires the cookie. A bearer request deletes the session its token names and sets no cookie; reusing the token is 401 `unauthenticated`. Every operation that ends the caller's own session (sign out everywhere, a password or two-factor change, account deletion) does the same for a bearer request. Other browsers stay signed in, and this one stays remembered for two-factor authentication. One sign-out activity event is recorded. `redirectTo` is `/sign-in`; leave with a full page load so no signed-in page stays cached.

401 `unauthenticated` without a live session, so a repeat answers 401: treat it as signed out. A 500 records nothing and the session may still be live, so retry; a 401 on retry means it ended.

### App sign-in

A native app signs in through the same two endpoints with `"client": "app"` and the header `X-Arrivo-Client: app`. The header and the body's `client` must agree, otherwise 422 `validation_failed` on `client`: the header is what lets a request without browser origin metadata through, and the body is what decides that the answer holds tokens instead of cookies. The `Content-Type` must still be `application/json`. No response to an app sets a cookie, and the app stores the tokens itself.

Both steps add `label` (1 to 80 characters after trimming; names the session and the device wherever they are listed) and optionally `deviceToken`. The password step also takes `username`, `password` and optionally `keepSignedIn`, as for a browser; the code step takes `code`, optionally `remember`, and `mfaTicket` in the body, where a browser's ticket is a cookie.

- Signed in: `200` `{ mfaRequired: false, sessionToken, deviceToken }`. Send `Authorization: Bearer <sessionToken>` from now on, and send `deviceToken` as `deviceToken` at the next sign-in so the device is recognized (its own failure budget, and the two-factor remember window). A device token the account does not own is replaced by a new one. The session lasts as for a browser: 12 hours, or with `keepSignedIn` 30 days after it was last used.
- Two-factor owed: `200` `{ mfaRequired: true, mfaTicket }`, five minutes to use. A wrong code is 401 `invalid_code` and keeps the ticket; a ticket that already completed a sign-in is 401 `invalid_code` too, so restart at the password step; an empty or missing ticket is 401 `sign_in_expired`.

Failures are as for a browser (401 `invalid_credentials`, 429 `locked_out`).

### POST /api/v1/setup

**Auth** none · **`Idempotency-Key`** no · **Success** `204`

Creates the first admin on a fresh install and signs them in. It needs no session, but the `X-Arrivo-Client: web` and same-origin checks apply and the `Content-Type` must be `application/json`, otherwise 403 `forbidden`. Setup is a browser flow: a request declaring `X-Arrivo-Client: app` returns 422 `validation_failed` on `client` ("The client must match the X-Arrivo-Client header.") before anything is read or created, so the app stays uninitialized; a later same-origin web request still creates the first admin. There is no per-user request budget: the first account is one-shot.

Body (strict): `client` (`"web"`), `username`, `name`, `password` and `confirmPassword`. The strings have no schema limits; each is judged and worded by the checks below, in this order.

On success the response sets `arrivo_session` as [password sign-in](#post-apiv1authsession) does with `keepSignedIn: true`, the account is the app admin, and one account-created activity event is recorded. If that sign-in fails after the account was created (a throttle, a database error), the admin exists and the call answers as the sign-in does; sign in at `/sign-in`.

- 422 `validation_failed` with the message under the field: `username` (the format message, or "That username is taken."), `name` ("Name is required.", more than 100 characters after trimming, or a null character) or `password` (the rule message, "Confirm your password." or "Passwords do not match."). A refused password also carries `policy`, the rules now in force. Nothing is written.
- 503 `password_policy_unavailable` when the password rules cannot be read. Nothing is written.
- 429 `locked_out` with `Retry-After` when the sign-in that follows account creation is throttled; the admin exists, so sign in at `/sign-in` once it passes.
- 409 `conflict` ("Setup is already complete. Sign in to continue.") once any account has finished setup, including a second attempt. Nothing is written and no session is issued.

## Account setup

Finishing an account from an emailed setup link. Opening the link (`/account-setup/open?token=...`, a page route, not part of this API) swaps the token for the `arrivo_account_setup` cookie, `HttpOnly`, `SameSite=Lax` and scoped to `Path=/api/v1/account-setup`, so the browser sends it to these two endpoints and to no other path. Its `Max-Age` never outlives the link. Both endpoints are public: the cookie is the credential, it is revalidated against the database on every request, and every unusable link (missing, malformed, replaced, expired, used, deleted account, or throttled) is the same generic result and clears the cookie. Neither endpoint extends the link. The `X-Arrivo-Client: web` and same-origin checks apply.

### GET /api/v1/account-setup

**Auth** none (the setup cookie) · **`Idempotency-Key`** no · **Success** `200` `AccountSetupStatus`

Reads what the link allows, with `Cache-Control: no-store`. No query fields.

- `{ state: "ready", username, policy }` when the link is usable and the browser is anonymous or signed in as that account. `policy` is the password rules now in force.
- `{ state: "sign_out_required" }` when another account is signed in on this browser. The cookie is kept.
- `{ state: "unavailable" }` for any unusable link, with the cookie cleared.
- 503 `password_policy_unavailable` when the rules cannot be read.

### POST /api/v1/account-setup/complete

**Auth** none (the setup cookie) · **`Idempotency-Key`** no · **Success** `200` `{ signedIn: boolean }`

Saves the name and password, consumes the link and signs the browser in. Body (strict): `client` (`"web"`), `name`, `password` and `confirmPassword`. The strings have no schema limits; each is judged and worded by the checks below, in this order: name, link, signed-in account, password rules, then the hash and the guarded completion.

On success the response sets `arrivo_session` as [password sign-in](#post-apiv1authsession) does with `keepSignedIn: true` and replaces any database session this browser already held. It also expires the setup cookie. Arrivo records one setup-completed activity event after the commit. `signedIn` is `false` only when the account was finished but the sign-in that follows was refused (a throttle); send the person to `/sign-in`.

- 422 `validation_failed` with the message under `name` ("Name is required."), `password` (the rule message) or `confirmPassword` ("Confirm your password." or "Passwords do not match."). A refused password also carries `policy`. Nothing is saved and the link stays usable.
- 404 `not_found` when the link is unusable at this moment, including the loser of two simultaneous completions. Nothing is saved and the cookie is cleared.
- 409 `conflict` when another account is signed in on this browser. Nothing is saved; read the status again.
- 503 `password_policy_unavailable` when the rules cannot be read, and 503 `server_error` ("Something went wrong. Try again.") on a transient conflict. The link stays usable.

Ending a blocking session first is client orchestration: read the status, and only if the link is still live call [`DELETE /api/v1/auth/session`](#delete-apiv1authsession), then load the page again.

## Password reset

Opening an emailed reset link at `/account-reset/open?token=...` redirects to `/account-reset` and exchanges the token for the `arrivo_password_reset` cookie. The cookie is `HttpOnly`, `SameSite=Lax`, scoped to `/api/v1/password-reset`, and expires by the link's deadline. Both endpoints revalidate the cookie and require `X-Arrivo-Client: web` and a same-origin request.

### GET /api/v1/password-reset

**Auth** none (the reset cookie) · **`Idempotency-Key`** no · **Success** `200` `PasswordResetStatus`

No query fields. Returns `{ state: "ready", policy }` with the current password policy, or `{ state: "unavailable" }` and clears the cookie if the link cannot be used. Returns 503 `password_policy_unavailable` if the policy cannot be read.

### POST /api/v1/password-reset/complete

**Auth** none (the reset cookie) · **`Idempotency-Key`** no · **Success** `200` `{ reset: true }`

Strict JSON body with `client` set to `"web"` and string fields `password` and `confirmPassword`. A successful request consumes the link, saves the password, increments the session version, deletes all sessions and trusted devices for the account, and clears the reset cookie. Activity is recorded after commit. The recipient signs in separately.

- 404 `not_found` with a clearing cookie if the link cannot be used, including missing, malformed, replaced, expired, consumed or throttled links.
- 422 `validation_failed` with a message under `password` or `confirmPassword` and the current `policy` when those checks fail. The link stays usable.
- 503 `password_policy_unavailable` if the policy cannot be read, or 503 `server_error` on a retryable write conflict. The link stays usable.

## Admin recovery

The operator's CLI link at `/account-recovery?token=…` redirects through `/account-recovery/open` to the query-free recovery page. The exchange sets `arrivo_admin_recovery`, an HttpOnly, SameSite=Lax cookie scoped to `/api/v1/admin-recovery` that expires by the link deadline. Both endpoints revalidate the cookie, require `X-Arrivo-Client: web` and a same-origin request, and return `Cache-Control: no-store`.

### GET /api/v1/admin-recovery

**Auth** none (the recovery cookie) · **`Idempotency-Key`** no · **Success** `200` `AdminRecoveryStatus`

No query fields. Returns `{ state: "ready", policy, secret, qrDataUrl }` with the live password policy and the same pending replacement authenticator key on reload. If the link is unusable, returns `{ state: "unavailable" }` and clears the cookie. Missing encryption configuration, unavailable policy or a retryable enrollment failure returns 503 and keeps the link.

### POST /api/v1/admin-recovery/complete

**Auth** none (the recovery cookie) · **`Idempotency-Key`** no · **Success** `200` `{ recoveryCodes: string[] }`

Strict JSON body with `client: "web"` and string fields `password`, `confirmPassword`, and `code`. The code is six digits after removing whitespace and must match the pending replacement authenticator.

- 404 `not_found` clears the cookie when the link is missing or unusable, including expired, replaced, consumed, or throttled links.
- 422 `validation_failed` names the refused field. Password and confirmation refusals include the current `policy`. Credentials stay unchanged and the link remains usable.
- 503 keeps the link when the policy cannot be read or the write fails with a retryable conflict.

Success replaces password and MFA, consumes the link, invalidates sibling reset and recovery links, revokes prior sessions and trusted devices, clears the recovery cookie, and records completion in Activity. The response returns the replacement recovery codes once. The recipient saves them before signing in separately.

## Profile

The signed-in user's own account fields. There is no id in the path: the session names the user. Free-text fields on these endpoints (names, travel document fields, loyalty and wishlist text, companion username) refuse a null character (`\u0000`) with 422 `validation_failed` under that field.

Saving a passport or known traveler number needs `DATA_ENCRYPTION_KEY` on the server; without it the write returns 422 `validation_failed` with the message under each number field sent. A keyed replay of `PATCH /api/v1/me` or `PATCH /api/v1/me/companions/:id` still returns its stored response; a keyed replay of `POST /api/v1/me/companions` compares the stored numbers, so it needs the key too.

### GET /api/v1/me

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `UserProfile`

Returns the profile: `id`, `name`, `username`, `image`, `dateFormat`, `currency`, `distanceUnit`, `transitMode`, `walkThresholdMeters`, `defaultCoverType`, `warningThreshold`, `dangerThreshold`, `passportNumber`, `passportExpiry`, `passportNationality`, `knownTravelerNumber`, plus `loyaltyNumbers`, `wishlistDestinations` and `companions`, each in position order. It never includes a password hash, MFA secret, recovery codes or role. A session with MFA enrollment still pending returns 403 `mfa_enrollment_required`; no session returns 401 `unauthenticated`.

### GET /api/v1/me/app-role

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ isAdmin: boolean }`

Returns whether the caller is an app admin, read from the current database row on every request and sent with `Cache-Control: no-store`, so a demotion shows on the next read. A session with MFA enrollment still pending returns 403 `mfa_enrollment_required`; no session returns 401 `unauthenticated`. The flag only drives what a client shows; admin endpoints check authority themselves.

### PATCH /api/v1/me

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `200` `{ name: string | null, username: string }`

Partial edit. Body (strict, every key optional): `name` (trimmed, at most 100 characters; empty clears it), `username` (3–30 characters, letters, numbers, dots, dashes, underscores; stored lowercased), `dateFormat` (`MM/DD/YYYY` or `DD/MM/YYYY`), `currency` (3-letter ISO code), `distanceUnit` (`imperial` or `metric`), `transitMode` (`walk`, `drive`, `transit` or `null`), `walkThresholdMeters` (positive integer up to 5000, or `null`), `defaultCoverType` (`photo`, `map`, `graphic`), `passportNumber` (trimmed, at most 20), `passportExpiry` (`YYYY-MM-DD` or `null`), `passportNationality` (trimmed, at most 50), `knownTravelerNumber` (trimmed, at most 20), `warningThreshold` and `dangerThreshold` (whole numbers from 0 to 100). A blank document field (`passportNumber`, `passportNationality`, `knownTravelerNumber`) after trimming is stored as `null`. An omitted key is unchanged; an explicit `null` clears `passportNumber`, `passportExpiry`, `passportNationality`, `knownTravelerNumber`, `transitMode` and `walkThresholdMeters`. Any other key, such as `role`, returns 422 `validation_failed` and writes nothing. A failed `username` rule is reported under `fields.username` with a message naming the rule (length, or allowed characters). An empty body returns 200 with the current `name` and `username` and writes nothing.

The warning threshold must stay below the danger threshold; a sent value is checked against the stored value of the other. A passport or known traveler number is stored encrypted, and setting one on a server without `DATA_ENCRYPTION_KEY` returns 422 `validation_failed`; clearing needs no key. A username already taken returns 409 `conflict` ("That username is taken."). A real username change records one `username_changed` activity event with the previous username. Repeating a request with the same `Idempotency-Key` and body returns the original response without writing or recording activity again.

### PUT /api/v1/me/avatar

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ image: string }`

Replaces the profile photo. Multipart with one part named `file` and no other fields; up to 5 MB of JPEG, PNG or WebP. The server checks that the bytes match the declared type, then decodes the image, applies its EXIF orientation, center-crops it to a square and stores a 256x256 WebP with all metadata dropped. Answers with the URL of the stored image, also returned as `image` by `GET /api/v1/me`. The previous photo's file is removed after the change commits. A retry stores a fresh file and replaces the photo again.

A type other than JPEG, PNG or WebP, bytes that do not match the declared type, or an image that cannot be decoded returns 422 `validation_failed` with the reason under `fields.file`; a missing `file` part or any other field is 422 too. A file over 5 MB returns 413 `payload_too_large`. More than 10 uploads in a minute returns 429 `rate_limited` with `Retry-After`. Nothing is stored or changed on any of these. A file refused for its type, size or mismatched bytes does not count toward that limit; an image that passes those checks but cannot be decoded does.

### DELETE /api/v1/me/avatar

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ image: null }`

Removes the profile photo and, after the change commits, its file. Body: `{}`. Repeatable: with no photo set it still returns 200.

### POST /api/v1/me/loyalty-numbers

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `200` `LoyaltyNumber`

Adds a loyalty number to the end of the caller's list. Body (strict): `id` (a client-chosen UUID, stored lowercased), `programName` (trimmed, required, at most 100 characters) and `memberNumber` (trimmed, required, at most 50). A list holds at most 50 loyalty numbers: a new row beyond that returns 422 `validation_failed` and writes nothing. Answers with the row: `id`, `programName`, `memberNumber` and `position`. A blank or over-limit value returns 422 `validation_failed` with the message under `fields.programName` or `fields.memberNumber`, and writes nothing.

Follows the client id rules below: repeating the same `id` with the same content returns the stored row without writing; the same `id` with different content returns 409 `conflict`; an `id` owned by another user returns 404 `not_found`; the `id` of a number deleted within the last 30 days returns 409 `conflict`. Repeating a request with the same `Idempotency-Key` and body returns the original response without writing again, or 409 `conflict` if that row has since been removed or changed.

### DELETE /api/v1/me/loyalty-numbers/:id

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `204`

Removes one of the caller's own loyalty numbers and remembers its `id` for 30 days, so a late retry of the add cannot bring it back. Body: `{}`. An `id` that is absent, already deleted or owned by another user also returns 204 and changes nothing.

### POST /api/v1/me/wishlist

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `200` `WishlistDestination`

Adds a destination to the end of the caller's wishlist. Body (strict): `id` (a client-chosen UUID, stored lowercased) and `name` (trimmed, required, at most 100 characters). A wishlist holds at most 100 destinations: a new row beyond that returns 422 `validation_failed` and writes nothing. Answers with the row: `id`, `name` and `position`. A blank or over-limit `name` returns 422 `validation_failed` with the message under `fields.name`, and writes nothing. The client id, retry and replay rules are the same as for `POST /api/v1/me/loyalty-numbers`.

### DELETE /api/v1/me/wishlist/:id

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `204`

Removes one of the caller's own wishlist destinations and remembers its `id` for 30 days. Body: `{}`. An `id` that is absent, already deleted or owned by another user also returns 204 and changes nothing.

### POST /api/v1/me/companions

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `200` `{ id }`

Appends a companion at the next position. The strict JSON body requires a client-chosen UUID `id` (stored lowercased) and a trimmed `name` of 1–50 characters. Optional nullable fields are `age` (integer from 0 to 120), `passportNumber` (up to 20 characters), `passportExpiry` (valid date in `YYYY-MM-DD` format), `passportNationality` (up to 50 characters), `knownTravelerNumber` (up to 20 characters), and `username` (trimmed, at most 30 characters, the same length as an account username). Blank optional text is treated as null. A row already stored over a new limit stays readable; limits apply on write. Invalid fields return 422 `validation_failed` with field details. A new companion beyond the limit of 20 returns 422.

An existing ID with the same normalized content returns its ID even at the limit. An ID with different content or a deletion in the last 30 days returns 409 `conflict`. A foreign ID returns 404 `not_found`. Keyed replay checks the current owner and returns 409 if the companion was removed or its content changed. Replay stores only the ID as the response.

### PATCH /api/v1/me/companions/:id

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `200` `{ id }`

Accepts the same fields and validation as POST, with every field optional and the ID supplied in the path. Omitted fields keep their values, explicit null clears a nullable field, and an empty JSON object checks ownership. Missing and foreign IDs return 404, including on keyed replay. The replay response contains only the ID.

Both POST and PATCH encrypt passport and known traveler numbers on write. Saving a nonempty number without server-side field encryption configured returns 422 with a field error. Clearing either number requires no encryption key.

### DELETE /api/v1/me/companions/:id

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `204`

Accepts an empty JSON object. An owned companion is removed and its ID is recorded for 30 days in the same transaction. Missing, previously deleted, and foreign IDs also return 204. Only an actual removal records a deletion.

## Account security

Sign-in and session controls for the signed-in user's own account.

None of these endpoints accepts `Idempotency-Key`: sending one returns 400 `bad_request`, as on every endpoint that does not say **yes**. A repeat after a session-ending call is a plain 401, and a replay of a recovery-code response would have to store the plaintext codes.

**Ending the session.** The calls here that end the caller's session, and an admin [deleting their own account](#post-apiv1adminusersiddelete), delete this browser's server session and expire `arrivo_session`. They do so after the change has committed, so a failure while ending the session is logged and does not change the answer: still `200` `{ signedOut: true, redirectTo }`, with the Arrivo cookie expired for browser requests. [Sign-out](#delete-apiv1authsession) differs: it changes nothing else, so it answers 500 and leaves the browser signed in.

**Attempt budget.** Password change, account deletion, MFA confirm, recovery codes and MFA disable each keep a per-account budget of failed attempts. A request made while the budget is spent returns 429 `locked_out` with `Retry-After` seconds before anything is read. Each attempt is also counted just before its password or code is checked, so when several arrive at once, the ones that find the budget spent at that point return the same 429 and write nothing, after the steps before the check have run. A correct attempt clears the count.

### GET /api/v1/me/sessions

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` array of `{ id: string, label: string, client: "web" | "app", lastUsedAt: string, isCurrent: boolean }`

Lists the caller's live sessions, browsers and apps together, most recently used first. `label` is what the session was named at sign-in: the browser and system for a browser, the name the app sent for an app. `lastUsedAt` is an ISO 8601 timestamp. Exactly one entry has `isCurrent: true`, the session this request signs in with (its bearer token or `arrivo_session` cookie). Sessions that expired or were revoked by a sign-out everywhere are left out. A request with no session returns 401 `unauthenticated`.

### DELETE /api/v1/me/sessions

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ signedOut: true, redirectTo: string }`

Signs the user out on every device, this one included: it invalidates every session issued before the call, and the response expires the session cookie (`Set-Cookie`). `redirectTo` is `/sign-in?notice=signed-out-everywhere`; a client navigates there. Body: `{}`. A session that was already revoked (all at once or individually, by its own sign-out or another device's) or is revoked while the request runs, returns 401 `unauthenticated` and changes nothing, as does a request with no session. A live session revoking a different device keeps its own access. After a success every call with an earlier session, from any device, returns 401 `unauthenticated`, so there is nothing to repeat.

### DELETE /api/v1/me/sessions/:id

**Auth** signed in · **`Idempotency-Key`** no · **Success** `204` no body, or `200` `{ signedOut: true, redirectTo: string }`

Signs one of the caller's own sessions out, a browser or an app. `:id` is the `id` from [`GET /api/v1/me/sessions`](#get-apiv1mesessions). Signing out the session making the request also ends it: the response is `200`, a cookie session's `arrivo_session` cookie is expired (`Set-Cookie`; a bearer request gets none), and `redirectTo` is `/sign-in`; a client navigates there. Any other id of the caller's answers `204` and that session's next request returns 401 `unauthenticated`. An unknown id or another user's returns 404 `not_found` and deletes nothing, the same answer for both. The `arrivo_device` cookie and the browser's trust are untouched: the browser still skips the failed-sign-in lockout and a remembered two-factor window. Body: `{}`. An `:id` that is not a UUID returns 422 `validation_failed`. A session that was revoked, or is revoked while the request runs, returns 401 `unauthenticated` and removes nothing, as does a request with no session.

### PUT /api/v1/me/password

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ signedOut: true, redirectTo: string }`

Changes the caller's password and signs them out everywhere. Body (strict): `currentPassword` and `newPassword`, both non-empty strings within the sign-in length cap. The checks run in order, and a refusal at any step writes nothing:

1. A spent [attempt budget](#account-security) returns 429 `locked_out` with `Retry-After` seconds and the lockout message, before anything is read.
2. The password rules are read for this request. If they cannot be, 503 `password_policy_unavailable`.
3. A `newPassword` that breaks the rules returns 422 `validation_failed` with `fields.newPassword` and the rules in `policy`, and does not count against the attempt budget.
4. A wrong `currentPassword`, or an account with no password, returns 422 `validation_failed` with `fields.currentPassword`. A wrong password counts against the attempt budget; an account with no password does not.

On success the password hash is replaced, every session issued before is invalidated, every trusted browser is removed, unused password-reset and recovery links are voided, a `password_changed` activity event is recorded, and the response expires the session cookie (`Set-Cookie`). `redirectTo` is `/sign-in?notice=password-changed`; a client navigates there. A session that was already revoked, or is revoked while the request runs, returns 401 `unauthenticated` and changes nothing, as does a request with no session. A body that is missing a field or has an empty or oversized one returns 422 `validation_failed`. Neither password is logged or returned.

### POST /api/v1/me/delete

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ signedOut: true, redirectTo: string }`

Deletes the signed-in account. Requires a completed session, the current password, and one choice for every shared trip the account owns. Send an empty `choices` array if it owns no shared trips.

The strict JSON body is `{ password, choices }`. The password is a non-empty string within the sign-in limit, counted in Unicode code points. Each choice is either `{ tripId, action: "delete" }` or `{ tripId, action: "transfer", newOwnerUserId }`. The IDs are UUIDs. Use the selected collaborator's account UUID for `newOwnerUserId`. A transfer makes that account the trip's owner and manager.

Success returns 200 with `{ "signedOut": true, "redirectTo": "/sign-in" }` and expires the session cookie.

- 401 `unauthenticated` for a missing or revoked session, including one revoked individually (for example signed out from another device) while the request waited for the account lock. Nothing is deleted.
- 403 for a cross-site request or a session restricted to MFA enrollment.
- 409 `conflict` when the caller is the last completed admin, shared-trip choices are stale, or the database rolled the deletion back on a deadlock ("Your account couldn't be deleted just now. Try again."; nothing was deleted, and the same request may succeed). Only the stale conflict includes `error.stale: true`. Arrivo's profile dialog refreshes shared trips before the user retries.
- 400 `bad_request` for malformed JSON or a body that is not an object.
- 422 `validation_failed` for a failed field or a wrong, empty, or over-limit password. Password errors use `error.fields.password`.
- 429 `locked_out` with `Retry-After` when the [attempt budget](#account-security) is spent.

### GET /api/v1/me/mfa

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ enabled: boolean, enabledAt?: string, recoveryCodesRemaining: number }`

Returns whether two-factor sign-in is on for the caller, as the profile Security tab shows it. `enabledAt` (ISO 8601) is present only while `enabled` is true; `recoveryCodesRemaining` counts unused recovery codes and is 0 when it is off. It never includes the secret or any code, and is sent with `Cache-Control: no-store`. A session with MFA enrollment still pending returns 403 `mfa_enrollment_required` here (it can only call the `POST` below); no session returns 401 `unauthenticated`.

### POST /api/v1/me/mfa

**Auth** signed in, or a session limited to MFA enrollment · **`Idempotency-Key`** no · **Success** `200` `{ secret: string, qrDataUrl: string }`

Starts two-factor setup. Body: `{}`. Stores a new pending secret (replacing any earlier one) and returns it as a base32 `secret` with a `qrDataUrl` PNG data URL for an authenticator app; nothing is on until [confirm](#post-apiv1memfaconfirm). This is one of exactly three endpoints a session that still owes MFA enrollment can call, with [confirm](#post-apiv1memfaconfirm) and [sign-out](#delete-apiv1authsession); every other `/api/v1` route answers that session 403 `mfa_enrollment_required`. Refusals write nothing: a server without `DATA_ENCRYPTION_KEY`, or an account that already has two-factor on, returns 409 `conflict`; an unreadable policy returns 503 `mfa_policy_unavailable`; a revoked session returns 401 `unauthenticated`, as does a request with no session. The secret is never logged.

### POST /api/v1/me/mfa/confirm

**Auth** signed in, or a session limited to MFA enrollment · **`Idempotency-Key`** no · **Success** `200` `{ recoveryCodes: string[], signedOut: true, redirectTo: string }`

Turns two-factor on. Body (strict): `code`, the current code for the pending secret (non-empty, at most 32 characters). The checks run in order, and a refusal writes nothing:

1. A server without `DATA_ENCRYPTION_KEY` returns 409 `conflict`.
2. A spent [attempt budget](#account-security) returns 429 `locked_out` with `Retry-After` seconds, before anything is read.
3. An unreadable policy returns 503 `mfa_policy_unavailable`; a revoked session returns 401 `unauthenticated` and records no failure.
4. Two-factor already on, or no pending secret (start again), returns 409 `conflict` and records no failure.
5. A code that does not verify returns 422 `validation_failed` with `fields.code` and counts against the attempt budget.

On success the pending secret becomes the account's secret, every session that never passed a second factor is invalidated (this one included), trusted browsers are removed, unused password-reset and recovery links are voided, and ten one-time recovery codes are issued. The session ends in the same request, so the codes are returned only here, together with `redirectTo` (`/sign-in?notice=mfa-enabled`); the response expires the session cookie (`Set-Cookie`). Show the codes before navigating, and do not refresh: the next call with this session is 401 `unauthenticated`. Neither the code nor the recovery codes are logged. An `mfa_enrollment_confirmed` activity event is recorded.

### POST /api/v1/me/mfa/recovery-codes

**Auth** signed in (not a session limited to MFA enrollment) · **`Idempotency-Key`** no · **Success** `200` `{ recoveryCodes: string[] }`

Replaces the recovery codes. Body (strict): `password` (non-empty, within the sign-in length cap) and `code` (non-empty, at most 32 characters), either a current authenticator code or an unused recovery code. Not idempotent: a replay would store the plaintext codes, so `Idempotency-Key` returns 400 `bad_request`. The checks run in order, and a refusal writes nothing:

1. A spent [attempt budget](#account-security) returns 429 `locked_out` with `Retry-After` seconds, before anything is read.
2. A revoked session returns 401 `unauthenticated` and records no failure.
3. Two-factor off returns 409 `conflict` and records no failure.
4. A wrong password or code returns 422 `validation_failed` with `fields.code`, the same message either way, and counts against the attempt budget. A recovery code used as the factor is consumed only when both checks pass.

On success ten new one-time codes are returned and every earlier code stops working; unused password-reset and recovery links are voided. The session stays signed in and the session version does not change. The codes are returned only here and are not logged. A `recovery_codes_regenerated` activity event is recorded.

### POST /api/v1/me/mfa/disable

**Auth** signed in (not a session limited to MFA enrollment) · **`Idempotency-Key`** no · **Success** `200` `{ signedOut: true, redirectTo: string }`

Turns two-factor off and signs the caller out everywhere. Body (strict): `password` and `code`, as for [recovery codes](#post-apiv1memfarecovery-codes). The checks run in order, and a refusal writes nothing:

1. A spent [attempt budget](#account-security) returns 429 `locked_out` with `Retry-After` seconds, before anything is read.
2. The request queues behind any change to the instance or account policy. A missing account returns 401 `unauthenticated`; an unreadable policy returns 503 `mfa_policy_unavailable`; a policy that requires two-factor (instance-wide or for this account) returns 409 `conflict` and records no failure.
3. A revoked session returns 401 `unauthenticated`; two-factor already off returns 409 `conflict`. Neither records a failure.
4. A wrong password or code returns 422 `validation_failed` with `fields.code` and counts against the attempt budget.

On success the authenticator secret, recovery codes and trusted browsers are removed, unused password-reset and recovery links are voided, every session issued before is invalidated, and the response expires the session cookie (`Set-Cookie`). `redirectTo` is `/sign-in?notice=mfa-disabled`; a client navigates there. The next call with this session is 401 `unauthenticated`. An `mfa_turned_off` activity event is recorded.

## Trips

### POST /api/v1/trips

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `200` `Trip`

Creates a trip owned by the caller, who becomes its manager and creator. Body (strict): `id` (a client-chosen UUID, required), `name` (required), and optionally `startDate`, `endDate`, `dayIds`, `destinationName`, `destinationCountry`, `destinationCountryCode`, `destinationCenter` (`[longitude, latitude]`, used only to pick the cover), `notes`, `budgetTotal`, `budgetCurrency`, `tags` and `transitMode`. Field limits match the web trip form. `coverImageUrl` and other cover fields are rejected: the server picks the cover (see below). A missing `budgetCurrency` defaults to the account's currency, then to one derived from `Accept-Language`; an account currency this build no longer supports is skipped for the next default, never refused, while a `budgetCurrency` the request sends must be supported; a missing `transitMode` defaults to the account's, then `drive`. Dates are `YYYY-MM-DD`; a trip gets one day per date, or a single dateless Day 1 without a `startDate`. `dayIds` (optional, UUIDs, no repeats) names the days the create makes, in day order: the first id is Day 1. Send exactly one per day the dates produce, or one for a dateless trip, so a client that shows its days before the server answers can name them. A list of another length returns 422 `validation_failed`; an id held by a trip the caller cannot see returns 404 `not_found`, and one held by a visible trip, or deleted within the last 30 days, returns 409 `conflict`; either way nothing is written. A retry must send the same `dayIds` as the create, or it returns 409 `conflict`. Without `dayIds` the server mints the day ids. A range over 45 days or an `endDate` before the `startDate` returns 422 `validation_failed` and writes nothing.

Repeating the same `id` with the same content returns the current trip without writing, recording activity or touching the cover, whatever `Idempotency-Key` it carries. Content means the request body: the retry is compared with the request that created the trip (kept 30 days), so it still returns the trip after the owner edited it. A trip created before that record existed, or more than 30 days ago, is compared field by field with its current row: dates, destination, notes, budget and tags absent when not sent; currency and transit mode count only when sent, tags compare in order, and `destinationCenter` and the cover never count. The same `id` with different content returns 409 `conflict`, an `id` that belongs to a trip the caller cannot see returns 404 `not_found`, and the `id` of a trip deleted within the last 30 days returns 409 `conflict` and creates nothing; mint a new `id`. A keyed replay returns the stored response, which is the trip as it was when created, before its cover was set; a retry by `id` returns the current row, cover included. The generated cover only fills an empty cover: one chosen while it was generating is kept, and a map tile fetch that takes longer than 5 seconds leaves the trip without a cover.

**Cover.** After the trip commits, the server sets a cover the way the account's default cover type asks: a built-in graphic (always, when no destination is given), a Mapbox map tile saved to storage, or the first photo search result with its photographer credit. This runs once, when the row is first created. A failed lookup is logged and the trip keeps no cover; it never fails the create. Change it later with `PUT /api/v1/trips/:tripId/cover`.

### GET /api/v1/trips

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ trips: TripListEntry[] }`

No query fields. Returns every trip the caller owns or is a member of, ordered by start date (dateless trips first) then name. Each entry is `{ trip, todayEvents, summaryEvents }`, the shape the trips page reads, with `trip.status` (`active`, `upcoming` or `past`) computed from the server clock at read time. Trips the caller is not on never appear.

## Reservations

### GET /api/v1/trips/:tripId/reservations

**Role** viewer · **`Idempotency-Key`** no · **Success** `200` `{ reservations: Reservation[] }`

Returns reservations with their attached documents. Editors and managers also receive linked expenses; viewers do not. Nonmembers receive 404.

### POST /api/v1/trips/:tripId/reservations

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `Reservation`

Requires `id` (client UUID), `type` (`flight`, `train`, `bus`, `ferry`, `rental-car`, `lodging`, `cruise`, or `other`), and nonblank `provider`. Optional fields are `startAt`, `endAt` (ISO date-times), `startAddress`, `startLocationName`, `startLocationLat`, `startLocationLng`, `endAddress`, `endLocationName`, `endLocationLat`, `endLocationLng`, `confirmationCode`, `serviceNumber`, and `notes`. Lodging, rental cars and cruises require an end; an end requires a start and cannot precede it. Trip dates must be set. Reservation dates may widen the trip up to 45 days.

Retries using the same ID and content return the existing reservation without repeating side effects. A different payload or recently deleted ID returns 409; inaccessible resources return 404 and viewers receive 403. Invalid input returns 422. An optional `Idempotency-Key` also supports safe retries.

### GET /api/v1/reservations/:reservationId

**Role** viewer · **`Idempotency-Key`** no · **Success** `200` `Reservation`

Returns one reservation with its attached documents. Editors and managers also receive its linked expense; viewers do not. Unknown IDs and nonmembers receive 404.

### DELETE /api/v1/reservations/:reservationId

**Role** editor · **`Idempotency-Key`** no · **Success** `204`

Send `{}`. Deletes the reservation and its attached documents and expenses. Files are queued transactionally and removed after commit; documents promoted to trip scope survive. Repeating a deletion returns 204. Viewers receive 403, inaccessible reservations receive 404, and a role revoked while waiting for the trip lock is concealed as 404. Recently deleted reservation, document and expense IDs cannot be reused during the retention window.

Honors `If-Match`: a stale version keeps the row and answers 412 `version_mismatch`; a row already gone is still 204 (see [Row versions](#row-versions)).

### PATCH /api/v1/reservations/:reservationId

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `Reservation`

Partial update with the same fields and limits as the create, except `id` and `type` (neither can change). A field that is absent is left alone and `null` clears it (`""` also clears `startAt` and `endAt`); `provider` can be changed but not cleared. Clearing `startAddress` or `endAddress` also clears that side's location name, latitude and longitude. The times are checked as merged with the stored ones: an end needs a start, cannot precede it, and a lodging, rental car or cruise cannot lose its end. A date outside the trip widens it, up to 45 days. A body that changes nothing returns the reservation and writes nothing. Unknown fields and failed checks return 422 with no write; viewers receive 403 and inaccessible or unknown IDs 404.

Honors `If-Match`: a stale version is 412 `version_mismatch` and writes nothing, even for a body that would change nothing (see [Row versions](#row-versions)).

## Expenses

The web app uses these endpoints for every expense write, including the cost on a reservation row (`reservationId`) and on a place row (`eventId`).

### GET /api/v1/expenses

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ trips: Trip[], expenses: Expense[] }`

Returns what the spending page shows: the trips the caller owns or edits that overlap a date range (or have no dates), and every expense on those trips. The range selects trips, not expenses: an expense dated outside it still comes back with its trip, so a client filters by `date` itself. Trips where the caller is only a viewer are left out with their expenses. Each trip carries its row fields and `dayTotal` (omitted when it has no days), not `collaborators`, `docs`, `packingProgress` or `accessRole`. Sent with `Cache-Control: no-store`.

| Query field | Type         | Rule                                                 |
| ----------- | ------------ | ---------------------------------------------------- |
| `startDate` | `YYYY-MM-DD` | Required, a real calendar date, not after `endDate`. |
| `endDate`   | `YYYY-MM-DD` | Required, a real calendar date.                      |

- 422 `validation_failed` with `error.fields` for a missing, malformed or reversed range; nothing is read.
- A session with MFA enrollment still pending returns 403 `mfa_enrollment_required`; no session returns 401 `unauthenticated`.

### GET /api/v1/trips/:tripId/expenses

**Role** editor · **`Idempotency-Key`** no · **Success** `200` `{ expenses: Expense[] }`

Returns the trip's expenses, including converted totals. Viewers receive 403 and nonmembers 404.

### POST /api/v1/trips/:tripId/expenses

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `Expense & { conversionError?: true }`

Body (strict): `id` (client UUID, required), `category` (an expense category, required), `amount` (a number above 0, at most 50,000, at most 2 decimal places), `currency` (required), `date` (`YYYY-MM-DD`), and optionally `note` (at most 500 characters), `eventId` or `reservationId`. An expense links to at most one event or reservation, and the target must belong to this trip; both set, or a missing or foreign target, returns 422 and writes nothing.

The server converts the amount to the trip's budget currency and to the caller's profile currency. A failed rate lookup does not fail the request: the expense saves unconverted and the response carries `conversionError: true`. Converting again later is a separate step, so a retry with the same `id` returns the stored expense without the flag and without converting.

Retries with the same `id` and content return the existing expense without a duplicate row or extra activity. A different payload or an `id` deleted within the last 30 days returns 409 `conflict`; an `id` that belongs to a trip the caller cannot see returns 404. Invalid input returns 422 and viewers receive 403. An optional `Idempotency-Key` also supports safe retries and replays the original response, flag included.

### POST /api/v1/trips/:tripId/expenses/recalculate

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `{ recalculated: true }`

Send `{}`. Recalculates every expense against the trip's persisted budget currency, including native amounts at rate 1. Profile conversions are unchanged. The operation locks the trip and rechecks access; a failed lookup or write rolls back the entire operation. With no budget currency, it succeeds only when no expenses need recalculation. Viewers receive 403 and inaccessible trips receive 404.

### PATCH /api/v1/expenses/:expenseId

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `Expense & { conversionError?: true }`

Partial update with the create's fields and limits, except `id`. A field that is absent is left alone; `null` clears `note`, `eventId` or `reservationId`. `currency` is trimmed and uppercased. The merged result links to at most one event or reservation, and a new target must belong to the expense's trip; both links, or a missing or foreign target, return 422 and write nothing. Conversions are recomputed only when the amount, currency or date differs from the stored value; a note-only or link-only edit keeps the stored converted totals and does no rate lookup. A failed lookup still saves, unconverted, and the response carries `conversionError: true`. A body that changes nothing (including `{}`) writes nothing and returns the stored expense, except when the expense has no stored conversion (a failed lookup earlier): the conversion is tried again, so saving unchanged is the retry. A success stores it; another failure returns the expense with `conversionError: true` and writes nothing. Unknown fields and failed checks return 422; viewers receive 403, and unknown or inaccessible expenses, or a role revoked while waiting for the trip lock, 404.

Honors `If-Match`: a stale version is 412 `version_mismatch` and writes nothing, even for a body that would change nothing (see [Row versions](#row-versions)).

### DELETE /api/v1/expenses/:expenseId

**Role** editor · **`Idempotency-Key`** no · **Success** `204`

Send `{}`. Deletes the expense and records its ID as deleted. Repeating a deletion returns 204 with no further effect. Viewers receive 403, and inaccessible expenses or a role revoked while waiting for the trip lock 404. An expense ID deleted directly, or removed with its event (event deletion, a trip date change with `delete-events`, or removing a day with its events), cannot be reused by a create during the 30-day retention window: the create returns 409 `conflict`.

Honors `If-Match`: a stale version keeps the row and answers 412 `version_mismatch`; a row already gone is still 204 (see [Row versions](#row-versions)).

## Days

### POST /api/v1/trips/:tripId/days

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `DayRecord`

Appends a day after the trip's last day, labelled `Day N`, dated the day after the last one when the trip has dates (the trip's end date moves to it).

| Field  | Type         | Notes                                                                                                                                     |
| ------ | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `id`   | UUID         | Optional client id for retries                                                                                                            |
| `date` | `YYYY-MM-DD` | Optional. The date the client expects the day to land on. A guard, not a value: the server still picks the date and refuses on a mismatch |

Send `date` when the client shows the new day before the server answers, so two offline appends cannot land on other dates than the ones displayed. A `date` that is not the day after the last one, or any `date` on a trip without dates, returns 409 `conflict` and writes nothing. A retry with the same `id` and the same `date` returns the stored day with no write; the same `id` with a `date` other than the stored day's returns 409 `conflict`. A retry that sends the `id` alone still replays. A `date` that is not a valid calendar date returns 422 `validation_failed`.

409 when the trip has no days or its day order is inconsistent; 422 when the trip already has 45 days.

### PATCH /api/v1/days/:dayId

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `DayRecord`

| Field           | Type                    | Notes             |
| --------------- | ----------------------- | ----------------- |
| `label`         | string, ≤ 100           | Cannot be cleared |
| `subtitle`      | string ≤ 300, or `null` | `null` clears     |
| `weather`       | string ≤ 300, or `null` | `null` clears     |
| `travelSummary` | string ≤ 300, or `null` | `null` clears     |

Honors `If-Match`: a stale version is 412 `version_mismatch` and writes nothing, even for a body that would change nothing (see [Row versions](#row-versions)).

### DELETE /api/v1/days/:dayId

**Role** editor · **`Idempotency-Key`** yes · **Success** `204`

Removes the trip's last day; the trip's end date moves back to the previous day's date when it has one. The day's events, notes, checklists and event documents go with it.

| Field                | Type    | Notes                                                           |
| -------------------- | ------- | --------------------------------------------------------------- |
| `tripId`             | UUID    | Required                                                        |
| `confirmDestructive` | boolean | Required as `true` when the day has events, notes or checklists |

Optional `seenItemIds` lists up to 500 UUIDs of events, notes, and checklists seen on the day. Any current item missing from the list returns 409 `conflict` before confirming or writing. IDs already gone are accepted.

409 `conflict` when the day is not the last one or is the only one left; 409 `confirmation_required` when the day has content and `confirmDestructive` is not `true`.

Honors `If-Match`: a stale version keeps the row and answers 412 `version_mismatch`; a row already gone is still 204 (see [Row versions](#row-versions)).

### PUT /api/v1/days/:dayId/order

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `DayItemOrder`

Replaces the day's timeline order. See [Ordering](#ordering).

| Field   | Type                                                      | Notes                                                             |
| ------- | --------------------------------------------------------- | ----------------------------------------------------------------- |
| `items` | array of `{ type: "event" \| "note" \| "checklist", id }` | Every item on the day, first to last; at most 500, each once only |

## Events

### POST /api/v1/days/:dayId/events

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `TripEvent`

| Field                | Type                | Notes                                      |
| -------------------- | ------------------- | ------------------------------------------ |
| `id`                 | UUID                | Optional client id for retries             |
| `name`               | string, 1–200       | Required, not blank                        |
| `startAt`, `endAt`   | date-time, or `""`  | `""` means no time                         |
| `locationName`       | string, ≤ 200       |                                            |
| `locationAddress`    | string, ≤ 300       |                                            |
| `locationLat`        | number, −90 to 90   |                                            |
| `locationLng`        | number, −180 to 180 |                                            |
| `confirmationNumber` | string, ≤ 64        |                                            |
| `note`               | string, ≤ 5000      |                                            |
| `afterEventId`       | UUID                | Place directly after this event on the day |
| `insertAtPosition`   | integer, 0–10000    | Used when `afterEventId` is absent         |

With neither placement field, the event is appended. Fields can be omitted but not `null`. 409 when the day moved to another trip since the client loaded it.

### PATCH /api/v1/events/:eventId

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `TripEvent`

Takes the same fields and limits as the create, except `id` and the placement fields. Every field except `name` accepts `null` to clear it (`""` also clears `startAt` and `endAt`); `name` can be changed but not cleared. Events shown on the itinerary from a reservation (ids starting `linked-`) are not events and cannot be edited here.

Send `If-Match: "<version>"` (the event's `version` as you read it) to refuse the edit when the event changed since: a different stored version is 412 `version_mismatch` and nothing is written, even for a body that would change nothing. The check runs after authorization and after the `Idempotency-Key` replay lookup, so a retry of a save that already landed replays its stored response instead of failing. Without `If-Match` the edit applies as before.

### DELETE /api/v1/events/:eventId

**Role** editor · **`Idempotency-Key`** yes · **Success** `204`

| Field           | Type    | Notes                                                                                                |
| --------------- | ------- | ---------------------------------------------------------------------------------------------------- |
| `tripId`        | UUID    | Required                                                                                             |
| `keepDocuments` | boolean | `true` keeps the event's documents as trip documents; absent or `false` deletes them and their files |

With `If-Match: "<version>"`, an event whose stored version differs is kept and the answer is 412 `version_mismatch`. An event that is already gone is still 204, whatever `If-Match` says, and a replay of a keyed delete answers before the check. A deleted event id is refused for 30 days, so within that window a stale version cannot match a recreated row.

## Day notes

Notes on a day's timeline. For notes on the trip's Notes tab, see [Trip notes](#trip-notes).

### POST /api/v1/days/:dayId/notes

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `Note`

| Field              | Type             | Notes                          |
| ------------------ | ---------------- | ------------------------------ |
| `id`               | UUID             | Optional client id for retries |
| `content`          | string, ≤ 5000   | Required                       |
| `insertAtPosition` | integer, 0–10000 | Absent appends to the day      |

409 when the day moved to another trip since the client loaded it.

### PATCH /api/v1/itinerary-notes/:noteId

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `Note`

| Field     | Type           | Notes    |
| --------- | -------------- | -------- |
| `content` | string, ≤ 5000 | Required |

Honors `If-Match`: a stale version is 412 `version_mismatch` and writes nothing, even for a body that would change nothing (see [Row versions](#row-versions)).

### DELETE /api/v1/itinerary-notes/:noteId

**Role** editor · **`Idempotency-Key`** yes · **Success** `204`

Body: `{ "tripId": "<uuid>" }`.

Honors `If-Match`: a stale version keeps the row and answers 412 `version_mismatch`; a row already gone is still 204 (see [Row versions](#row-versions)).

## Checklists

### POST /api/v1/trips/:tripId/checklists

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `Checklist`

| Field       | Type                                               | Notes                                                                                        |
| ----------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `dayId`     | UUID                                               | Required; a day of this trip                                                                 |
| `position`  | integer, 0–10000                                   | Required                                                                                     |
| `id`        | UUID                                               | Optional client id for retries                                                               |
| `title`     | string, ≤ 200                                      |                                                                                              |
| `firstItem` | `{ id?: UUID, content: string }`                   | Creates the checklist with one item; `content` is trimmed, 1–300                             |
| `source`    | `{ type: "template" \| "packing-list", id: UUID }` | Copies the title and items from one of the caller's templates or a packing list on this trip |

`source` cannot be combined with `title` or `firstItem` (422 under `source`). An unknown template or packing list is 404.

### PATCH /api/v1/checklists/:checklistId

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `Checklist`

| Field   | Type                    | Notes                          |
| ------- | ----------------------- | ------------------------------ |
| `title` | string ≤ 200, or `null` | Required key; `null` clears it |

Honors `If-Match`: a stale version is 412 `version_mismatch` and writes nothing, even for a body that would change nothing (see [Row versions](#row-versions)).

### DELETE /api/v1/checklists/:checklistId

**Role** editor · **`Idempotency-Key`** yes · **Success** `204`

Body: `{ "tripId": "<uuid>" }`. The checklist's items go with it.

Honors `If-Match`: a stale version keeps the row and answers 412 `version_mismatch`; a row already gone is still 204 (see [Row versions](#row-versions)).

### POST /api/v1/checklists/:checklistId/items

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `ChecklistItem`

| Field     | Type          | Notes                               |
| --------- | ------------- | ----------------------------------- |
| `id`      | UUID          | Optional client id for retries      |
| `content` | string, 1–300 | Required; trimmed before the checks |

### PATCH /api/v1/checklist-items/:itemId

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `ChecklistItem`

| Field       | Type          | Notes                     |
| ----------- | ------------- | ------------------------- |
| `content`   | string, 1–300 | Trimmed before the checks |
| `isChecked` | boolean       |                           |

Honors `If-Match`: a stale version is 412 `version_mismatch` and writes nothing, even for a body that would change nothing (see [Row versions](#row-versions)).

### DELETE /api/v1/checklist-items/:itemId

**Role** editor · **`Idempotency-Key`** yes · **Success** `204`

Body: `{ "tripId": "<uuid>" }`.

Honors `If-Match`: a stale version keeps the row and answers 412 `version_mismatch`; a row already gone is still 204 (see [Row versions](#row-versions)).

## Packing items

### POST /api/v1/trips/:tripId/packing-items

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `PackingItem`

Editor access required. Body: `{ "id": "<uuid>", "name": "Boots", "listId": null, "isLabel": false, "labelId": null, "beforeItemId": "<uuid>" }`. `name` is trimmed and must contain 1–30 characters after trimming. A named list uses its UUID; null selects the default list. `isLabel`, `labelId`, and one of `beforeItemId` or `afterItemId` are optional. Labels cannot have a parent, and the list, section, and anchor must belong to the same trip and list. Without an anchor the item is appended. A list holds at most 1000 items and sections; adding one more returns 422 `validation_failed`. Returns the created item (200). A compatible client UUID replay returns the existing item without changing order; conflicting content returns 409. The `id` of an item or section deleted within the last 30 days (directly, or with its section) returns 409 `conflict` and creates nothing. Invalid input or scope returns 422.

### DELETE /api/v1/packing-items/:itemId/section

**Role** editor · **`Idempotency-Key`** yes · **Success** `204`

Editor access required. Body: `{ "tripId": "<uuid>", "mode": "delete-items" | "move-items-to-ungrouped" }`. Deletes the section and either deletes its items or moves them to ungrouped. Returns 204, including for a missing section after authorization. Foreign or non-section items return 404. Both endpoints support `Idempotency-Key` and recheck access on replay.

### PATCH /api/v1/packing-items/:itemId

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `PackingItem`

The item ID must be a UUID. Accepts a strict partial body with optional `name` (string, trimmed, 1–30 characters) and `isPacked` (boolean). Both fields apply to section labels as well as ordinary items. Returns the mapped item with `id`, `tripId`, `listId`, `name`, `done`, `position`, `isLabel` and `labelId`; `done` reflects `isPacked`. An empty or unchanged patch writes nothing. Repeating an absolute state does not toggle it. Invalid UUIDs, unknown fields and invalid names return validation errors. Viewers receive 403 and non-members receive 404. Keyed replay rechecks current access.

Honors `If-Match`: a stale version is 412 `version_mismatch` and writes nothing, even for a body that would change nothing (see [Row versions](#row-versions)).

### DELETE /api/v1/packing-items/:itemId

**Role** editor · **`Idempotency-Key`** yes · **Success** `204`

Body: `{ "tripId": "<uuid>" }`. An absent item still returns 204 after trip authorization; an item on another trip returns 404. Deleting a section label ungroups its child items by clearing their `labelId`; it does not delete them. Invalid UUIDs, unknown fields and invalid names return validation errors. Viewers receive 403 and non-members receive 404. Keyed replays recheck current access before returning a cached response.

Honors `If-Match`: a stale version keeps the row and answers 412 `version_mismatch`; a row already gone is still 204 (see [Row versions](#row-versions)).

### POST /api/v1/trips/:tripId/packing/pull-templates

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `{ added, skipped }`

Requires editor access. Body: `{ "templateIds": ["<uuid>"], "listId": "<uuid>" }` with at most 50 template IDs; `listId` may be omitted or null for the default list. A pull that would leave the list with more than 1000 items returns 422 `validation_failed` and adds nothing. Only templates owned by the caller are considered; missing and foreign IDs are ignored. Repeated IDs are processed once. Names are trimmed and compared case-insensitively within the destination list; duplicate items and sections count as skipped, and children map to matching sections. Returns `{ "added": 0, "skipped": 0 }` counts. An invalid list returns a validation error; inaccessible trips follow the standard 403/404 rules. An `Idempotency-Key` replays the original result after access is rechecked and does not repeat writes or effects; a fresh repeat counts existing names as skipped.

### PUT /api/v1/trips/:tripId/packing/order

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `{ listId, items }`

Replaces the complete order of one packing list. Body: `{ "listId": "<uuid>" | null, "items": [{ "id": "<uuid>", "labelId": "<uuid>" | null }] }`. `listId: null` is the default list. `items` must name every item and section label the list holds right now, each once, at most 1000; the position is the array index, and `labelId` places an item in a section (a label row of the same list) or ungroups it with `null`. Section labels themselves are listed with `labelId: null`. Unknown fields are rejected.

The response echoes the saved `listId` and `items`, so clients need no refetch. A list already stored in that order and grouping writes nothing and records no activity.

A stale, partial, extra or foreign list (an `id` that is not currently in that list of this trip) returns 409 `conflict` and writes nothing, so the client reloads instead of overwriting another editor's change. A `labelId` that is not a section of the same list, or a label given a `labelId`, returns 422 `validation_failed`. Invalid UUIDs, duplicate ids, a missing `listId`, oversize lists and unknown fields also return 422. Viewers receive 403 and non-members receive 404. Keyed replays recheck current access before returning a cached response.

## Packing lists

Named packing lists on a trip. The default list is not a row and has no endpoint.

### POST /api/v1/trips/:tripId/packing-lists

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `TripPackingList`

Body: `{ "id": "<uuid>", "name": "Carry-on" }`. `name` is trimmed and must contain 1–30 characters after trimming. The list is appended after the last list of the trip. Repeating the same `id` with the same trip and name returns the existing list without writing, recording activity or publishing an event, even after the list was renamed (the retry is compared with the request that created it, kept 30 days; an older list is compared with its current name); the same `id` with another name or trip returns 409 `conflict`, as does the `id` of a list deleted within the last 30 days. A blank or over-length name returns 422. Viewers receive 403 and non-members receive 404. Keyed replays recheck current access.

### PATCH /api/v1/packing-lists/:listId

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `TripPackingList`

Body: `{ "tripId": "<uuid>", "name": "Checked bag" }`, with the same name rules as create. An unchanged name writes nothing. A missing list, or a list on another trip, returns 404. Viewers receive 403 and non-members receive 404.

Honors `If-Match`: a stale version is 412 `version_mismatch` and writes nothing, even for a body that would change nothing (see [Row versions](#row-versions)).

### DELETE /api/v1/packing-lists/:listId

**Role** editor · **`Idempotency-Key`** yes · **Success** `204`

Body: `{ "tripId": "<uuid>" }`. Deletes the list and every item and section in it; other lists and the default list are untouched. An absent list still returns 204 after trip authorization; a list on another trip returns 404. Viewers receive 403 and non-members receive 404.

Honors `If-Match`: a stale version keeps the row and answers 412 `version_mismatch`; a row already gone is still 204 (see [Row versions](#row-versions)).

## Packing templates

### POST /api/v1/packing-templates

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `200` `PackingTemplate`

Creates a packing template owned by the caller. Body (strict): `id` (a client-chosen UUID, required) and `name` (required, trimmed, at most 30 characters). A blank or over-limit name returns 422 `validation_failed` and writes nothing.

Repeating the same `id` with the same name returns the current template without writing, whatever `Idempotency-Key` it carries. The same `id` with a different name returns 409 `conflict`; an `id` that belongs to another user's template returns 404 `not_found` and reveals nothing about it. A keyed replay returns the stored response only while the template remains owned by the caller; after deletion it returns 404. The `id` of a template deleted within the last 30 days returns 409 `conflict` and is not recreated; mint a new `id`.

### GET /api/v1/packing-templates

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ templates: PackingTemplate[] }`

No query fields. Returns only the caller's templates, ordered by name (case-insensitive), then creation time.

### GET /api/v1/packing-templates/:templateId

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ template: PackingTemplate, items: PackingTemplateItem[] }`

Returns the caller's template and its items in order. Missing or foreign templates return 404.

### PATCH /api/v1/packing-templates/:templateId

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `200` `PackingTemplate`

Body: `{ "name": "Beach" }`, with the same name rules as create. Missing or foreign templates return 404. A keyed replay after deletion returns 404.

### DELETE /api/v1/packing-templates/:templateId

**Auth** signed in · **`Idempotency-Key`** no · **Success** `204`

Body: `{}`. Deletes the caller's template and its items. Missing and foreign templates also return 204. The template's `id` and its items' ids are remembered for 30 days, so a create that reuses one returns 409 instead of bringing it back.

### PUT /api/v1/packing-templates/:templateId/order

The requested item sequence is stored as flat positions, including interleaved sections and items. The editor groups items under their `labelId` heading and sorts headings and each group by position, followed by ungrouped items; its display can therefore differ from the flat API sequence.

**`Idempotency-Key`** yes

Replaces the complete template order and section assignments. Send `{ "items": [{ "id": "uuid", "labelId": null }], "expectedItems": [{ "id": "uuid", "position": 0, "labelId": null }] }`; array indices determine desired positions. `expectedItems` must match the last confirmed positions and sections exactly, including gaps and ties. A changed snapshot returns 409 `conflict`. Every stored item and section must appear exactly once, and each array holds at most 1000 entries (422 above that). Missing, extra, or foreign item IDs return 409 `conflict`; duplicate IDs or invalid section assignments return 422. Unknown or foreign templates return 404. Supports `Idempotency-Key`. See [Ordering](#ordering).

### POST /api/v1/packing-templates/:templateId/items

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `200` `PackingTemplateItem`

Adds an item or section to a template the caller owns; a template holds at most 1000 items and sections, and one more returns 422 `validation_failed`. Body (strict): `id` (a client-chosen UUID, required), `text` (required, trimmed, 1-30 characters), and optional `isLabel`, `labelId` and one of `beforeItemId` or `afterItemId`. Without an anchor the item goes last; an anchor inserts it directly before or after that item in the flat order and shifts later items down. The anchor may belong to a different section from the requested `labelId`; membership follows `labelId`. `labelId` must be a section of the same template, and sections cannot have a parent. Returns the created item. Repeating the same `id` with the same content returns the current item without writing, whatever `Idempotency-Key` it carries; the same `id` with different content returns 409 `conflict`. The `id` of an item or section deleted within the last 30 days returns 409 and is not recreated. A missing or foreign template, or an `id` that belongs to another user's template, returns 404 `not_found`. A `labelId` or anchor that is not in this template returns 422 `validation_failed` and writes nothing.

### PATCH /api/v1/packing-template-items/:itemId

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `200` `PackingTemplateItem`

Body (strict): `{ "text": "Cap" }`, trimmed, 1-30 characters. Applies to items and sections. A missing item or one in another user's template returns 404.

### DELETE /api/v1/packing-template-items/:itemId

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `204`

Body: `{}`. Deletes the item and remembers its id for 30 days. A missing item, and an item in another user's template, also return 204 and write nothing. Deleting a section this way leaves its items in place, ungrouped; use the section endpoint to choose.

### DELETE /api/v1/packing-template-items/:itemId/section

**Auth** signed in · **`Idempotency-Key`** yes · **Success** `204`

Body: `{ "mode": "delete-items" | "move-items-to-ungrouped" }`. Removes the section and either deletes its items or moves them to ungrouped. The removed ids cannot be recreated for 30 days. An item that is not a section returns 404; a missing section, and one in another user's template, return 204 and write nothing.

### POST /api/v1/packing-lists/:listId/template

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `PackingTemplate`

Saves one packing list as a template owned by the caller. Body (strict): `tripId` (the list's trip, required), `id` (a client-chosen UUID for the template, required) and `name` (required, trimmed, at most 30 characters). Only that list's items are copied, in order, with each item's section link rebuilt inside the template and every item unchecked. Items of other lists, the default list and other trips are never copied; the list itself is unchanged.

A blank or over-limit name returns 422 `validation_failed`, as does a list with no items or with more than 1000; nothing is written. A caller below editor gets 403 `forbidden` (404 `not_found` with no access to the trip); a list that does not exist or is in another trip returns 404 `not_found`. Repeating the same `id` with the same name returns the current template without a second copy, whatever `Idempotency-Key` it carries. The same `id` with a different name returns 409 `conflict`; an `id` that belongs to another user's template returns 404 `not_found`. A keyed replay rechecks trip access and template ownership; after template deletion it returns 404. The `id` of a template deleted within the last 30 days returns 409 `conflict` and is not recreated.

## Trip notes

Notes on the trip's Notes tab.

### POST /api/v1/trips/:tripId/notes

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `TripNote`

Adds the note at the top of the list.

| Field   | Type            | Notes                          |
| ------- | --------------- | ------------------------------ |
| `id`    | UUID            | Optional client id for retries |
| `title` | string, ≤ 200   |                                |
| `body`  | string, ≤ 10000 |                                |

At least one of `title` and `body` must have non-blank text. A blank field is stored as no value.

### PATCH /api/v1/notes/:noteId

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `TripNote`

| Field   | Type                      | Notes                  |
| ------- | ------------------------- | ---------------------- |
| `title` | string ≤ 200, or `null`   | `null` or blank clears |
| `body`  | string ≤ 10000, or `null` | `null` or blank clears |

Send at least one of the two.

Honors `If-Match`: a stale version is 412 `version_mismatch` and writes nothing, even for a body that would change nothing (see [Row versions](#row-versions)).

### DELETE /api/v1/notes/:noteId

**Role** editor · **`Idempotency-Key`** yes · **Success** `204`

Body: `{ "tripId": "<uuid>" }`.

Honors `If-Match`: a stale version keeps the row and answers 412 `version_mismatch`; a row already gone is still 204 (see [Row versions](#row-versions)).

### PUT /api/v1/trips/:tripId/notes/order

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `TripNoteOrder`

Replaces the order of the trip's notes. See [Ordering](#ordering).

| Field     | Type          | Notes                                                              |
| --------- | ------------- | ------------------------------------------------------------------ |
| `noteIds` | array of UUID | Every note on the trip, first to last; at most 500, each once only |

## Documents

A document belongs to exactly one scope: the trip, one event or one reservation.

Uploads are `multipart/form-data` with exactly one file part named `file` and the optional string field `id`. Any other field, a repeated field or a second file is 400 `bad_request`; no file is 422 under `file`. Files up to 25 MB, of type PDF, JPEG, PNG, WebP, HEIC or HEIF; the server checks the content, not only the declared type, and a refused file is 422 under `file`. A larger body is 413 `payload_too_large`, refused from `Content-Length` before it is read.

Retrying an upload: keep one client `id` per chosen file. The same id with the same file (same name, kind and size) returns the stored document without storing the file twice; see [Client ids and retries](#client-ids-and-retries).

### POST /api/v1/trips/:tripId/documents

**Role** editor · **`Idempotency-Key`** no · **Success** `200` `Document`

Uploads a trip-scope document.

### POST /api/v1/events/:eventId/documents

**Role** editor · **`Idempotency-Key`** no · **Success** `200` `Document`

Uploads a document attached to the event. Reservation-linked itinerary entries (`linked-` ids) are refused; attach to the reservation instead.

### POST /api/v1/reservations/:reservationId/documents

**Role** editor · **`Idempotency-Key`** no · **Success** `200` `Document`

Uploads a document attached to the reservation.

### PATCH /api/v1/documents/:documentId

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `Document`

Renames a document or moves it to another scope in the same trip.

| Field           | Type           | Notes                                                     |
| --------------- | -------------- | --------------------------------------------------------- |
| `name`          | string, 1–200  | Not blank                                                 |
| `eventId`       | UUID or `null` | Attach to this event; `null` moves it to trip scope       |
| `reservationId` | UUID or `null` | Attach to this reservation; `null` moves it to trip scope |

Send at most one of `eventId` and `reservationId` (both, even both `null`, is 422). Setting one clears the other link. A target in another trip is 404.

Honors `If-Match`: a stale version is 412 `version_mismatch` and writes nothing, even for a body that would change nothing (see [Row versions](#row-versions)).

### DELETE /api/v1/documents/:documentId

**Role** editor · **`Idempotency-Key`** yes · **Success** `204`

Body: `{ "tripId": "<uuid>" }`. The stored file is removed after the delete commits.

Honors `If-Match`: a stale version keeps the row and answers 412 `version_mismatch`; a row already gone is still 204 (see [Row versions](#row-versions)).

## Trip cover

### PUT /api/v1/trips/:tripId/cover

**Role** editor · **`Idempotency-Key`** yes · **Success** `204`

Sets the cover to an image URL, typically a result from [cover image search](#get-apiv1cover-images).

| Field                  | Type                                  | Notes                                                                                                                                     |
| ---------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `coverImageUrl`        | string                                | Required. An `http(s)` URL, a built-in graphic, a [map cover](#get-apiv1mapsstatic), or this trip's own uploaded cover                    |
| `coverPhotographer`    | string 1–200, or `null`               | Attribution; trimmed                                                                                                                      |
| `coverPhotographerUrl` | `http(s)` URL, or `null`              | Attribution link                                                                                                                          |
| `coverDownloadUrl`     | the result's `downloadUrl`, or `null` | Send it with a searched photo: the server reports the pick to Unsplash after saving. Only `https://api.unsplash.com/photos/<id>/download` |

A map cover is the relative path `/api/v1/maps/static?lat=<lat>&lng=<lng>`, with those two query fields and no others, both in range. The earlier `/api/mapbox/static` path is 422; a trip still stored with it reads back with the new path.

### POST /api/v1/trips/:tripId/cover/image

**Role** editor · **`Idempotency-Key`** no · **Success** `204`

Uploads a custom cover and clears the attribution. Multipart with one part named `file` and optional UUID `id`; up to 12 MB of JPEG, PNG, WebP, HEIC, HEIF, GIF or AVIF. A retry with the same client ID and trip within the retention window returns 204 without storing another file. Reusing an ID on another trip returns 409 `conflict`. Omitting the ID preserves the existing fresh-upload behavior.

### DELETE /api/v1/trips/:tripId/cover

**Role** editor · **`Idempotency-Key`** yes · **Success** `204`

Removes the cover. Body: `{}`.

## Cover images

Search helpers for the cover picker. Any signed-in user can call them; they do not touch a trip.

### GET /api/v1/cover-images

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ images: CoverImageSearchResult[] }`

Searches Unsplash.

| Query     | Type          | Notes             |
| --------- | ------------- | ----------------- |
| `query`   | string, 1–200 | Required; trimmed |
| `page`    | integer, 1–50 | Default 1         |
| `perPage` | integer, 1–30 | Default 19        |

500 when the server has no `UNSPLASH_ACCESS_KEY` or Unsplash fails.

### GET /api/v1/cover-images/destination

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ center: [longitude, latitude] | null }`

Geocodes a destination name, for a map cover. `center` is `null` when nothing matches, the lookup fails, or the server has no Mapbox token.

| Query  | Type          | Notes             |
| ------ | ------------- | ----------------- |
| `name` | string, 1–200 | Required; trimmed |

## Locations

Place search for destination and address fields. Any signed-in user can call them; they do not touch a trip. Search for suggestions, then retrieve the one picked, sending the same `sessionToken` on both (Mapbox bills them as one session) and a new one for the next search.

### GET /api/v1/locations/search

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ suggestions }`, at most 5

Searches Mapbox. `suggestions` is `LocationSuggestion[]` for `mode=destination`, which returns only places, localities, neighbourhoods, regions and countries, and `LocationLookupSuggestion[]` for `mode=address`, which is not filtered by type.

| Query          | Type                       | Notes             |
| -------------- | -------------------------- | ----------------- |
| `query`        | string, 1–256              | Required; trimmed |
| `mode`         | `destination` or `address` | Required          |
| `sessionToken` | string, 1–255              | Required; trimmed |

500 when the server has no `MAPBOX_ACCESS_TOKEN` or Mapbox fails or takes over 10 seconds.

### GET /api/v1/locations/retrieve

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ location: RetrievedLocation }`

Returns the details and coordinates of a suggestion.

| Query          | Type           | Notes                              |
| -------------- | -------------- | ---------------------------------- |
| `mapboxId`     | string, 1–2048 | Required; trimmed; from the search |
| `sessionToken` | string, 1–255  | Required; trimmed                  |

500 when the server has no `MAPBOX_ACCESS_TOKEN`, Mapbox fails or takes over 10 seconds, or it returns no location with valid coordinates.

## Maps

### GET /api/v1/maps/static

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` image bytes with `Cache-Control: private, max-age=3600`

Streams a 600x400 (@2x) outdoor map tile centred on a point, fetched from Mapbox with the server's token. It is the image behind a map cover. `Content-Type` is Mapbox's, or `image/jpeg` when it sends none.

| Query | Type             | Notes    |
| ----- | ---------------- | -------- |
| `lat` | number, -90–90   | Required |
| `lng` | number, -180–180 | Required |

An `<img>` loads this URL and cannot send custom headers, so it differs from the other endpoints:

- No `X-Arrivo-Client` or same-origin check. The session cookie is still required.
- A success is privately cacheable for an hour. Failures are the usual envelope with `no-store`.
- The request [deadline](#deadlines) does not apply: there is no 503 `deadline_exceeded`. Instead, Mapbox has 10 seconds to send its response headers, or the answer is 502 `upstream_error`. The image that follows has no time limit, and the Mapbox fetch is aborted when the client disconnects.
- Other query fields are ignored, and the first value of a repeated `lat` or `lng` is used.

A signed-in request spends the `api` bucket. It spends `mapboxStatic` only once it has passed that limit and carries no `Idempotency-Key`, and does so before the coordinates are checked, so refused coordinates still count. 400 `bad_request` for an `Idempotency-Key` header. 422 `validation_failed` names `lat` or `lng`. 500 `server_error` when the server has no `MAPBOX_ACCESS_TOKEN`. 502 `upstream_error` ("Could not load map tile.") when Mapbox cannot be reached, does not answer in time, refuses the request or returns nothing.

## Routing

The three routing queries share the `mapboxRouting` [budget](#rate-limits), which is charged per provider lookup, not per request. Each Mapbox Directions call costs one token, whether or not it succeeds. A cached route, a `transit` lookup, a server with no Mapbox token and a lookup shared with an identical one already in flight cost nothing.

A request that arrives with the budget already spent is 429 `rate_limited` with `Retry-After` in seconds, even if every route it needs is cached. If the budget runs out partway through a request, each remaining lookup is unavailable and the response is still 200. A request sharing an in-flight lookup also shares its outcome, including that refusal.

### POST /api/v1/trips/:tripId/routing/distance

**Role** viewer · **`Idempotency-Key`** no · **Success** `200` `RouteResult` with `Cache-Control: no-store`

Returns the travel distance and time from one point to another, for example from the traveler's location to their next event. The trip only authorizes the query: the coordinates are the posted ones and are not matched to its events.

| Body field    | Type                          | Notes                                               |
| ------------- | ----------------------------- | --------------------------------------------------- |
| `origin`      | `{ lat, lng }`                | Required; finite numbers. Ranges are not validated. |
| `destination` | `{ lat, lng }`                | Required; finite numbers. Ranges are not validated. |
| `transitMode` | `drive`, `walk`, or `transit` | Required                                            |

`origin` is rounded to 4 decimal places (about 11 m) before the cache lookup and the provider call. Origins that round to the same value share a route, so GPS jitter within that cell causes no new lookups. `destination` is not rounded this way.

Returns `{ status: "ready", distanceMeters, durationSeconds }`. A cached route is reused for 24 hours. Each Mapbox Directions call costs one `mapboxRouting` token. Returns `{ status: "unavailable" }`, not an error, when there is no fresh cached route and the provider cannot supply one or the budget has [run out](#routing). Mapbox has no transit profile, so a `transit` lookup with no fresh cached route is `unavailable`.

400 `bad_request` for malformed JSON, a body that is not an object or any idempotency header. 422 `validation_failed` for an invalid body field or an unknown top-level field. Only unknown top-level fields are rejected; extra keys inside `origin` and `destination` are ignored. 404 `not_found` when the trip does not exist or is inaccessible. A malformed path `tripId` returns 422 `validation_failed`. 429 `rate_limited` includes `Retry-After` in seconds.

### POST /api/v1/trips/:tripId/routing/day-summary

**Role** viewer · **`Idempotency-Key`** no · **Success** `200` `DayRouteSummary` with `Cache-Control: no-store`

Summarizes the routes between located events in timeline order. The query uses posted event coordinates and positions and verifies that every event ID belongs to the trip.

| Body field            | Type                          | Notes                                                                                                                                                                                 |
| --------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `events`              | `TripEvent[]`, 0–100 items    | Required. Each event has a UUID `id`, string `name` and numeric `position`. Include numeric `locationLat` and `locationLng` for located events. Additional event fields are retained. |
| `transitMode`         | `drive`, `walk`, or `transit` | Required                                                                                                                                                                              |
| `walkThresholdMeters` | number or `null`              | Optional. Omission defaults to `null`. Zero is allowed.                                                                                                                               |

Returns `{ status: "ready", totalDistanceMeters, totalDurationSeconds, hopCount }`, with totals for the routed hops. Returns `{ status: "unavailable" }` when fewer than two events have coordinates or no hop can be routed.

Each Mapbox Directions call costs one `mapboxRouting` token, so a hop that also needs a walking route can cost two. Hops left when the budget [runs out](#routing) are not routed and are missing from the totals and `hopCount`; which hops those are is not guaranteed.

400 `bad_request` for malformed JSON, a body that is not an object or any idempotency header. 422 `validation_failed` for invalid body fields (including event UUIDs), too many events or an unknown top-level field. 404 `not_found` when the trip is inaccessible or any event does not belong to it. A malformed path `tripId` returns 422 `validation_failed`. 429 `rate_limited` includes `Retry-After` in seconds.

### POST /api/v1/trips/:tripId/routing/conflicts

**Role** viewer · **`Idempotency-Key`** no · **Success** `200` `ScheduleConflict[]` with `Cache-Control: no-store`

Finds connections with too little travel time. It takes the events that have coordinates, `startAt` and `endAt`, sorts them by their posted `position` (ascending), and compares each consecutive pair; other events are skipped. A connection conflicts when the travel time plus a 10-minute buffer is longer than the gap between the first event's `endAt` and the next one's `startAt`. The query uses posted event data and verifies that every event ID belongs to the trip.

The body and its limits are those of the [day summary](#post-apiv1tripstripidroutingday-summary). Send each event's `startAt` and `endAt` as ISO 8601 date-time strings with an offset (`Z` or `±HH:mm`). They are not validated: a connection whose `endAt` or next `startAt` cannot be parsed reports no conflict.

Each hop is first routed in `transitMode`. It is timed as a walk instead only when both its straight-line distance and that route's distance are under `walkThresholdMeters`. A hop reports no conflict when the `transitMode` route, or the walking route it needs, cannot be fetched.

Each Mapbox Directions call, the walking one included, costs one `mapboxRouting` token. A hop left unrouted because the budget [ran out](#routing) reports no conflict.

| Response field        | Type   | Notes                                                              |
| --------------------- | ------ | ------------------------------------------------------------------ |
| `eventIndex`          | number | 0-based index of the later event among the timed, located events   |
| `previousEventId`     | string | The event the connection leaves                                    |
| `currentEventId`      | string | The event it cannot reach in time                                  |
| `travelTimeSeconds`   | number | Routed travel time, without the buffer                             |
| `scheduledGapSeconds` | number | Time between the two events; negative when their schedules overlap |

Returns `[]` when nothing conflicts or fewer than two events have coordinates and both times. A hop the provider cannot route reports no conflict, so `[]` is also the answer when no hop can be routed.

400 `bad_request` for malformed JSON, a body that is not an object or any idempotency header. 422 `validation_failed` for invalid body fields (including event UUIDs), too many events or an unknown top-level field. 404 `not_found` when the trip is inaccessible or any event does not belong to it. A malformed path `tripId` returns 422 `validation_failed`. 429 `rate_limited` includes `Retry-After` in seconds.

## Sharing

### GET /api/v1/trips/:tripId/collaborators

**Role:** manager. **`Idempotency-Key`**: no.

No query fields. Returns `{ collaborators, currentCollaboratorId, invitations }` using existing collaborator and invitation shapes. Invitations include pending (including expired pending) and declined rows. Nonmembers receive 404; viewers and editors receive 403.

Response fields:

| Field                   | JSON type                 | Presence and nullability                                                                  |
| ----------------------- | ------------------------- | ----------------------------------------------------------------------------------------- |
| `collaborators`         | collaborator object array | Always present; empty array allowed.                                                      |
| `currentCollaboratorId` | UUID string or `null`     | Always present; caller's collaborator row ID, or `null` when no matching row is returned. |
| `invitations`           | invitation object array   | Always present; empty array allowed.                                                      |

Each collaborator object contains the mapped fields below. Optional fields are omitted when unavailable; they are never returned as `null`.

| Field       | JSON type                              | Presence                                                         |
| ----------- | -------------------------------------- | ---------------------------------------------------------------- |
| `id`        | UUID string                            | Always present in this endpoint.                                 |
| `name`      | string                                 | Always present; display name stored on membership.               |
| `initials`  | string                                 | Always present.                                                  |
| `role`      | `"viewer"`, `"editor"`, or `"manager"` | Always present.                                                  |
| `isCreator` | boolean                                | Always present in this endpoint.                                 |
| `username`  | string                                 | Optional; omitted after the linked account is deleted.           |
| `image`     | string                                 | Optional; profile image URL, omitted without a photo or account. |
| `tintBg`    | string                                 | Optional; stored background color token.                         |
| `tintFg`    | string                                 | Optional; stored foreground color token.                         |

Each invitation object contains these fields. This read returns only `pending` and `declined` statuses; expired pending invitations still have `status: "pending"` and an `expiresAt` in the past.

| Field             | JSON type                              | Presence and nullability                               |
| ----------------- | -------------------------------------- | ------------------------------------------------------ |
| `id`              | UUID string                            | Always present; never null.                            |
| `tripId`          | UUID string                            | Always present; never null.                            |
| `inviteeUsername` | string                                 | Always present; never null.                            |
| `role`            | `"viewer"`, `"editor"`, or `"manager"` | Always present; never null.                            |
| `status`          | `"pending"` or `"declined"`            | Always present; never null.                            |
| `expiresAt`       | ISO 8601 date-time string              | Always present; never null.                            |
| `invitedBy`       | UUID string                            | Always present; inviter account ID, never null.        |
| `createdAt`       | ISO 8601 date-time string              | Optional; omitted when database creation time is null. |

### PATCH /api/v1/trips/:tripId/collaborators

**Role:** manager. **`Idempotency-Key`**: yes.

Applies a batch of contributor role changes and removals all-or-nothing in one transaction. Returns `200` `{ status: "success" }`. An empty `changes` array is a no-op that also returns `200` and publishes nothing.

Body: `{ changes: Change[] }`, at most 50 changes, each naming a different `collaboratorId`.

| Change field     | JSON type                              | Notes                                                                         |
| ---------------- | -------------------------------------- | ----------------------------------------------------------------------------- |
| `type`           | `"role"` or `"remove"`                 | Required.                                                                     |
| `collaboratorId` | UUID string                            | Required; collaborator row ID from the GET above. Must appear once per batch. |
| `fromRole`       | `"viewer"`, `"editor"`, or `"manager"` | Required for `"role"`; the role the client saw. Not allowed on `"remove"`.    |
| `toRole`         | `"viewer"`, `"editor"`, or `"manager"` | Required for `"role"`; the new role. Not allowed on `"remove"`.               |

Errors, with no change applied in any case:

| Status | Code                | When                                                                                                                                                                                                                   |
| ------ | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 422    | `validation_failed` | More than 50 changes, a repeated `collaboratorId`, an unknown field, type or role, a malformed UUID, or a change targeting the trip creator or the caller.                                                             |
| 409    | `conflict`          | Stale batch: a `fromRole` no longer matches, a target left the trip (or belongs to another), or the trip was deleted. Reload the collaborators and stage again. Also a reused `Idempotency-Key` with a different body. |
| 403    | `forbidden`         | Caller is an editor or viewer, including a manager demoted while the request waited for the trip lock.                                                                                                                 |
| 404    | `not_found`         | Caller is not on the trip.                                                                                                                                                                                             |
| 503    | `deadline_exceeded` | The request deadline passed; writes and the saved replay roll back together.                                                                                                                                           |

The trip row is locked, then manager authority is rechecked, then any saved `Idempotency-Key` response is read, all in one transaction, so a demoted manager never sees a saved response. A retry with the same key and body returns the saved `{ status: "success" }` without applying changes or publishing events again. After commit, each removed user receives a membership-removed event on their personal channel and loses their trip-channel subscriptions, each re-roled user receives a membership-changed event, and the trip channel receives one membership-changed event. Rolled-back and replayed requests publish nothing. Batches record no activity. No schema migration or new configuration is required.

### GET /api/v1/users/invitable

**Role:** manager on query `tripId` (required UUID). **`Idempotency-Key`**: no.

Returns `{ users: [{ id, username }], hasOtherUsers }`. Users are sorted by case-insensitive username. Excludes caller, accounts without passwords, existing collaborators, and all pending invitations including expired ones. `hasOtherUsers` reports whether any other account exists, independently of picker eligibility.

### POST /api/v1/trips/:tripId/invitations

**Role:** manager. **`Idempotency-Key`**: yes.

Body: `{ id?: UUID, username: string, role?: "viewer" | "editor" | "manager" }`. Usernames are trimmed, lowercased and validated against account username rules; role defaults to viewer. Returns `{ status: "invited" }`, `{ status: "resent" }`, or typed domain rejection `{ status: "error", message, errorCode }` (`no-account`, `self-invite`, `already-collaborator`, `invite-conflict`). Malformed fields receive 422. Insufficient membership receives 403; nonmembership receives 404. Manager authority is rechecked under user-before-trip locks before reading any saved response.

A new intent against an existing pending invitation preserves its row ID and refreshes role and expiry (72 hours), including when pending expiry has passed. Declined rows are replaced; rescinded rows remain retired. Successful writes publish invitee dashboard and trip membership events only after commit. Fresh creates record invitation activity once; resends and retries do not duplicate creation activity.

UUID intent evidence and keyed responses commit atomically with invitation changes and share existing 30-day replay-storage retention. The fingerprint includes validated UUID, normalized username, role, method and concrete trip path. Evidence remembers the actual pending row ID when a fresh UUID aliases an existing pending invitation. Exact UUID retries while that row remains pending return saved success without refreshing expiry, changing role, recording activity or publishing events, even with an independent header key or no header. Changed recipient, trip, role or actor conflicts with 409; foreign inaccessible trips remain concealed as 404.

After rescind, dismissal, acceptance or decline, the same header key still returns saved success within retention after current manager authorization. A new key or absent header reusing that retired UUID receives 409 and cannot revive it, even if its row was deleted or replaced. A fresh intent must use a fresh UUID. Clients retain UUID on an uncertain network/timeout retry and replace it when trip, recipient or role changes or after successful completion. Without UUID or header, repeated requests are independent resend intents. After retention expires, replay protection is no longer guaranteed: send a fresh UUID for fresh intent. No schema migration or new configuration is required.

### GET /api/v1/invitations

**Auth** signed in · **`Idempotency-Key`** no · **Success** `200` `{ invitations: PendingInvitation[] }`

Returns the caller's own pending invitations that have not expired, as the trips page lists them. Each is `{ id: string, tripId: string, tripName: string, inviterName: string, inviterUsername: string, role: "viewer" | "editor" | "manager", expiresAt: string }` (`expiresAt` is ISO 8601; `inviterName` falls back to the inviter's username). Other users' invitations, and accepted, declined, rescinded or expired ones, are never included. No query fields; the list is empty when nothing is pending. Sent with `Cache-Control: no-store`. A session with MFA enrollment still pending returns 403 `mfa_enrollment_required`; no session returns 401 `unauthenticated`. Use the id with the accept, decline or dismiss endpoints below.

### POST /api/v1/invitations/:invitationId/accept

**Role:** the invited account (no trip membership needed). **`Idempotency-Key`**: yes.

Empty body (`{}`). Returns `{ status: "accepted", tripId }` and adds the caller to the trip as a collaborator with the invited role. An invitation addressed to another account, or one that does not exist, receives 404 `not_found` and changes nothing; the two cases are indistinguishable. A rescinded, accepted or declined invitation receives 409 `conflict` with the reason as `message` ("This invitation was rescinded by the trip owner." or "This invitation is no longer pending."); an expired one receives 409 "This invitation has expired.", judged on the database clock. A deleted account or trip receives 404.

The caller's account and the trip are locked, user before trip, and the invitation is rechecked as addressed to the caller before any saved response is read. Accepting records invitation activity and publishes trip and invitee membership events and the invitee's invitation-badge event only after commit; a keyed retry returns the saved result without a second membership write, activity or events. The fingerprint includes method and concrete path, so a key reused on another invitation or on decline conflicts with 409. A keyed retry after a manager dismisses the accepted row receives 404, because the caller no longer has a row addressed to them.

### POST /api/v1/invitations/:invitationId/decline

**Role:** the invited account (no trip membership needed). **`Idempotency-Key`**: yes.

Empty body (`{}`). Returns `{ status: "declined" }`. Authorization, 404 and 409 behavior, locking, replay and the after-commit events match accept, except that declining records no activity and creates no membership.

### POST /api/v1/invitations/:invitationId/resend

**Role:** manager of the supplied trip. **`Idempotency-Key`**: yes.

Body: `{ "tripId": "<uuid>" }`. Refreshes a pending invitation's expiry to 72 hours from now, including an expired pending invitation. Returns `{ "status": "success", "expiresAt": "<ISO 8601>" }`.

### POST /api/v1/invitations/:invitationId/dismiss

**Role:** manager of the supplied trip. **`Idempotency-Key`**: yes.

Body: `{ "tripId": "<uuid>" }`. Deletes a non-pending invitation and returns `{ "status": "success" }`.

### DELETE /api/v1/trips/:tripId/invitations/:invitationId

**Role:** manager. **`Idempotency-Key`**: yes.

Body: `{}`. Rescinds a pending invitation and returns `{ "status": "success" }`.

These operations return 404 for unknown or other-trip invitations and 409 for a conflicting invitation state. Nonmembers receive 404 and editors and viewers receive 403. Current manager authorization is checked before replay lookup; a keyed retry returns the saved response without repeated effects, including after dismissal deletes the row. Reusing a key with another path or body returns 409.

### DELETE /api/v1/trips/:tripId/collaborators/me

**Role:** none required; identity comes from the session. **`Idempotency-Key`**: yes. **Success** `204`

Body: `{}`. Removes the caller's own editor or viewer membership and leaves the trip, its content and every other membership intact. The response is an identical empty `204` whether the caller left now, had already left, was never on the trip, or the trip does not exist, so the endpoint reveals nothing about trips the caller is not on. An absent membership skips replay lookup and storage entirely, even when the key was used before.

A creator or manager is refused with 422 `validation_failed` ("The trip creator can't leave this trip." or "Managers can't leave a trip.") and keeps their membership; a manager must be demoted first. A reused `Idempotency-Key` with a different request returns 409 while the membership exists; 503 `deadline_exceeded` rolls back the removal and its saved replay together.

The trip row is locked, then the caller's membership and role are rechecked, then any saved response is read, all in one transaction. A keyed retry returns `204` without repeating effects, and cannot remove a membership the caller regained later: leave again with a fresh key. After commit the caller receives a membership-left event on their personal channel and loses their trip-channel subscriptions, then the trip channel receives a membership-changed event; the trip and trips list are revalidated. No-op, rolled-back and replayed requests publish nothing. No schema migration or new configuration is required.

### GET /api/v1/trips/:tripId

**Role** viewer · **`Idempotency-Key`** no · **Success** `200` `TripDetailPayload`, or `304`

No query fields. Returns the whole trip the way the trip page reads it: `trip`, `days`, `unscheduledEvents`, `docs`, `collaborators` (without the caller), `packingItems`, `packingLists`, `reservations`, `expenses`, `notes` and `accessRole`. A viewer gets no expenses. Nonmembers and unknown trips receive 404.

The response carries a strong `ETag` (a quoted SHA-256 of the serialized payload) and `Cache-Control: private, no-cache`. The tag is stable while the trip, the caller's role and the collaborators are unchanged, and differs after any write that changes the payload. Send it back as `If-None-Match` (a list, a `W/` prefix and `*` are accepted); a match returns `304` with the same headers and no body. The tag is per caller, because the payload depends on the caller's role.

### DELETE /api/v1/trips/:tripId

**Role** manager · **`Idempotency-Key`** yes · **Success** `204`

Deletes a trip and its associated records. Requires manager access; an editor receives 403 and a nonmember receives 404. A missing trip returns 204, including retries. Send an empty JSON object; unknown fields are rejected. Supports `Idempotency-Key`. Document files are queued for cleanup in the deletion transaction. The trip id is recorded as deleted, so a late `POST /api/v1/trips` retry with it returns 409 `conflict`. Success returns 204 with no body.

Honors `If-Match`: a stale version keeps the row and answers 412 `version_mismatch`; a row already gone is still 204 (see [Row versions](#row-versions)).

### PATCH /api/v1/trips/:tripId

A `confirmation` without `resolution` returns 422 `validation_failed`. A confirmation supplied without an effective date change, or while clearing dates, returns 409 `conflict`; request a new preview when applicable.

**Role** editor · **`Idempotency-Key`** yes · **Success** `200` `Trip`

Editors may update trip metadata and dates with a strict partial JSON body: `name`, `startDate`, `endDate`, `destinationName`, `destinationCountry`, `destinationCountryCode`, `notes`, `budgetCurrency`, `budgetTotal`, `tags`, and `transitMode`, plus the date-change fields `resolution`, `confirmation` and the currency flag `convertCurrency`. Destination fields, transit mode, `startDate` and `endDate` accept null. Omitted fields remain unchanged; `coverImageUrl` and other cover fields are rejected (covers use `/trips/:tripId/cover`). Currency codes are normalized to uppercase and must be supported. Set `convertCurrency` to true with `budgetCurrency` to recalculate expense conversions in the same transaction. Without conversion, expense amounts stay unchanged. Returns the updated trip. Supports `Idempotency-Key`; access is rechecked on replay. Field limits match the web trip form (name required, text lengths, budget and tag limits); violations, unknown fields, unsupported currencies, invalid transit modes, ranges over 45 days and an `endDate` before the `startDate` (after applying the stored value for an omitted one) return 422 `validation_failed` without writing. A viewer gets `403`, a stranger `404`. `convertCurrency` without `budgetCurrency` returns 422 `validation_failed` and writes nothing. Exchange rates are fetched before the trip is locked. Conversion also resets expenses already in the new currency to their native amount at rate 1; if a rate lookup fails, the request fails and neither the currency nor any expense changes.

**Offline date changes.** Send `days` (up to 45 ordered objects with UUID `id` and ISO date or null `date`) and `expectRemoved` (up to 5000 UUIDs) together, or receive 422 `validation_failed`. The resulting day list must match the server-selected dates and surviving IDs. Added days take the supplied client IDs. The deletion set must be covered by `expectRemoved`, including removed days, notes, checklists, and any events and reservations deleted under `delete-events`. Extra IDs already gone are accepted. A mismatch returns 409 `conflict` without writing. A resolution with these fields needs no confirmation echo.

**Dates.** `startDate` and `endDate` are `YYYY-MM-DD` or `null`. Sending only one keeps the other, and a start without an end is a one-day trip. Extending the range adds days, shrinking it removes the days that fall outside, `null` for `startDate` clears the dates and keeps the day rows, and giving a dateless trip dates maps its days onto them (days beyond the new range are removed). Remaining days are renumbered. Metadata and dates in one request commit together, including currency conversion.

**Removed content.** When removed days hold events, notes, checklists or reservations that overlap them, a request without `resolution` writes nothing and returns 409 `confirmation_required`. The error body carries a `confirmation` object (`removedDates`, optional `removedDayLabels`, `events`, optional `reservations`, `noteCount`, `checklistCount`, `eventDocumentCount`, and `reservationDocumentCount` when the overlapping reservations hold files). It is never cached for `Idempotency-Key` replay. To apply, send the same request again with `resolution` and that `confirmation` echoed back unchanged. `delete-events` deletes the events, the overlapping reservations and their documents, and the removed days; `keep-as-unscheduled` moves the events to the unscheduled list with the date they came from and deletes the removed days. Stored files are queued in the same transaction and removed after commit. The ids of deleted reservations, their expenses and documents, and of the notes, checklists and checklist items on removed days, are recorded as deleted, so a late create retry with one returns 409 `conflict`. A `resolution` without a `confirmation` or the offline date-change pair is 422 `validation_failed`. If the trip changed since the preview, so that the confirmation no longer matches, the response is 409 `conflict` and nothing is written; preview again.

Honors `If-Match`: a stale version is 412 `version_mismatch` and writes nothing, checked before any date-change preview, so a stale date change is refused instead of previewed (see [Row versions](#row-versions)).

## Live updates and files

Three routes keep their addresses outside `/api/v1`: two event streams and the stored-file route. They accept the same credentials as `/api/v1`: a bearer session token, or the `arrivo_session` cookie for a signed-in web user, whose responses are unchanged. A request with both a bearer token and a session cookie is 400 `bad_request`.

Every failure is the usual [error envelope](#responses), never a redirect to the sign-in page:

- No session, or an unknown, expired or revoked token: 401 `unauthenticated`.
- A session still owing MFA enrollment: 403 `mfa_enrollment_required`.
- A trip the caller cannot read, or one that does not exist: 404 `not_found`.

These routes take no `Idempotency-Key` or `If-Match`, are not rate limited, and need no `X-Arrivo-Client` header or origin match, so a plain `EventSource` or image request works with a cookie. A stream cannot send an `Authorization` header from a browser's `EventSource`; an app uses an HTTP client that can.

### GET /api/users/me/events

**Auth** session · **Success** `200` `text/event-stream`

The caller's own channel: changes to their access to trips and to their invitations. Each frame is `data: <JSON>` followed by a blank line. A `{ "type": "heartbeat" }` frame is sent as soon as the stream opens and then on a fixed interval, so a client can tell a quiet stream from a dead one. Events on this channel:

- `membership-changed`: `{ type, tripId }`. Creating a trip makes the creator its first manager. After the trip commits, only the creator's personal channel receives this event for the new trip. Re-read `GET /api/v1/trips` to refresh the trip list.
- `invitation-changed`, `trip-deleted`: `{ type, tripId }`
- `membership-left`: `{ type, tripId }`, the caller left a trip from another tab or device.
- `membership-removed`: `{ type, tripId, removedUserId, tripName, removedByName, removedByUsername }`, a manager removed the caller.

### GET /api/trips/:tripId/events

**Auth** session, `viewer` or above on the trip · **Success** `200` `text/event-stream`

A trip's channel, with the same framing and heartbeat. It carries `itinerary-changed` (`{ type, tripId }`) whenever trip content is written, plus `membership-changed` and `trip-deleted` for that trip. On `itinerary-changed` a client re-reads the trip. The server closes the stream when the caller's access to the trip is removed.

### GET /api/storage/:path

**Auth** session · **Success** `200` file bytes, `206` part of them, or `304`

Serves a stored file by the `url` the API returned for it (`/api/storage/<scope>/<id>/<name>`). The body and headers (`Content-Type`, `Content-Disposition: inline`, `X-Content-Type-Options: nosniff`) are those a web user gets. A trip document, event document, reservation document or cover needs `viewer` or above on the owning trip; a user avatar is readable by any signed-in user. Failures: 400 `bad_request` for a malformed key or an unsupported file extension, 404 `not_found` for a missing file, a missing owner, or a trip the caller cannot read.

`HEAD` is accepted too and sends the headers of a full `GET` with no body. A `200` or `206` also carries:

| Header          | Value                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------ |
| `ETag`          | A strong tag from the file's size and modification time. It is not a hash of the contents. |
| `Accept-Ranges` | `bytes`                                                                                    |
| `Content-Range` | On a `206` only: `bytes <first>-<last>/<size>`, both ends inclusive and counted from zero. |

Do not rely on `Content-Length`: a `200` or `206` from the running server does not carry it. To learn a file's size, send `Range: bytes=0-`; the `206` ends its `Content-Range` with the size.

- **Revalidate.** Send the tag back as `If-None-Match` (a list, a `W/` prefix and `*` are accepted); a match returns `304` with the `ETag` and no body, even when `Range` is sent too.
- **Ranges.** `GET` takes one range: `bytes=0-99`, `bytes=100-` or `bytes=-100` (the last 100 bytes). An end past the file is cut to its last byte. A malformed header, another unit, several ranges or a first byte after the last are ignored: `200` with the whole file.
- **Unsatisfiable.** A start at or past the size, `bytes=-0`, or any range on an empty file returns 416 `range_not_satisfiable` with `Content-Range: bytes */<size>`.
- **Resume.** Send the `ETag` as `If-Range` with the `Range`. If it is not exactly the current tag (a `W/` tag or a date never is), the answer is `200` with the whole file, so a resumed download cannot splice two versions.

Every check above runs after sign-in and the trip role, so a caller who cannot read the file learns nothing about it from a `304` or `416`.

### Session lifetime

A stream checks the session only when it opens. Signing out, revoking the session or losing the trip afterwards does not close a stream that is already open (losing trip access does, as above); open a new one to find out. An app that reconnects after a drop should expect a 401 and sign in again.

## Admin

Endpoints for app admins. A signed-in caller who is not an admin gets 403 `forbidden` with no `requiredRole` (see [Roles](#roles)); a signed-out caller gets 401 `unauthenticated`.

### GET /api/v1/admin/activity

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `ActivityPage`

Returns `{ events, actors, loadedAt, nextCursor?, invalidRange? }`. Each page contains up to 20 event summaries, newest first, and up to 200 actor options shaped as `{ id, username }` with stable account IDs and latest recorded usernames. `loadedAt` is a UTC timestamp.

Each event summary has `id`, `type`, nullable `actorUsername`, and `occurredAt` (a UTC timestamp). When a target username was recorded, the summary includes `targetUsername` and `targetKnown` to indicate whether the name matched an account. Batched summaries include `startedAt` and `ongoing`, and trip events can include `tripId`. Event summaries omit storage fields such as actor and target account IDs. Account MFA changes appear as `mfa_enrollment_confirmed`, `recovery_codes_regenerated` and `mfa_turned_off`; each names the acting account only, never a secret, recovery code or session, and is recorded after the response on a best-effort basis, so a failed write loses the row without failing the change.

Optional query fields are `actorId` (UUID), `type` (one of the [`ActivityEventType` values](../src/data/types.ts#L120)), `from` and `to` (ISO 8601 instants with offsets and up to three fractional second digits), and `cursor` (the opaque `nextCursor` from the previous page). Pass the same filters when following a cursor. Date filters use millisecond precision. A row matches if its activity interval overlaps the requested interval, including either boundary. An inverted interval returns 200 with empty `events` and `invalidRange: true`.

- 400 `bad_request` for repeated query keys.
- 401 `unauthenticated` for a signed-out caller.
- 403 `forbidden` when the caller lacks or lost admin access.
- 422 `validation_failed` for malformed filter values or cursor.
- 503 `activity_unavailable` when the store cannot read activity.

### GET /api/v1/admin/activity/retention

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `ActivityRetentionInspection`

Returns `{ days, expired, checkedAt }` with the saved policy, whether any expired activity exists, and the UTC inspection timestamp. Accepts no query fields.

- 400 `bad_request` for repeated query keys.
- 401 `unauthenticated` for a signed-out caller.
- 403 `forbidden` when the caller lacks or lost admin access.
- 422 `validation_failed` for unexpected query fields.
- 503 `activity_unavailable` when the store cannot read retention.

### PUT /api/v1/admin/activity/retention

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `{ days }`

The strict JSON body requires numeric `days` and `expectedDays`, each one of 30, 90, 180, or 365. Send the saved value last read as `expectedDays`. The store compares it under lock and returns the committed value. A successful save schedules background maintenance, including when `days` is already saved. A changed save records one retention change event. A repeat after a changed save conflicts while the original expectation differs from current policy. A retry of a successful no-op with the same current expectation can succeed again.

- 401 `unauthenticated` for a signed-out caller.
- 403 `forbidden` when the caller lacks or lost admin access, including under the store lock.
- 409 `conflict` with `error.stale: true` when the expected value differs. Read retention again before retrying.
- 422 `validation_failed` for invalid values or fields.
- 503 `app_unavailable` when Arrivo is not set up yet; nothing was changed.
- 503 `activity_unavailable` when the store cannot save retention.

### GET /api/v1/admin/overview/:metric

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `Metric`

Measures one Overview metric now and returns it. No query fields. `metric` is one of `version`, `database`, `storage`, `upload-bytes`, `users`, `admins`, `pending`, `trips`, `documents`, `failed-sign-ins` or `admin-actions`; any other value returns 404 `not_found`. The body is `{ "status": "ok", "value": ..., "checkedAt": "<ISO 8601>" }`, where `value` is a number, a string (`version`), `"Healthy"` (`database`, `storage`) or an array of recent admin actions (`admin-actions`). A measurement that fails is still a 200 with `{ "status": "unavailable", "checkedAt": "<ISO 8601>" }`, never an error and never a zero, so a client keeps the last value it had. `checkedAt` is the real clock at measurement. Nothing is stored and responses are never cached (`Cache-Control: no-store`).

### GET /api/v1/admin/update-status

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `{ update: { version, url } | null }`

Returns the newer release the server knows of, with its release-notes `url`, or `update: null` when there is none, the check failed or update checks are off. No query fields. Responses are never cached (`Cache-Control: no-store`).

- 401 `unauthenticated` for a signed-out caller.
- 403 `forbidden` when the caller lacks or lost admin access.

### GET /api/v1/admin/users/availability

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `{ available: boolean }`

Tells whether a username is free. Query field `username` (required) is trimmed and lowercased before the comparison, so `" Alex.Q "` is taken when `alex.q` exists. Reads only; another admin can still take the name before it is added.

- 403 `forbidden`, no `requiredRole`, when the caller is not an admin.
- 422 `validation_failed` when `username` is missing or empty.

### POST /api/v1/admin/users

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `{ userId, username, setupUrl, expiresAt }`

Creates a pending account and answers its setup link, the only copy: it is never stored, logged or recorded in Activity. The strict JSON body is `{ username }`; the name is normalized and validated like a sign-up name. `expiresAt` is a UTC timestamp. After the commit the Users list is refreshed and `account_created` and `setup_link_generated` are recorded with identities only. A keyed request is a 400 `bad_request`, because the response carries a secret link that must not be stored for replay.

- 403 `forbidden`, no `requiredRole`, when the caller is not an admin or lost admin access.
- 409 `conflict` when the username exists in any case; nothing was written.
- 422 `validation_failed` with `fields.username` for an invalid username or a failed field.
- 503 `origin_unavailable` when neither `NEXTAUTH_URL` nor `AUTH_URL` is a usable http(s) address, so no link can be built; nothing was written.
- 503 `app_unavailable` or `retry_later`; nothing was changed.

### PUT /api/v1/admin/users/:id/role

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `{ userId, role, changed }`

Sets a user's role. The strict JSON body is `{ role }`, a string that must be `admin` or `member`. `changed` is `false` when the user already held the role: nothing is written and no Activity is recorded, so a repeat of a committed change is safe. A committed change refreshes the Users list and records `role_changed`.

- 403 `forbidden`, no `requiredRole`, when the caller is not an admin or lost admin access.
- 404 `not_found` when the user does not exist.
- 409 `conflict` when the target is the only finished admin ("Make another user an admin first.") or an account that has not finished setup is made an admin.
- 422 `validation_failed` with `fields.role` for an unknown role, a failed field or an `id` that is not a UUID.
- 503 `app_unavailable` or `retry_later`; nothing was changed.

### PUT /api/v1/admin/users/:id/mfa-requirement

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `{ required: boolean }`

Sets one user's two-factor requirement. The strict JSON body is `{ required, expected }`, both booleans: `expected` is the value the client last saw for that user. Returns the saved value. A retry of a save that committed answers 409 `stale`.

- 403 `forbidden`, no `requiredRole`, when the caller is not an admin or lost admin access.
- 404 `not_found` when the target user does not exist.
- 409 `conflict` with `error.stale: true` when `expected` differs from the saved value.
- 422 `validation_failed` for a failed field or an `id` that is not a UUID.
- 503 `app_unavailable` when Arrivo is not set up yet. 503 `mfa_policy_unavailable`; nothing was changed. 503 `key_unavailable` when `required` is `true` and the server has no `DATA_ENCRYPTION_KEY`.

### GET /api/v1/admin/users/:id/deletion

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `AdminDeletionPreview`

Previews deleting an account, pending or completed, without changing anything. Returns `{ userId, username, setupComplete, transferredTripCount, deletedTripCount, fingerprint }`: counts only, never trip or successor identities. `fingerprint` is an opaque keyed digest of the exact outcomes; send it to [`POST /api/v1/admin/users/:id/delete`](#post-apiv1adminusersiddelete) to prove the review.

- 401 `unauthenticated` when the session ended; sign in again.
- 403 `forbidden`, no `requiredRole`, when the caller is not an admin or lost admin access.
- 409 `conflict` with `error.stale: true` when the target no longer exists; there is no 404. A 409 without `stale` means the target is the last finished admin.
- 422 `validation_failed` for an `id` that is not a UUID.
- 503 `app_unavailable` or `retry_later`; nothing was changed. 503 `deadline_exceeded` if the preview ran past its deadline.

### POST /api/v1/admin/users/:id/delete

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `{ userId, username }` or `{ signedOut: true, redirectTo: string }`

Deletes the account the admin reviewed, transferring or deleting its trips as the preview counted. The strict JSON body is `{ fingerprint }`, a non-empty string from the preview. Activity, notifications and file cleanup run after the commit; a failure in them never undoes the deletion.

An admin deleting their own account gets `{ "signedOut": true, "redirectTo": "/sign-in" }` and the session cookie is expired, so the next call is 401.

- 401 `unauthenticated` when the session ended; nothing was deleted.
- 403 `forbidden`, no `requiredRole`, when the caller is not an admin or lost admin access.
- 409 `conflict` with `error.stale: true` when the outcomes moved since the preview or the target no longer exists. Nothing was deleted; read the preview again and confirm the new outcome. A 409 without `stale` means the target is the last finished admin.
- 422 `validation_failed` for a failed field or an `id` that is not a UUID.
- 429 `rate_limited`; wait the `Retry-After` seconds. Nothing was deleted.
- 503 `app_unavailable` or `retry_later`; nothing was changed. 503 `deadline_exceeded` rolled back, so retrying is safe.

A lost response cannot be replayed: the retried delete gets 409 `stale` once the account is gone. Read the preview again; a 409 `stale` there (the target no longer exists) means the delete succeeded.

### GET /api/v1/admin/users/:id/setup-link

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `{ userId, state, setupExpiresAt? }`

Reads whether the account still needs setup, for a client that lost the response of an issuance. `state` is `unfinished` (with `setupExpiresAt`, when the link has an expiry), `completed` or `missing`. `missing` is a 200 state, never a 404. Writes nothing.

- 403 `forbidden`, no `requiredRole`, when the caller is not an admin or lost admin access.
- 422 `validation_failed` for an `id` that is not a UUID.

### POST /api/v1/admin/users/:id/setup-link

**Auth** admin · **`Idempotency-Key`** no (a keyed request is 400 `bad_request`) · **Success** `200` `{ userId, username, setupUrl, expiresAt }`

Replaces a pending account's setup link; earlier links stop working. The strict JSON body is `{}`. `setupUrl` is shown once and never stored, logged or recorded in Activity, which gets identities only. A lost response cannot be replayed: read [`GET /api/v1/admin/users/:id/setup-link`](#get-apiv1adminusersidsetup-link), then regenerate deliberately.

- 403 `forbidden`, no `requiredRole`, when the caller is not an admin or lost admin access.
- 409 `conflict` with `error.stale: true` when the target is completed or no longer exists. Nothing was issued.
- 422 `validation_failed` for a failed field or an `id` that is not a UUID.
- 503 `origin_unavailable` when no `NEXTAUTH_URL` (or `AUTH_URL`) is configured; nothing was written. 503 `app_unavailable` or `retry_later`; nothing was changed.

### POST /api/v1/admin/users/:id/password-reset

**Auth** admin · **`Idempotency-Key`** no (a keyed request is 400 `bad_request`) · **Success** `200` `{ userId, username, resetUrl, expiresAt }`

Issues a one-hour password-reset link for a completed account other than the caller's, replacing any earlier authorization. The strict JSON body is `{}`. The password stays unchanged until the person completes the reset. `resetUrl` is shown once and never stored, logged or recorded in Activity, which gets identities only.

- 403 `forbidden`, no `requiredRole`, when the caller is not an admin or lost admin access.
- 409 `conflict` with `error.stale: true` when the target is the caller, is still pending or no longer exists. Nothing was issued.
- 422 `validation_failed` for a failed field or an `id` that is not a UUID.
- 503 `origin_unavailable` when no `NEXTAUTH_URL` (or `AUTH_URL`) is configured; nothing was written. 503 `app_unavailable` or `retry_later`; nothing was changed.

### GET /api/v1/admin/security/password-policy

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `PasswordPolicy`

Returns the saved password rules `{ minLength, maxLength, minUppercase, minNumbers, minSpecial }`. A client reads them again after a stale save.

- 403 `forbidden`, no `requiredRole`, when the caller is not an admin or lost admin access.
- 503 `password_policy_unavailable` when the saved rules cannot be read.

### PUT /api/v1/admin/security/password-policy

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `PasswordPolicy`

Saves the password rules. The strict JSON body is `{ policy, expected }`: `policy` is the proposed rules and `expected` the saved rules the client last saw. Both are validated by the server. Returns the saved rules.

- 403 `forbidden`, no `requiredRole`, when the caller is not an admin or lost admin access, including loss under the app lock.
- 409 `conflict` with `error.stale: true` when `expected` differs from the saved rules. Nothing was saved; read the rules again and save deliberately.
- 422 `validation_failed` when the rules break their bounds or either value is malformed; `error.fields` is keyed by the failing rule when one is named.
- 503 `app_unavailable` when Arrivo is not set up yet. 503 `password_policy_unavailable`; nothing was changed.

### PUT /api/v1/admin/security/mfa-policy

**Auth** admin · **`Idempotency-Key`** no · **Success** `200` `{ required: boolean }`

Sets the instance-wide two-factor requirement. The strict JSON body is `{ required, expected }`, both booleans: `expected` is the value the client last saw. Returns the saved value. A retry of a save that committed but whose response was lost answers 409 `stale`: read the value you hold, not the response.

- 403 `forbidden`, no `requiredRole`, when the caller is not an admin or lost admin access, including loss under the app lock.
- 409 `conflict` with `error.stale: true` when `expected` differs from the saved value.
- 422 `validation_failed` for a failed field.
- 503 `app_unavailable` when Arrivo is not set up yet. 503 `mfa_policy_unavailable`; nothing was changed. 503 `key_unavailable` when `required` is `true` and the server has no `DATA_ENCRYPTION_KEY`.
