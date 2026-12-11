# If-Match refuses stale trip-content edits

Date: 2026-12-11. Status: accepted (decided in story 14.3).

A phone client that read an event could not ask the server to refuse its edit or delete when someone else changed the row since. Rows carry a `version` (story 14.2); `apiRoute` now takes `ifMatch: true` as a per-route opt-in. It parses `If-Match: "<version>"`, one strong entity-tag holding a positive integer, and hands the handler `expectedVersion`. Event PATCH and DELETE opt in first; later stories widen it to other trip content.

- **Strict header.** Anything but `"<positive integer>"` (a bare number, `W/"3"`, `*`, a list, `"0"`, a non-integer) is 400 `bad_request`. `If-Match` on a route that has not opted in, any method, is 400 too, never ignored, so a client never believes a check ran that did not. No header means today's behavior; there is no 428.
- **Where the compare runs.** In the service's `mutate`, inside the trip lock and transaction, after authorization and after the `Idempotency-Key` replay lookup. A retry of a keyed save that landed (whose version has since moved on) replays its stored response instead of failing. A mismatch is `VersionMismatchError`, mapped to 412 `version_mismatch`, and writes nothing. A stale PATCH is refused even when its body would change nothing. The `Idempotency-Key` fingerprint does not include `If-Match`.
- **Delete.** Deleting a row that is already gone stays 204, with or without `If-Match`, so deletes remain idempotent. A matching delete behaves as before.
- **Reordering.** A change of `position` alone does not raise the version (14.2), so a reorder between the read and the save causes no 412.
- **ABA.** A version can match a different row only if the row id is reused. A deleted event id is refused for 24 hours (the deletion record), so a stale version cannot match a recreated event within that window.
- **No `ETag` on writes** and no change to web editing: the web sends no `If-Match`.

Source: plan `story-refuse-a-stale-event-edit-plan.md` (story 14.3), `src/lib/api/route.ts` and `src/lib/services/events.ts`.
