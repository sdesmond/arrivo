- source_plan: `_bmad-output/initiative-mobile-api/epic-checklist-api-pilot/story-make-api-replay-atomic-and-authorization-aware-plan.md`
  summary: Add a retention sweep for expired `idempotency_keys` rows.
  evidence: API replay rows (`api:v1:` namespace) are replaced on reuse but never purged, and legacy packing rows share the same unbounded growth; expiry only gates replay.
  completed: 2026-11-16 on `fix/idempotency-key-sweep`; the maintenance pass (`scheduleActivityMaintenance`) now runs `purgeExpiredIdempotencyKeys` (`src/lib/idempotency-retention.ts`), which deletes rows whose `created_at` is older than the 24-hour `IDEMPOTENCY_RETENTION_MS`, in batches of 1,000 (at most 20 per pass), skipping rows a writer holds. Deleting by age is safe only while no replay window outlasts the retention: API replay defaults to it and refuses a longer `expiryMs`, packing's window reads it, and `idempotency-expiry-cap.test.ts` fails on any v1 route that sets a longer expiry (mutation-checked). Tests: `idempotency-retention.test.ts`, `idempotency.test.ts`, `activity-maintenance.test.ts`, and `idempotency-retention.feature` (the sweep against real PostgreSQL, plus a dynamic request deleting an expired record and keeping a live one). Not done: a deleted account's rows stay until the first pass after they turn 24 hours old (`user_id` has no foreign key), and there is no `created_at` index, so a batch can scan the whole table.
  followed up: 2026-11-16 on `fix/idempotency-keys-index`. Migration `0015` adds `idempotency_keys_created_at_idx`, so a sweep batch reads only expired rows (`schema.test.ts`). Account deletion now deletes the account's `idempotency_keys` rows in its transaction (`removeAccount`, `account-deletion.test.ts`). A foreign key was not used: `user_id` is `text` while `users.id` is `uuid`, so it would need a column type change and an orphan cleanup in the migration for rows the sweep already removes within a day.

- source_plan: `_bmad-output/initiative-mobile-api/epic-checklist-api-pilot/story-move-checklist-creation-title-and-deletion-to-services-plan.md`
  summary: Migrate checklist create/title/delete UI callers to lifecycle APIs, add client 204 handling, and retire four migrated server actions.
  evidence: User requested splitting story 1.5 plan; backend endpoints can ship additively while existing UI actions remain operational. Follow-up completes story 1.5 using use-checklist-handlers and use-trip-detail-handlers with matching tests, client.test.ts/client.ts, actions.test.ts/actions.ts, day-planning.feature/steps, exact API waits, draft rejection on API/auth failure, title null clearing, first-item expansion, reload persistence, and feature-map updates. Use a new story branch from latest feature/api-v1 after backend merge; PR base feature/api-v1.
  completed: 2026-11-08 on `story/1-5-checklist-lifecycle-services` (user chose the current branch); UI callers migrated, four actions retired. Awaiting review and validation; story 1.5 not marked done.

- source_plan: `_bmad-output/initiative-mobile-api/epic-checklist-api-pilot/story-complete-checklist-lifecycle-ui-migration-plan.md`
  summary: Send a stable client UUID (and firstItem id) on checklist create so a retry after a lost response or a double submit cannot duplicate.
  evidence: `handleAddChecklist` sends no `id`, so the backend's id-based replay is unused. The id must survive retries of the same draft, which means a `use-day-draft` change. The retired action had the same gap. The failed-create E2E mocks the 500, so it cannot show a commit-then-fail retry.
  completed: 2026-11-12 by story 2.3 (draft-stable client IDs for checklist creates); `handleAddChecklist` takes the draft's `clientId` (`use-trip-detail-handlers.ts`). Reconciled 2026-11-14 in the epic 3 retrospective.

- source_plan: `_bmad-output/initiative-mobile-api/epic-checklist-api-pilot/story-move-checklist-item-lifecycle-to-the-api-plan.md`
  summary: Send a stable client UUID on checklist item create so a retry after a lost response or a double submit cannot duplicate the item.
  evidence: `handleAddChecklistItem` sends no `id`, so the API's id-based replay is unused from the UI; the retired server action had the same gap. Needs a draft-stable id in the item input flow. Raised by blind-hunter and edge-case-hunter.
  completed: 2026-11-16 on `fix/draft-retry-ids`. The handler already sent an id, but a new one per call. Now a failed create keeps its id per checklist and text, and sending that text to that checklist again reuses it, so a create whose response was lost replays (the server matches checklist and content) instead of adding a duplicate. The id is claimed while in flight, a success forgets it, and a 409 drops it. A double submit was already impossible: the input clears on Enter. Tests: `use-checklist-handlers.test.tsx` (same-text retry, per-checklist-and-text keys, a repeat after success, conflict, an older attempt settling late). No E2E: reaching it needs a lost response after commit.

- source_plan: `_bmad-output/initiative-mobile-api/epic-checklist-api-pilot/story-move-packing-source-checklist-insertion-to-the-api-plan.md`
  summary: Double-clicking a packing-source picker row creates two checklists because each call mints a fresh client UUID and nothing guards an in-flight insert.
  evidence: Pre-existing (the retired server action had no in-flight guard); `useApiMutation` exposes `isPending` that a handler guard could use. Low severity.
  completed: 2026-11-12 by story 2.3 (`6b84e264`); `handleInsertFromPackingSource` returns while an insert is in flight (`insertInFlight`, `use-packing-handlers.ts`). Test: "sends one request when the same insert is selected twice before the first settles". Reconciled 2026-11-15 on `fix/epic-3-small-items`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-checklist-api-pilot/story-retire-checklist-actions-and-complete-api-regression-coverag-plan.md`
  summary: `src/app/(app)/trips/[tripId]/actions.ts` is listed under the `app-activity` FEATURE_MAP entry, which wins over its SHARED_GLOBS entry, so editing it runs only `@feat:app-activity` instead of the full suite.
  evidence: scripts/affected-e2e.mjs checks FEATURE_MAP before SHARED_GLOBS; the module still holds event, day, note and document actions that other features exercise. Pre-existing mapping, not caused by this change.
  completed: 2026-11-15 as stale on `fix/epic-3-small-items`; the premise no longer holds. The file is 52 lines and holds only the share-dialog actions (`getShareDialogData`, `resend`/`rescind`/`dismissShareInvitation`, `saveContributorChanges`); event, day, note and document writes moved to `/api/v1`. A feature-scoped run is the right scope for it. It is still mapped under ten features, so an edit runs more than it needs; trimming that is an optional follow-up, not a defect.

- source_plan: `_bmad-output/initiative-mobile-api/epic-itinerary-api/story-edit-one-event-through-the-api-plan.md`
  summary: A second quick event edit sends a stale full snapshot and can revert the first edit's field, because the handler sends all nine fields every time.
  evidence: Raised by blind-hunter and edge-case-hunter. The retired action also sent the full event; a fix is sending only changed fields (diff against the stored event).
  completed: 2026-11-12 (commit `b408d88e`, plan `plan-preserve-pending-event-edits.md`); `handleEventUpdate` sends `eventPatchBody(intent)`, only the changed fields. Reconciled 2026-11-14 in the epic 3 retrospective.

- source_plan: `_bmad-output/initiative-mobile-api/epic-itinerary-api/story-edit-one-event-through-the-api-plan.md`
  summary: A failed event PATCH leaves the row showing the unsaved draft: only a toast, no refresh.
  evidence: Raised by blind-hunter and edge-case-hunter. The retired action had no revert either; an `onError: router.refresh` on `handleEventUpdate` would re-sync.
  completed: 2026-11-12 on `story/2-11-api-mutation-hook-lifetime-and-keyboard-reorder`; `handleEventUpdate` refreshes on error.

- source_plan: `_bmad-output/initiative-mobile-api/epic-itinerary-api/story-edit-one-event-through-the-api-plan.md`
  summary: `useApiMutation` returns early when its hook has unmounted, so an edit queued behind another is discarded if the user navigates away.
  evidence: `use-api-mutation.ts:51`; shared by every pilot handler. Fix is to let queued requests run and skip only the refresh.
  completed: 2026-11-12 on `story/2-11-api-mutation-hook-lifetime-and-keyboard-reorder`; queued and post-unmount writes now send; only callbacks and refresh are skipped, and a failure toasts.

- source_plan: `_bmad-output/initiative-mobile-api/epic-itinerary-api/story-edit-one-event-through-the-api-plan.md`
  summary: A partial event PATCH can store `endAt` before `startAt`: only per-field format is validated.
  evidence: Pre-existing (the retired action and `updateEventSchema` had no ordering check). Needs a merged-state check in `services/events.ts` returning 422.
  tracked: https://github.com/sdesmond/arrivo/issues/504 (needs the overnight-capable time dialog first; the plain-event dialog cannot express overnight spans).
  disposition: 2026-11-22 — not planned for this sprint; external issue remains open.
  retained: 2026-12-15 — tracked in GitHub issue #504; a 422 needs the overnight-capable time dialog first. Keep #504 open past the initiative and note it in the PR to `main` as a known contract gap.

- source_plan: `_bmad-output/initiative-mobile-api/epic-itinerary-api/story-edit-one-event-through-the-api-plan.md`
  summary: No API reference documents `PATCH /api/v1/events/:eventId` or the pilot endpoints.
  evidence: Raised by blind-hunter; `docs/plans/mobile-api.md` is the plan, not a reference.
  completed: 2026-11-17 on `docs/api-reference`. `docs/api-v1.md` documents all 23 v1 routes (conventions, error codes, roles, rate limits, deadlines, replay, client ids, deletes, ordering, types, then each endpoint's fields and failures). `src/lib/api/api-reference.test.ts` fails when a route is added or removed without the page, when a contract and its route disagree, or when an endpoint's documented `Idempotency-Key` support differs from its route. Field-level drift (limits, nullability) is not checked; generated OpenAPI stays a mobile-phase item.

- source_plan: `_bmad-output/initiative-mobile-api/epic-itinerary-api/story-harden-the-api-mutation-client-plan.md`
  summary: A write that times out client-side may still commit later and land after the next write on the same key.
  evidence: Aborting `fetch` does not stop the server. Needs server-side ordering or idempotency keys on PATCH; flagged by blind-hunter.
  completed: 2026-11-16 on `fix/api-write-safety`; `apiRoute` runs each request under a deadline 10 s ahead of the client's timeout (30 s under for uploads), and `runTripWrite` caps each statement at the time left and rolls back work that ends past it (503 `deadline_exceeded`), so an abandoned write cannot commit late (`src/lib/request-deadline.ts`; ADR `adr-api-contracts.md` "Request deadline"). Tests: `request-deadline.test.ts`, `route.test.ts`, `trip-write.test.ts`, `errors.test.ts`, and `request-deadline.feature` (statement cap, lock wait, late finish and transaction-local scope against real PostgreSQL). Not done: time before the handler starts is not counted, so the margin bounds the race rather than closing it; ordering beyond that (version checks) is a mobile-phase decision. No E2E drives an API route past its 20 s deadline.

- source_plan: `_bmad-output/initiative-mobile-api/epic-itinerary-api/story-harden-the-api-mutation-client-plan.md`
  summary: After a timeout the hook shows "Try again" and does not refresh, so the UI can stay stale after a write that committed.
  evidence: Same refresh-on-error choice as the story 2.1 entry; `use-api-mutation.test.tsx` asserts failures never refresh.
  completed: 2026-11-12 on `story/2-11-api-mutation-hook-lifetime-and-keyboard-reorder`; event edits refresh on timeout via the same `onError`; other handlers unchanged.

- source_plan: `_bmad-output/initiative-mobile-api/epic-itinerary-api/story-harden-the-api-mutation-client-plan.md`
  summary: `api()` rethrows a raw `SyntaxError` for a malformed 200 body instead of an `ApiClientError`.
  evidence: Pre-existing at `client.ts`; `client.test.ts` now documents it. Fix maps it to `ApiClientError(status, "server_error", ...)`.
  completed: 2026-11-12 on `story/2-11-api-mutation-hook-lifetime-and-keyboard-reorder`; mapped to `ApiClientError(status, "server_error", ...)`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-itinerary-api/story-send-draft-stable-client-ids-for-checklist-creates-plan.md`
  summary: A draft whose commit is still pending when the user cancels and opens another draft arms the new draft's baseline when the old commit resolves.
  evidence: Pre-existing in `use-day-draft` (the old baseline ref did the same); the old commit's growth can clear the new draft. Settle by tying the post-await writes to the draft ID captured at commit start.
  completed: 2026-11-16 on `fix/draft-retry-ids`; `commitDraft` captures the draft ID at start and ignores its own outcome once that draft was cancelled or replaced, so it neither arms the newer draft's baseline nor resets its in-flight guard or ID. Tests: `use-day-draft.test.ts` "a commit that settles after its draft was replaced" (both fail without the fix).
- source_plan: `_bmad-output/initiative-mobile-api/epic-itinerary-api/story-send-draft-stable-client-ids-for-checklist-creates-plan.md`
  summary: Editing the first-item text and committing again after an ambiguous failure reuses the draft ID and gets a 409 until the draft is cancelled.
  evidence: Content drift stays a 409 by the frozen boundary, and the hook keeps the ID after a rejection. A fix would mint a new ID on a conflict, which needs the handler to surface the status.
  completed: already fixed by `e2e3ff33` ("give an event or checklist draft a new ID after a conflict"); `handleAddChecklist` rethrows the `ApiClientError` and `commitDraft` mints a new ID on `conflict`. Test: `use-day-draft.test.ts` "mints a new checklist ID after a conflict...". Reconciled 2026-11-16 on `fix/draft-retry-ids`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-itinerary-api/story-extract-shared-timeline-positioning-and-reorder-days-through-plan.md`
  summary: Drags still waiting in a keyed `useApiMutation` queue are dropped if the component unmounts before they start, so the last rapid drag can fail to persist after immediate navigation.
  evidence: Pre-existing in `use-api-mutation.ts` (`run` returns early when `!mounted.current`); day drags now go through it instead of a server action that kept running. Settle by flushing queued writes on unmount or confirming a navigation guard exists.
  completed: 2026-11-12 on `story/2-11-api-mutation-hook-lifetime-and-keyboard-reorder`; fixed by the hook change; no navigation-guard E2E added.
- source_plan: `_bmad-output/initiative-mobile-api/epic-itinerary-api/story-move-trip-notes-to-the-api-plan.md`
  summary: A trip-note edit or create saved while the editor unmounts (tab switch) skips the hook's toast, `onSuccess` and refresh, so a failure is silent and the page may stay stale.
  evidence: UNVERIFIED medium. `useApiMutation.mutate` returns early once unmounted; the plan assumes the live-sync publish from `afterTripWrite` refreshes the page. Settle it with an E2E that edits a note, switches tab, and checks the saved note shows.
  completed: 2026-11-12 on `story/2-11-api-mutation-hook-lifetime-and-keyboard-reorder`; write already in flight before unmount; E2E `Leaving the Notes tab while a note is open still saves the edit` passes. A failure now toasts.
- source_plan: none
  summary: Diagnose production keyboard trip-note reorder failure after the event-edit fix.
  evidence: User selected event fix first; retrospective F-6 repeats an API-response timeout but does not establish application versus automation cause.
  completed: 2026-11-12 on `story/2-11-api-mutation-hook-lifetime-and-keyboard-reorder`; not reproduced on this tree: production build, scenario 4/4 isolated, `@feat:trip-notes` 20/20. No root cause established; likely harness-related at the retro cut.
- source_plan: `epic-documents-covers-api/story-upload-event-and-reservation-documents-through-the-api-plan.md`
  summary: Consider exact byte-size replay metadata rather than rounded display size.
  evidence: Shared uploader compares formatted size, so different byte lengths within one rounding bucket can replay; behavior predates story 3.2.
  completed: 2026-11-16 on `fix/api-write-safety`; no schema change. The server still compares the rounded size, but no web client can reach it with a different file: both attach dialogs mint a new id whenever the chosen `File` changes, and the trip tab keys its id on name, exact byte size and last-modified time. Pinned by `trip-docs-tab.test.tsx` "uses a new document id for a same-named file whose size differs only in bytes" beside the existing dialog cases. Revisit (a `byte_size` column) if a non-web client reuses ids across files.
- source_plan: `epic-documents-covers-api/story-upload-event-and-reservation-documents-through-the-api-plan.md`
  summary: Prevent pending document uploads from clearing newer dialog selections or sessions.
  evidence: Both original dialogs leave file/mode controls enabled and unconditionally close after asynchronous completion; changing file or cancel/reopen can lose newer pending selection.
  completed: 2026-11-15 on `fix/epic-3-small-items`; each open-to-close span of `AddDocDialog` and `AddReservationDocDialog` is a session, and an upload or pick that finishes after Cancel no longer closes or clears the reopened dialog (`closeSession`). Tests: "leaves a reopened dialog open when an upload from a cancelled session finishes" and "... when a pick from a cancelled session finishes" in `add-doc-dialog.test.tsx` and `add-reservation-doc-dialog.test.tsx` (fail without the fix).
- source_plan: `epic-documents-covers-api/story-upload-event-and-reservation-documents-through-the-api-plan.md`
  summary: Serialize document picking with an in-flight upload in both attachment dialogs.
  evidence: Existing mode controls and picker buttons remain enabled while upload runs, allowing two competing attachments before either completion closes dialog.
  completed: 2026-11-15 on `fix/epic-3-small-items`; the picker buttons and Attach were already disabled while a write runs. Now the file chooser, the hidden file input and both mode switches are too, and a file change that slips through is dropped. Tests: "locks the file chooser and mode switch while an upload is in flight" plus the mode-switch assertion in the pick test, in both dialog test files (fail without the fix).
- source_plan: `epic-documents-covers-api/story-upload-event-and-reservation-documents-through-the-api-plan.md`
  summary: Coordinate reservation deletion and document upload to avoid orphaned storage.
  evidence: Existing deleteReservation enumerates attached files before deleting reservation without shared trip lock; a concurrent upload may insert after enumeration and cascade-delete its row without file cleanup.
  completed: 2026-11-12 by story 3.4 (`plan-3-4-document-scope-integrity.md`): `deleteReservation` locks the trip and queues attached files, and `uploadDocument` takes the same trip lock and rechecks the target's trip inside the transaction (`services/documents.ts:72–77`), so an upload either lands before the delete or is refused as not found. Reconciled 2026-11-14 in the epic 3 retrospective.

- source_plan: `_bmad-output/initiative-mobile-api/epic-documents-covers-api/story-rename-and-remove-documents-through-the-api-plan.md`
  summary: A retried upload carrying a client document id re-inserts a document the user deleted in between.
  evidence: `uploadDocument` inserts when no row exists for `draft.id` and `removeDocument` leaves no tombstone; severity unverified (medium if real). Check how events handle create-after-delete and decide whether documents need a tombstone or the retry window already covers it.
  completed: 2026-11-14 on `fix/document-retry-after-delete`; reproduced on the production stack (upload with an id, delete, retry: 200, one row, one file; nothing orphaned) and accepted rather than fixed. Events create the same way, a tombstone would need schema work epic 3 excluded and would have to cover every client-UUID create, and the reappeared document is visible and deletable. Recorded in `adr-client-uuids-are-locked-before-the-trip-lock.md` ("Document ids"); pinned by the `api.feature` scenario "A retry sent after the document was deleted creates it again under the same id" and a `documents.test.ts` case.
  reopened: 2026-11-16 on `fix/api-write-safety` (user's call, for the mobile offline queue); deleting a document writes a `deleted:document:<id>` record in `idempotency_keys`, and an upload reusing that id within 24 hours is a 409 that stores nothing; the web uploaders drop their id on a 409. No migration; the retention sweep removes the records. Documents only; other client-UUID creates still create again. ADR section "Deleted document ids". Tests: `deletion-records.test.ts`, `documents.test.ts`, the three uploader component tests, and the `api.feature` scenario renamed "A retry sent after the document was deleted conflicts instead of bringing it back".

- source_plan: `epic-documents-covers-api/story-attach-and-promote-documents-through-the-api-plan.md`
  summary: Validate retained ancestry for legacy documents whose event and reservation belong to different trips.
  evidence: Pre-existing documentTripId uses event-first fallback while mapper uses reservation precedence; a corrupt mixed-trip dual-linked row can authorize through the wrong retained scope. Medium; distinct-trip ancestry regression should settle handling.
  completed: 2026-11-12 on `story/3-4-attach-and-promote-documents-through-the-api` via `plan-3-4-document-scope-integrity.md`; one shared ancestry resolver (`src/lib/document-ancestry.ts`) now backs rename, attach, promote and delete, and mixed or missing ancestry is a 404. Evidence: `document-ancestry.test.ts`, `documents.test.ts` and the API scenarios "Mixed-trip document ancestry is concealed..." and "...blocks attaching and promoting".

- source_plan: `epic-documents-covers-api/story-attach-and-promote-documents-through-the-api-plan.md`
  summary: Coordinate reservation deletion with document scope writes to avoid deleting a promoted document's file.
  evidence: Pre-existing deleteReservation reads attached document URLs and deletes storage without trip lock; old and new promotion can interleave after URL selection but before reservation removal. High; deletion must recheck ownership under shared lock/transaction and use queued file cleanup.
  completed: 2026-11-12 on `story/3-4-attach-and-promote-documents-through-the-api` via `plan-3-4-document-scope-integrity.md`; `deleteReservation` locks the trip, rechecks the role and reservation, queues attached files in its transaction and cleans up only after the commit; the storage route serves a promoted document after its reservation is gone. Evidence: `reservations/actions.test.ts`, `trip-resolution.test.ts` and both reservations race scenarios (promotion first, deletion first).

- source_plan: `_bmad-output/initiative-mobile-api/plan-3-4-document-scope-integrity.md`
  summary: Harden the `event-document` branch of `resolveOwningTripId` with the same single-row and ancestry validation the reservation branch now has.
  evidence: Pre-existing; `src/lib/storage/trip-resolution.ts` still takes the first `documents` row for the URL and trusts its `tripId` alone, so a corrupt or duplicated row names its trip unvalidated after the event is gone. Medium; a mixed-ancestry retained event-document row asserting the wrong trip should settle handling.
  completed: 2026-11-14 on `chore/epic-3-deferred-cleanup`; the `event-document` branch now needs exactly one row for the URL and validates its links with `resolveDocumentTripId`, as the reservation branch does. Tests: `trip-resolution.test.ts` ("an event document whose event is gone").

- source_plan: `_bmad-output/initiative-mobile-api/epic-documents-covers-api/story-select-and-remove-a-cover-through-the-api-plan.md`
  summary: Bound and normalize `coverPhotographer` (max length, reject empty string) in the cover PUT contract.
  evidence: Columns are unbounded text; direct API callers can persist "" or huge names. The removed server action had the same laxness.
  completed: 2026-11-14 on `chore/epic-3-deferred-cleanup`; the cover PUT trims `coverPhotographer`, rejects an empty name and caps it at `MAX_COVER_PHOTOGRAPHER_LENGTH` (200). Test: `contract/covers.test.ts`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-documents-covers-api/story-select-and-remove-a-cover-through-the-api-plan.md`
  summary: Uploaded cover files whose follow-up PUT fails or is abandoned are never cleaned up.
  evidence: Upload stays a server action until entry 6; selection/removal now queue deletions for replaced own covers, uploads do not.
  completed: 2026-11-12 by story 3.6: upload is one atomic POST that sets the cover, queues the replaced file and discards its own file when no trip row points at it (`services/covers.ts:110–146`), so there is no separate PUT to fail or abandon. Reconciled 2026-11-14 in the epic 3 retrospective.

- source_plan: epic-documents-covers-api/story-search-cover-images-and-destinations-through-get-endpoints-plan.md
  summary: Let cover photos load when destination lookup exhausts its Mapbox budget.
  evidence: Pre-existing picker awaits destination lookup before Unsplash; old action and new service both throw Mapbox budget errors outside lookup catch.
  completed: 2026-11-14 on `chore/epic-3-deferred-cleanup`; the picker treats a failed destination lookup as "no map tile" and still loads the photos. The API keeps answering the budget error (429), so callers still see it. Test: `cover-image-picker-search-tab.test.tsx`.
- source_plan: epic-documents-covers-api/story-search-cover-images-and-destinations-through-get-endpoints-plan.md
  summary: Verify whether malformed Mapbox geometry or Unsplash response fields require runtime validation.
  evidence: Unverified medium impact; old action and extracted service both trust provider interfaces. Capture a malformed provider response to settle reachability before adding guards.
  completed: 2026-11-16 on `fix/api-write-safety`, without a captured response (user's call). `cover-search.ts` parses provider data with Zod: an Unsplash result is kept only when the cover PUT would accept it (non-empty id, http(s) image and profile URLs, a trimmed photographer of 1 to 200 characters), the rest are dropped and counted in a `console.warn`, and a body without a `results` array throws; Mapbox coordinates must be two finite numbers within longitude and latitude range, or the lookup resolves null. Tests: `cover-search.test.ts`.
- source_plan: epic-documents-covers-api/story-search-cover-images-and-destinations-through-get-endpoints-plan.md
  summary: Escape special characters in offline Unsplash SVG fixture text.
  evidence: Existing stub interpolates destination query into SVG text; XML-sensitive characters can create invalid fixture images.
  completed: 2026-11-15 on `fix/epic-3-small-items`; `buildE2EUnsplashStub` escapes `& < > " '` in the query text (`cover-search.ts`). Test: `cover-search.test.ts` "escapes XML-sensitive characters from the query in the stub image" (fails without the fix).
- source_plan: epic-documents-covers-api/story-search-cover-images-and-destinations-through-get-endpoints-plan.md
  summary: Add hostile-page browser evidence for cross-origin search-budget rejection.
  evidence: Current API cases supply headers directly; guard and service tests separately prove budget order, while picker covers real browser success.
  completed: 2026-11-15 on `fix/epic-3-small-items`; `api.feature` "A same-site page on another port cannot search with my session". A real loopback page on another localhost port fires `no-cors` cover and destination searches that carry the session cookie, and each returns 403, not 401. The user's own searches still return 200. Disabling the GET guard turns all three into 200, so the scenario catches the regression. It must be a real server: Chromium blocks loopback requests from a `page.route`-fulfilled page, which would make the check vacuous. Budget order itself stays proven by `route.test.ts` ("rejects ... cross-origin ... reads before search"). E2E cannot exhaust the Unsplash budget because its stub returns before `assertWithinRateLimit`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-documents-covers-api/story-verify-documents-and-covers-end-to-end-plan.md`
  summary: Route the remaining anonymous API steps in `tests/e2e/steps/api.steps.ts` (event patch, lifecycle create, `audience` meta, other raw `page.request.*`) through the shared cookie-free client and retire the duplicate `anonymousApiRequests` helper.
  evidence: Story 3.10 found that `clearCookies()` leaves an open page free to set its session cookie again, returning 200 instead of 401; only the checklist write and the document and cover steps were moved, so the same flake can recur in the untouched anonymous examples.
  completed: 2026-11-14 on `chore/epic-3-deferred-cleanup`; every request in `api.steps.ts` goes through `apiClient()` from `anonymous-api.ts`, the duplicate `anonymousApiRequests` helper is gone and the metadata step marks the page anonymous. Evidence: `@feat:api` and `@feat:event-docs` 499 passed.

- source_plan: none
  summary: Intermittent failure of `trip-notes` "Leaving the Notes tab while a note is open still saves the edit" at the step `I expand the note titled "Packing"`.
  evidence: 2026-11-14 on `chore/epic-3-deferred-cleanup` the scenario failed in the affected run and again in an isolated re-run (`expect(locator).toBeVisible()` timed out at 5000 ms for the expanded Packing note), then passed in two later isolated runs, one on the branch and one on base `b25eef8a`. The branch touches neither notes nor the timeline. No cause established; two `documents` viewer scenarios also failed once under full-affected load and passed alone. Later the same day a second run failed `trip-notes` "A collapsed note still exposes its delete action" (dialog not visible) and `trip-cover-overflow` "User searches cover images through GET, selects a cover and views attribution info" (30 s wait for the cover PUT); both passed when re-run alone. The failing `trip-notes` scenario differs between runs, which points at load-sensitive timing in that feature rather than one broken step.
  completed: 2026-11-17 on `fix/e2e-flakes`, not reproduced since E2E moved to the production build (`next start`). Every recorded failure was on `next dev`. On the production build: `@feat:trip-notes` `--repeat-each=4` (6 workers, 80 of 81 passed; the one failure was the `page.reload` abort entry below, a different scenario and step) and `trip-notes` + `documents` + `day-planning` `--repeat-each=3` (208 of 208), about 140 `trip-notes` executions with no expand or delete-dialog failure. No code change. The failures fit a page reloaded under the step by Next's fallback navigation after a failed RSC refresh, which on-demand compiling under load makes likely, but that is not proven. Reopen with a trace (`--trace retain-on-failure`) if it recurs.

- source_plan: none
  summary: Load-sensitive E2E failures on `fix/document-retry-after-delete` (PR #521): `page.goto` aborts under the full suite and the `afterEach` cleanup timing out after the 25 MiB scoped-document scenario. Cause unproven.
  evidence: Three full-suite runs on the branch (2026-11-15). Run 1: four `page.goto` `net::ERR_ABORTED` timeouts (two `api` checklist replay scenarios, `trips` transit mode, `viewer-trip-access`). Runs 2 and 3: "A scoped document exactly at the 25 MiB limit is stored once" failed in the `afterEach` hook timeout, Example #1 in one run and Example #2 in the other; the assertions had already passed. The hook is one cascading trip delete in `cleanup()` (`tests/e2e/scenario-fixture.ts`). Isolated re-run with `PLAYWRIGHT_WORKERS=1 node scripts/run-e2e.mjs --server=kill "--grep=exactly at the 25 MiB limit"`: both scoped examples (3.8 s, 4.0 s) and the trip-document variant (11.2 s) passed, hooks included. One passing isolated run shows the cleanup is not broken in isolation; it does not show why it times out under the default three-worker load. Not established: whether the cascade delete waits on locks held by other workers, or the dev server is saturated by the 25 MiB bodies. Next step if it recurs: log `cleanup()` duration per scenario and check `pg_stat_activity` for blocked deletes during a full run.
  completed: 2026-11-15 on `fix/e2e-storage-not-indexed` for the 25 MiB `afterEach` timeout; the `page.goto` aborts stay open. Cause: Windows Search indexes the repo, `.e2e-storage` included. It picks up the fresh 25 MiB `.pdf` and holds it open without delete sharing, so the document `After` hook's `rm` sat in one `unlink` for 34-90 s while another process could still read and write the file. The cascade delete and Postgres were not involved. Evidence: per-syscall trace of the hook over 3-worker `--repeat-each` runs. Indexed root: 4 of 105 unlinks over 10 s (34 s, 50 s, 90 s, 90 s). Root marked not content indexed: 0 of 120 over 10 ms. Fix: `resetE2EStorage` marks the storage roots not content indexed on Windows; uploads inherit the mark (`scripts/e2e-storage.mjs`). Tests: `scripts/e2e-storage.test.mjs`.

- source_plan: none
  summary: Intermittent failure of `password-reset` "A password change waiting for the account lock cannot overwrite a reset" (`Server action POST to http://localhost:3001/profile failed with status 303`).
  evidence: 2026-11-16 on `test/e2e-production-server`, once in a full 6-worker run; passed in two isolated runs. The step locks the global `app_state` row and then completes the reset as soon as any backend is blocked on its lock. Unrelated parallel scenarios also queue on `app_state`, so the poll can fire before the member's password action arrives; the reset then commits first and the action redirects to sign-in (303) instead of answering "Session expired". Needs a way to tell the member's action apart from other waiters (for example an E2E-only lock gate in the action), not a longer timeout.
  completed: 2026-11-17 on `fix/e2e-flakes`. Each race step now waits for the member's own writer instead of any waiter. The password change, global sign-out and device removal lock only the member's `users` row (`lockCurrentSecurityVersion`), so `waitForQueuedUserRow` matches a backend blocked by the step that holds a tuple lock on `users`; app_state waiters never hold one. Self-deletion takes `lockAppAndUsersForUpdate`, which in E2E mode now names its connection `arrivo-account-lock:<id>` for the transaction (`accountLockMarker`, `account-lifecycle-locks.ts`), and `waitForQueuedAccountLock` matches that name while it waits on any lock: queued behind other app_state waiters, `pg_blocking_pids` names the waiter ahead rather than the step. Tests: `account-lifecycle-locks.test.ts`; the affected run (six account features) passed 75/75.
- source_plan: none
  summary: `page.reload` can abort with `net::ERR_ABORTED; maybe frame was detached?` when a `router.refresh()` is still in flight; seen in `trip-notes` "Dragging a note through its Reorder handle persists the new order after reload". Likely the same class as the open `page.goto` aborts above.
  evidence: 2026-11-17 on `fix/e2e-flakes`, 1 of 81 in a `trip-notes` `--repeat-each=4` run on the production build. Trace: the reorder PUT finished (the step waits for it), three trip-page RSC refreshes (`next-router-state-tree`) were still open, then the reload issued two document requests 4 ms apart and both aborted. Reading: the reload cancels the in-flight refresh, Next's router falls back to a full navigation of the same URL, and that navigation replaces Playwright's reload. Not confirmed from Next's source or a console line (the trace captured none). 84 `page.reload(` call sites in `tests/e2e`. Candidate fix: one reload helper that waits for in-flight RSC requests to settle first, or treats an abort followed by a load of the same URL as the reload.
  completed: 2026-11-17 on `fix/e2e-reload-abort`. Confirmed from Next 16.2.4's source: `fetchServerResponse` (`fetch-server-response.js`) catches a failed RSC fetch and returns the URL for a hard navigation ("Falling back to browser navigation"); the `isPageUnloading` flag only silences the log. Every step now reloads through `reloadPage(page)` (`tests/e2e/page-reload.ts`), which reloads again on `net::ERR_ABORTED` (up to 3 attempts), since the fallback is itself a full load of the same URL. All 87 call sites moved; an ESLint `no-restricted-syntax` rule blocks bare `.reload(` in `tests/e2e`. Full affected run 1098 of 1098. The `page.goto` aborts above are not covered.
- source_plan: none (follow-up to L104 on `fix/api-write-safety`)
  summary: Extend deletion records to every client-id create, so a retried create sent after a delete cannot bring the row back.
  evidence: After L104 only documents were covered; events, days, checklists, checklist items, day notes and trip notes still created again under a deleted id, which the mobile offline queue would hit.
  completed: 2026-11-16 on `fix/deletion-records`. Every service delete of those resources writes `deleted:<resource>:<id>`, the trip date change records the events and days it removes, and each create whose id names no row refuses a recent record with a 409 and a per-resource message (`refuseRecentlyDeleted`, `deletion-records.ts`). Cascaded children are not recorded: re-creating one needs its deleted parent (404). Add-day drops its retained id after a successful day removal. Tests: `deletion-records.test.ts`, the five service tests, `trips/actions.test.ts`, `use-trip-detail-handlers.test.tsx`, and the `api.feature` outline "A <resource> create retried after the delete conflicts instead of bringing it back" (six examples).

- source_plan: `epic-sharing-api/story-invite-one-contributor-through-the-api-plan.md`
  summary: Recheck submitted normalized invitation username after acquiring account lock.
  evidence: Pre-existing invite action and migrated service resolve account ID before locking; concurrent profile rename can change username ownership before mutation.
  completed: 2026-11-18 on `fix/epic-4-retrospective`. The service rechecks both resolved account ID and normalized username under the account lock, after replay handling; a mismatch returns no-account without effects. Tests: `services/sharing.test.ts`.
- source_plan: `epic-sharing-api/story-invite-one-contributor-through-the-api-plan.md`
  summary: Replace caught unique-violation recovery inside invitation transaction with conflict-safe insertion.
  evidence: Pre-existing writer catches PostgreSQL unique violation inside transaction; database marks transaction aborted, so later statements cannot persist a typed replay result. Cooperating writers serialize through existing account and trip locks.
  disposition: 2026-11-22 — not planned for this sprint.
  completed: 2026-12-15 on `story/close-service-setup-gaps`; the invitation insert uses `ON CONFLICT DO NOTHING` on the pending partial index and answers `invite-conflict` when no row comes back, so the transaction is no longer aborted. A reused client-supplied invitation id now fails as a primary-key violation instead of being reported as `invite-conflict`. Tests: `membership-writes.test.ts`, `services/sharing.test.ts`.
- source_plan: `epic-sharing-api/story-apply-contributor-changes-through-the-api-plan.md`
  summary: Move deletion-concurrency contributor-change fixtures from the unused `saveContributorChangesWrite` wrapper onto the service/PATCH path.
  evidence: Production batches now run lock, locked role recheck and idempotency read/upsert in `services/sharing.ts`; `deletion-concurrency.steps.ts:161-191` still calls the outer writer, so real-lock interleavings with account deletion are verified only for a path production no longer uses (same as 4.1 `inviteContributorWrite`).
  completed: 2026-11-18 on `fix/epic-4-retrospective`. Authenticated PATCH races now cover removal, role changes, creator protection, manager removal or demotion, manager deletion and trip deletion. Public scenario-owned rows and PostgreSQL blocker PID observations establish ordering. The complete deletion-concurrency feature passed.
- source_plan: `epic-sharing-api/story-accept-and-decline-invitations-through-the-api-plan.md`
  summary: Make the invitation-accept collaborator upsert preserve an existing member's role and `isCreator`.
  evidence: `acceptInvitationInTransaction` (as the baseline writer did) uses `onConflictDoUpdate` with `set: collaboratorValues`, so accepting a pending invitation when the invitee is already a collaborator overwrites role and sets `isCreator: false`; reachable only if membership was created after the invite.
  completed: 2026-11-18 on `fix/epic-4-retrospective`. Acceptance inserts only when the membership does not exist, preserving existing role and creator flag. Tests: `membership-writes.test.ts` and the API scenario accepting an invitation after creator-manager membership is seeded.
- source_plan: `epic-sharing-api/story-accept-and-decline-invitations-through-the-api-plan.md`
  summary: Move deletion-concurrency accept fixtures from the unused `acceptInvitationWrite` wrapper onto the service/POST path.
  evidence: Production accept now runs lock, recheck and idempotency in `services/sharing.ts`; `deletion-concurrency.steps.ts` still calls the outer writer, so its real-lock interleavings cover a path production no longer uses (same as 4.1/4.2).
  completed: 2026-11-18 on `fix/epic-4-retrospective`. Authenticated POST races cover both invitee-deletion orders and owner deletion against a held membership insert, with scenario-owned rows and observed PostgreSQL blockers. The complete deletion-concurrency feature passed.

- source_plan: `epic-trips-packing-api/story-pack-and-edit-a-packing-item-through-the-api-plan.md`
  summary: Increase existing packing list overview controls to the required interactive target size.
  evidence: The extracted overview retains pre-existing 32px icon buttons and 36px create and cancel controls.
  completed: 2026-11-19 on `story/5-1-packing-item-api`. Packing list overview controls now meet the 44px minimum.
- source_plan: `epic-trips-packing-api/story-pack-and-edit-a-packing-item-through-the-api-plan.md`
  summary: Investigate whether a refresh transition can remain unresolved and block the shared refresh queue.
  evidence: Unverified; demonstrate a reachable transition that never settles or unmounts before adding recovery.
  disposition: 2026-11-22 — not planned for this sprint.
  completed: 2026-12-15 on `chore/close-deferred-work`; closed by the refresh stall fix above.

- source_plan: `epic-trips-packing-api/story-add-packing-items-and-sections-through-the-api-plan.md`
  summary: Investigate whether deleted packing UUIDs need tombstones to prevent delayed creation retries from recreating deleted sections or items.
  evidence: Unverified medium risk; establish the intended retry window and whether existing deletion and idempotency conventions already prevent recreation.
  completed: 2026-11-21 on `fix/epic-5-cover-and-packing-retries`; already covered by story 5.3: deleting an item, section (with its children) or list records the id (`recordDeletions`) and a create under that id returns 409 for 24 hours (`packing.test.ts`). Browser-level evidence already exists: the `api.feature` outline "A <resource> create retried after the delete conflicts instead of bringing it back" has packing item and section rows. Nothing was missing.

- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/story-create-and-list-trips-through-the-api-plan.md`
  summary: Tighten the create-trip e2e "wrote nothing new" step so a 422 asserts zero rows for the id.
  evidence: Step accepts one same-name row, so a committed-then-422 regression would pass (verification-gap lens).
  completed: 2026-11-21 on `fix/epic-5-deferred-cleanup`; new step "the create trip API created no trip" asserts zero rows for the 422 scenarios (`api.feature`, `api-create-trip.steps.ts`).
- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/story-create-and-list-trips-through-the-api-plan.md`
  summary: Trip cover generation needs a fetch timeout, orphaned-tile cleanup and a guarded cover update.
  evidence: Mapbox fetch has no abort; tile stays in storage if the cover save fails; update ignores a newer cover. All pre-existing from the old action.
  completed: 2026-11-21 on `fix/epic-5-deferred-cleanup`; a failed cover save removes the stored tile (`trips.test.ts` "removes the stored map tile when the cover save fails"); the Mapbox tile fetch aborts after `MAP_TILE_TIMEOUT_MS` (5s, `trip-cover-generation.test.ts`); the cover update only fills an empty cover and discards an unused own tile (`trips.test.ts` "keeps a cover chosen while generation ran...").
- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/story-create-and-list-trips-through-the-api-plan.md`
  summary: Unsupported stored account currency makes every create 422 on a field the client never sent.
  evidence: `resolveBudgetCurrency` throws for the account default; behavior carried over from the old action.
  disposition: 2026-11-22 — not planned for this sprint; retain for future prioritization.
  completed: 2026-12-16 (closing the entry; fixed by story C): an unsupported stored account currency now falls back to the `Accept-Language` detection, then none (`services/trips.ts`).

- source_plan: story-delete-a-trip-through-the-api-plan.md
  summary: Prevent deletion notifications from reaching a newly created trip that reuses the deleted trip ID.
  evidence: The previous action and current service publish after the deleting transaction commits, allowing UUID reuse before publication.
  disposition: 2026-11-22 — not planned for this sprint; retain for future prioritization.
  completed: 2026-12-15 on `chore/close-deferred-work` (already done; closed in the deferred-work triage): trip deletes write a deletion record and create calls `refuseRecentlyDeleted(…, "trip", …)` (`services/trips.ts:228`), so a deleted id cannot return inside the 30-day window (14.6).
- source_plan: story-delete-a-trip-through-the-api-plan.md
  summary: Clean up owned trip cover files when deleting a trip.
  evidence: The previous delete action removed document files but did not remove stored trip covers.
  completed: 2026-11-21 on `fix/epic-5-deferred-cleanup`; `deleteTrip` queues the trip's own stored cover with its document files (`isOwnTripCoverFile`, `url-policy.ts`). Tests: `trips.test.ts` (own file, photo, another trip's file, no cover), `url-policy.test.ts`.

- source_plan: plan-dismiss-trip-deletion-dialog.md
  summary: Exercise trip deletion with a controllably slow storage adapter in an integration test.
  evidence: Service tests verify deferred scheduling, but the browser scenarios do not hold real file cleanup open.
  completed: 2026-11-21 on `fix/epic-5-deferred-cleanup`; `trips.test.ts` "answers the deletion while storage cleanup is still held open" holds the cleanup promise open and shows the 204 does not wait on it. Service-level, not browser.

- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/story-verify-trips-and-packing-api-end-to-end-plan.md`
  summary: packing-tab scenario "New sections appear above existing sections and stay there after reload" timed out once under full 11-feature load on the step "I add a packing label named" (`getByPlaceholder('New section…')` never appeared on the second add).
  evidence: 735 of 736 passed in the combined production-build run; the same feature passed 25/25 twice in isolation. Likely the List options menu click racing a re-render after the first label POST; unreproduced, so unverified.
  disposition: 2026-11-22 — not planned for this sprint.
  completed: 2026-12-08 on `story/13-4-end-sessions-on-user-sessions`, after it failed again in a full run. The label shows optimistically before the section form closes, so the second add typed into the closing form: the log shows the input resolved, not yet editable, then detached. The step now waits for the form to be gone. 15 of 15 repeats passed; the failure itself was not reproduced on demand.

- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/epic-trips-packing-api-retrospective.md`
  summary: F8: Trip-create replay compares editable fields, so a retry after a collaborator's edit gets 409 instead of the trip.
  evidence: `isSameTrip` (`src/lib/services/trips.ts`) compares name, dates, tags and similar fields; packing list create compares name the same way. A fix needs a stored creation fingerprint; the scenario "Reusing a trip UUID for another name conflicts" relies on the field comparison, and no mobile outbox exists yet.
  disposition: 2026-11-22 — not planned for this sprint; retain for future prioritization.
  completed: 2026-12-15 on `story/settle-write-contracts`; create replay now compares the retry against a creation fingerprint recorded with the create (`services/creation-records.ts`, 30-day window) for trips and packing lists, so a retry after an edit returns the resource; rows without a record fall back to the live comparison.

- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/epic-trips-packing-api-retrospective.md`
  summary: F9: A trip PATCH whose dates equal the stored dates still renumbers days and changes `updatedAt`, the live event and the ETag; `resolution`/`confirmation` without a date change is silently ignored.
  evidence: `updateTrip` date branch (`src/lib/services/trips.ts`). Skip the date path when the effective range is unchanged.
  completed: 2026-11-23 on `fix/packing-trip-deferred-issues`; unchanged effective dates skip date writes and stale confirmations fail closed.

- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/epic-trips-packing-api-retrospective.md`
  summary: F12: Cover generation is awaited in the create response with no timeout, can orphan the tile, and is skipped by trip delete.
  evidence: Already tracked by the 5.9 and 5.10 entries above; listed so the epic 5 retrospective's deferral points here.

- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/epic-trips-packing-api-retrospective.md`
  summary: F13: Pull-templates is unbounded: `templateIds` has no max, inserts run per item under the trip lock, and lists can grow past the 1000-item reorder cap.
  evidence: `src/lib/api/contract/packing.ts` (pull-templates and order schemas). Add a `.max()` that matches downstream caps, and refuse a pull that would push a list over 1000 rows.
  disposition: 2026-11-22 — not planned for this sprint; retain for future prioritization.
  completed: 2026-12-15 on `story/settle-write-contracts`; pull-templates is capped at 50 templates and refuses a pull that would pass 1,000 items; item creation, template item creation and save-as-template refuse past 1,000 (`services/packing-limits.ts`); order bodies are capped at 1,000.

- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/epic-trips-packing-api-retrospective.md`
  summary: F14: Pull-templates compares section and item names in one namespace, so a template section matching a plain item is skipped and its children land ungrouped.
  evidence: `pullTemplates` name matching in `src/lib/services/packing.ts`. Plausible, not reproduced.
  completed: 2026-11-23 on `fix/packing-trip-deferred-issues`; sections and items use separate name namespaces, with persisted collision coverage.

- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/epic-trips-packing-api-retrospective.md`
  summary: F15: Currency conversion runs its FX lookup inside the trip lock; `convertCurrency` without `budgetCurrency` is silently ignored.
  evidence: `updateTrip` calls `recalculateAll` under `lockTrip` (`src/lib/services/trips.ts`). Fetch rates before taking the lock.
  disposition: 2026-11-22 — not planned for this sprint; retain for future prioritization.
  completed: 2026-12-15 on `story/settle-write-contracts`; FX rates are prefetched before `lockTrip` with a per-row fingerprint and a fallback fetch under the lock for new or edited rows; `convertCurrency` without `budgetCurrency` returns 422.

- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/epic-trips-packing-api-retrospective.md`
  summary: F16: Packing reorder and delete use separate client queues, so a reorder can race a just-sent delete and roll back on a spurious 409.
  evidence: `use-packing-handlers.ts` reorder queue vs delete handler. Plausible, not reproduced.
  completed: 2026-11-23 on `fix/packing-trip-deferred-issues`; per-list coordination covers overlapping deletes and reorders, including persistence and remounts.

- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/epic-trips-packing-api-retrospective.md`
  summary: F17: The trip snapshot ETag is cache-only; PATCH and DELETE ignore `If-Match`, and `docs/api-v1.md` does not say so.
  evidence: Document cache-only, last-write-wins semantics, or add `If-Match` support when the mobile client needs it.
  disposition: 2026-11-22 — not planned for this sprint; retain for future prioritization.
  completed: 2026-12-15 on `chore/close-deferred-work` (already done; closed in the deferred-work triage): stories 14.3/14.4 (`e3808724`): `If-Match` is refused-stale on every trip-content PATCH/DELETE.

- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/epic-trips-packing-api-retrospective.md`
  summary: F19: Minor items: a stale `packing-actions.ts` comment in `src/lib/api/idempotency.ts`; the `deleted` flag in `deleteTrip`'s authorize is not reset per call (theoretical); the refresh queue can stall on a never-settling transition (already deferred under 5.1).
  evidence: Clean up when next touching those files.
  disposition: 2026-11-22 — theoretical deleted flag and duplicate refresh-queue investigation are not planned for this sprint; retain the maintenance comment separately.
  disposition: 2026-12-15 — the stale `packing-actions.ts` comment is gone (14.13 `119d2358`); the remaining items are tracked in the close-deferred-work plan.
  completed: 2026-12-15 on `story/settle-write-contracts`; the `deleted` flag in `deleteTrip` resets at the start of each `authorize` retry.

- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/epic-trips-packing-api-retrospective.md`
  summary: AV1: Services import route-folder code: `src/lib/services/trips.ts` and `trip-date-change.ts` import `@/app/(app)/trips/create-trip-days` and `date-sync`.
  evidence: First `src/lib` to `src/app` imports, introduced in epic 5. Move both modules under `src/lib/` and add an ESLint `no-restricted-imports` rule blocking `@/app/**` from `src/lib/**`.
  completed: 2026-11-26 on `refactor/lib-without-app-imports`; both modules now live at `src/lib/create-trip-days.ts` and `src/lib/date-sync.ts` (tests moved beside them), and `eslint.config.mjs` blocks `@/app` imports from `src/lib/**`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-trips-packing-api/epic-trips-packing-api-retrospective.md`
  summary: AV2: `tests/e2e/steps/api.steps.ts` is about 4,600 lines (+817 in epic 5); packing API steps went into the shared file.
  evidence: Split packing and trip steps into `api-<domain>.steps.ts` files, and adopt one steps file per migrated domain.
  completed: 2026-12-06 — completed on `story/11-9-refactor-sweep`: the steps are per-area files and `api.feature` is split into `api` plus per-domain features, each mapped in `feature-map.mjs`. Epic 11 steps follow: one file per admin resource.

- source_plan: `_bmad-output/initiative-mobile-api/epic-packing-templates-api/story-save-the-selected-packing-list-as-a-template-plan.md`
  summary: PR #568 review bot fails "Tests: Source files changed without matching tests" on `src/lib/api/idempotency.ts`, which only had a comment reworded.
  evidence: The comment still described the deleted `saveTripListAsTemplate` raw-key path; the edit has no runtime change, so no test applies. Accepted as-is for #568. Fix later by either reverting the wording or teaching `scripts/pr-review` to ignore comment-only source edits.
  disposition: 2026-11-22 — still open. `scripts/pr-review/review.mjs` passes parsed files to `checkTests`; `scripts/pr-review/review.test.mjs` tests source-without-test failure, with no comment-only exception. Follow up in the review tool with comment-aware classification and regression tests; no runtime test is warranted for the original comment.
  completed: 2026-12-15 on `chore/close-deferred-work` (already done; closed in the deferred-work triage): fixed 2026-11-22 (see the follow-up evidence on this entry).

- source_plan: `epic-packing-templates-api/story-open-rename-and-delete-owned-templates-plan.md`
  summary: Verify whether existing templates have null creation timestamps and handle keyed replay for those records.
  evidence: The schema permits null, while lifecycle replay validation fails closed for null timestamps; deployed data is needed to establish impact.
  disposition: 2026-11-22 — still open. `packingTemplates.createdAt` defaults to now but is nullable in `src/db/schema.ts`; create, save-list, and rename replay validators in `src/lib/services/packing-templates.ts` reject null or mismatched timestamps. No deployed data was inspected. Count nulls in each deployment, then design and test a backfill or stable identity scheme that preserves deleted/recreated resource protection before changing replay behavior.
  sprint_disposition: 2026-11-22 — not planned for this sprint.
  completed: 2026-12-15 on `story/settle-write-contracts`; `packing_templates.created_at` is NOT NULL with a backfill migration (0022); the response schema requires it.
- source_plan: `epic-packing-templates-api/story-open-rename-and-delete-owned-templates-plan.md`
  summary: Handle editor title rename promise rejections in the template editor.
  evidence: Existing title commit is invoked without awaiting or catching failures from its rename callback.
  disposition: 2026-11-22 — fixed in this sweep. `commitTitleEdit` catches the callback rejection; `useApiMutation` retains responsibility for error notification. `template-editor-view.test.tsx` exercises Enter and blur failures and successful rename; both rejection cases produced unhandled errors before the fix and pass afterward.

- source_plan: `_bmad-output/initiative-mobile-api/epic-packing-templates-api/story-edit-template-items-and-sections-plan.md`
  summary: Template item create accepts a before/after anchor in a different section than the supplied `labelId`.
  evidence: Flat position places the item inside the anchor's block while `labelId` points elsewhere; the old server action had the same flaw.
  disposition: 2026-11-22 — confirmed, contract decision outstanding. `createPackingTemplateItem` validates the label and anchor independently against the template, then inserts at the anchor position with the supplied `labelId`. `groupPackingItems` displays the item under that label regardless of its flat position. Decide and document cross-section anchor semantics with API clients before changing accepted inputs or placement; add API regression coverage for the chosen behavior.
  completed: 2026-12-15 on `chore/close-deferred-work` (already done; closed in the deferred-work triage): the contract was chosen and documented 2026-11-22.

- source_plan: `epic-packing-templates-api/story-reorder-template-items-across-sections-plan.md`
  summary: Investigate how the template editor displays noncanonical section ordering accepted by the order API.
  evidence: Unverified whether interleaved API order creates a visible mismatch; compare a persisted interleaved order with the grouped editor rendering.
  disposition: 2026-11-22 — mismatch confirmed by code trace, contract decision outstanding. Reorder validates membership and section references, then stores positions in request order. For positions `A label, B label, A child, B child`, `groupPackingItems` sorts labels and their children separately by position; `PackingListSortable` renders `A label, A child, B label, B child`, then ungrouped items. Thus flat API order differs from grouped display even after reload; membership remains correct. Decide whether to document this representation or introduce compatible canonicalization, and add persisted API-to-editor coverage before changing semantics.
  completed: 2026-12-15 on `chore/close-deferred-work` (already done; closed in the deferred-work triage): the contract was chosen and documented 2026-11-22.
- source_plan: `epic-packing-templates-api/story-reorder-template-items-across-sections-plan.md`
  summary: Measure reorder transaction limits for unusually large packing templates.
  evidence: The service updates changed items individually under a transaction deadline; a representative large-template test would establish the practical limit.
  disposition: 2026-11-22 — limit remains unmeasured. The order contract has no array size cap, and `reorderPackingTemplateItems` awaits one update per changed row inside `guardTransactionDeadline`. One local timing would not establish a supported limit across DB latency, load, deadline, and deployment configurations. Follow up with a reproducible real-Postgres benchmark across representative item counts and deployment latencies, then set an explicit supported bound or batch updates with compatibility tests; do not infer a limit from a single run.
  sprint_disposition: 2026-11-22 — representative-latency benchmark not planned for this sprint.
  completed: 2026-12-15 on `story/settle-write-contracts`; the order contract now caps `items` and `expectedItems` at 1,000, which bounds the per-row update loop; latency benchmark stays out of scope.

Follow-up evidence, 2026-11-22 (`plan-template-api-follow-ups.md`):

- Replay timestamp: deployment counts remain unknown; no deployment was queried. On each deployment, an authorized operator can run the read-only `SELECT count(*) FROM packing_templates WHERE created_at IS NULL`. Null current or recorded timestamps fail closed for create, save-list and rename replay. If any exist, assess affected replay records and design a stable incarnation identity or verified backfill before changing behavior; preserving protection against deleted/recreated IDs is required.
- Cross-section anchors: existing behavior is retained. The API places an item relative to a same-template anchor in flat order while its requested `labelId` controls editor membership. Service coverage and the API reference record this contract.
- Interleaved reorder: the API persists requested flat positions; editor groups by membership and sorts within groups. Service, grouping and API-to-editor scenario cover this behavior; documentation now distinguishes the representations.
- Reorder measurements: on a newly migrated disposable local database, PostgreSQL 17.11 and Node 26.3.1, the real service completed three all-changed reorders at 100 items in 111.54/111.51/88.37 ms, 500 in 424.46/400.75/433.15 ms, 1,000 in 767.45/744.34/746.66 ms, and 2,000 in 1497.25/1573.12/1554.38 ms. All completed inside the 20 s deadline. A separate forced 1 s deadline at each size reached an AFTER UPDATE sleep trigger, failed closed, and verified the original positions after rollback; elapsed times including verification were 1016.41/1010.09/1010.03/1015.25 ms respectively. An earlier 1 ms run did not prove an update had occurred and is superseded by this test. The harness calls the actual service with Next cache revalidation mocked; it excludes HTTP and deployment latency. It creates and deletes only its own user, template and items; the disposable database was removed. To repeat, create and migrate a local database named `arrivo_benchmark_<suffix>`, set `BENCHMARK_DATABASE_URL` to its PostgreSQL URL, then run `node scripts/benchmark-template-reorder.mjs --confirm-disposable`. These local observations establish no universal limit. Repeat with representative latency and load before deciding on batching or a supported bound.
- Review bot: complete immutable base/head sources are compared using TypeScript parse trees and token text; missing or invalid versions fall back to test requirements. Secret scanning continues against the complete diff. Review-bot regression tests cover comment changes, code and literal changes, automatic semicolon insertion, types and unavailable versions.
  disposition: 2026-12-15 — measured (see the follow-up evidence); the remaining action, a cap on template reorder size, is story C of the close-deferred-work plan.



- source_plan: `_bmad-output/initiative-mobile-api/epic-reservations-budget-api/story-create-expenses-through-the-api-plan.md`
  summary: Expenses removed by cascade (event, reservation or trip deletion) are not recorded as deletion records, so a replayed id returns 404 instead of 409.
  evidence: only `deleteExpense` calls `recordDeletion`; cascades bypass it. Same gap exists for other kinds.
  completed: 2026-11-26 on `story/7-5-edit-delete-expenses-api`, `story/7-8-refactor-sweep` and `story/7-9-verify-reservations-budget`; event, day and date-change deletes record their expenses (`45ee28ea`), reservation deletes and cascades are recorded (`af1bb18d`, `8067bf1c`), and 7.9 proves five parent-cascade examples (`api.feature` "Cascade-deleted client IDs cannot be recreated under a live parent").

- source_plan: `_bmad-output/initiative-mobile-api/epic-reservations-budget-api/story-edit-and-delete-expenses-through-the-api-plan.md`
  summary: Server-action `deleteExpense` (still used by place-row and reservation-cost-chip) does not record a deletion, so a late create retry can recreate the expense.
  evidence: Only the API `deleteExpense` calls `recordDeletion("expense")`; plan Never defers migrating those callers.
  completed: 2026-11-26 on `story/7-6-move-linked-expense-callers-to-the-api`; `place-row` and `reservation-cost-chip` call the expense API and no `"use server"` file mentions expenses or reservations, so only the API `deleteExpense` (which records the deletion) remains.
- source_plan: `_bmad-output/initiative-mobile-api/epic-reservations-budget-api/story-edit-and-delete-expenses-through-the-api-plan.md`
  summary: An expense saved with a failed conversion cannot be retried by re-saving unchanged values (the unchanged patch is a no-op).
  evidence: Matrix row "Unchanged patch" returns the stored row; the unconverted-expense toast says "Edit it later to retry".
  completed: 2026-12-15 on `story/close-service-setup-gaps`; an unchanged save of an expense with no stored conversion retries it: a success is stored, a failure returns the row with `conversionError` and writes nothing, and a case where no conversion applies (same currency) writes nothing. Tests: `services/expenses.test.ts`, `api-trips.feature` "Saving an unconverted expense again retries the conversion".

- source_plan: epic-reservations-budget-api/story-refactor-sweep-plan.md
  summary: Expanded reservation date controls need a touch-target and font scaling audit.
  evidence: Shared TimePicker uses a 36px Input and independent responsive font sizing. The sweep sized the collapsed trigger.
  completed: 2026-11-26 on `refactor/lib-without-app-imports`; `TimePicker` is `h-11` (44px) and `TimePicker` and `DatePicker` take a `style`, which the reservation date editor uses to give all four controls its `calc(13px * var(--font-scale))` size. Tests: `time-picker.test.tsx`, `date-picker.test.tsx`, `reservation-date-editor.test.tsx`.
- source_plan: epic-reservations-budget-api/story-refactor-sweep-plan.md
  summary: Escape leaves focus outside the date trigger.
  evidence: ReservationDateEditor unmounts the focused editor without moving focus to the collapsed trigger.
  completed: 2026-12-15 on `story/web-ui-races-accessibility`; Escape returns focus to the collapsed trigger. Test: `reservation-date-editor.test.tsx`.
- source_plan: epic-reservations-budget-api/story-refactor-sweep-plan.md
  summary: Preserve second and millisecond precision when leaving an unchanged reservation date draft.
  evidence: ReservationDateEditor converts initial dates to hour and minute drafts, then compares minute-precision ISO values to the original timestamps on blur.
  completed: 2026-12-15 on `story/web-ui-races-accessibility`; the editor compares at minute precision and sends nothing for an unchanged draft. Test: `reservation-date-editor.test.tsx`.

- source_plan: epic-reservations-budget-api/story-refactor-sweep-plan.md
  summary: Audit deletion records for trips deleted during account removal.
  evidence: Account deletion deletes trips directly and can remove children linked by foreign keys outside the removed account's trips.
  completed: 2026-11-26 on `fix/account-deletion-records`; `removeAccount` now finds each deleted trip's rows with the same `selectTripCascade` that `deleteTrip` uses (it follows every foreign key, so legacy cross-trip children are covered) and records them under the deleted account's id, and the account's own keys delete now skips `deleted:` records. Tests: `account-deletion.test.ts`, `trip-cascade.test.ts`, `admin-account-deletion.feature` "Deleting an account remembers its trip's rows". The concurrency item below stays open.
- source_plan: epic-reservations-budget-api/story-refactor-sweep-plan.md
  summary: Add deterministic concurrency coverage for cross-trip foreign-key cascades.
  evidence: The browser outline verifies sequential retries after DELETE. An interleaved upload through a surviving trip would verify that removing a parent row lock permits an unrecorded deletion.
  discarded: 2026-12-15 — the race needs an upload through a document whose ancestry spans two trips; since 3.4 mixed ancestry is a 404 for every document write (`document-ancestry.ts`), so the interleaving cannot be driven. The sequential cascade is proven in `admin-account-deletion.feature`.
- source_plan: `fix/account-deletion-records` (validator run, 2026-11-26)
  summary: Two E2E scenarios failed in the full affected run but passed alone: `trip-live-refresh.feature` "A contributor viewing the trip is redirected when it is deleted elsewhere" and `trips.feature` "Changing the trip's transit mode via the Getting Around section".
  evidence: Two full affected runs (947 and 949 passed). The transit scenario failed in both ("aria-pressed" Expected "true", Received "false"); the redirect scenario failed once (a locator expected 0 elements, received 2). Each passed 3 of 3 alone and with their whole features (18 passed). No baseline run on a clean `feature/api-v1`, so not confirmed pre-existing; suspected load timing.
  completed: 2026-11-26 on `fix/trip-edit-sheet-stale-draft` for the transit scenario (cause below, under the next entry). The redirect scenario was not investigated and did not recur in that branch's load runs, which did not include `trip-live-refresh.feature`.
  disposition: 2026-12-15 — the `trip-live-refresh` redirect half is discarded: one failure (2026-11-26), none since; the repeat rule already covers a second failure and 14.14's full run is the watch.
- source_plan: `refactor/lib-without-app-imports` (full E2E run, 2026-11-26)
  summary: Full suite run: 1355 passed, 2 failed, both passed alone. `trips.feature` "Changing the trip's transit mode via the Getting Around section" failed again (third full run in a row), and `budget.feature` "Recalculated conversions persist after changing trip currency" failed at "And I recalculate budget conversions".
  evidence: Isolated re-run of both with `node scripts/run-e2e.mjs --server=kill "--grep=..."`: 3 passed (the budget scenario has two examples). 7.9 recorded one budget recalculation scenario failing once under load. Not established why; the transit scenario is now the most frequent load failure and the likeliest first thing to investigate.
  completed: 2026-11-26 on `fix/trip-edit-sheet-stale-draft` for the transit scenario; this was an app bug, not only a step race. Saving closes the sheet when the PATCH succeeds, but the saved trip only reaches `TripEditSheet` through the `router.refresh()` after it. The sheet seeded its draft only while closed, so a sheet reopened before that refresh landed opened on the old values and kept them after the refresh arrived. A person reopening quickly would see stale fields and could save them back. The `I save` step waited for the PATCH plus two animation frames, which lost the race to the refresh under load. Reproduced on the unfixed production build by delaying RSC GETs 1.5 s with `page.route` (3 of 3 failed with the exact production error; the polled DOM showed the reopened toggle disabled while the save transition was pending, then enabled with `aria-pressed="false"`). It did not reproduce unthrottled (31 of 31 alone on 3 workers). Fix: while open, the sheet adopts a new `trip` prop when the draft is untouched (no field, destination text, destination pick or pending currency change), and keeps the person's edits otherwise. The step's two-frame wait was dropped. Tests: three "lands while open" cases in `trip-edit-sheet.test.tsx` (the adopt case fails without the fix). Evidence: with the 1.5 s delay, 10 of 10 passed after the fix. Load run of `@feat:trips|@feat:budget|@feat:reservations` with `--repeat-each=20` on 3 workers: 820 passed, 1 failed, with the transit scenario 20 of 20 and the budget recalculation scenario 20 of 20. The failure was an unrelated reservations scenario, logged in its own entry below.
  Budget lead, not established: delaying every RSC refresh by 1.5 s or 4 s did not break "Recalculated conversions persist after changing trip currency" (2 of 2 each), so refresh lag is ruled out. The Recalculate button renders in both the USD and EUR states, so a missing button is unlikely. Remaining suspect: `waitForApiResponse` is armed before the click with a 5 s default, so the click's actionability wait plus the recalculate POST must both fit inside 5 s under load. Next step: capture the error text from the next full-run failure (a timeout on `waitForResponse` confirms this) before changing the step.
  completed: 2026-12-15 on `story/test-debt-and-flakes` for the budget scenario (the third failure made the repeat rule apply). Not reproduced: 16 of 16 at 4 workers and the whole `@feat:budget` feature x4 at 6 workers (`PLAYWRIGHT_REPEAT_EACH`, new in `playwright.config.ts`, browser project only), so the error text was never captured. Hardened the one suspect: the `I recalculate budget conversions` wait, armed before the click, now has 15 s instead of the 5 s default (`budget.steps.ts`). 14.14's full run is the watch; a fourth failure with the new timeout means the cause is elsewhere.
- source_plan: `fix/trip-edit-sheet-stale-draft` (load run, 2026-11-26)
  summary: `reservations.feature` "A lodging reservation and its budget survive reload until the lodging is deleted" failed once in 20 repeats under 3-worker load, at "And I edit the reservation provider to \"Revised Hotel Name\"".
  evidence: Strict-mode violation: two `Provider` textboxes matched, the row's inline input (`reservation-row-…` `textbox "Provider"`) and an empty `#reservation-provider` (`textbox "Provider *"`) from the add-reservation form, which was still mounted or opening at that moment. Not investigated. A likely fix is to scope the step's locator to the reservation row, or to wait for the form to close first.
  completed: 2026-12-15 on `story/14-14-verify-the-phone-flow`, after a second failure in the full-suite run (repeat-failure rule). The step's `Provider` locator matched the row input and the add form's `Provider *` input by substring; it is now scoped to the `reservation-row-` element with `exact: true` (`reservations.steps.ts`). `@feat:reservations` passes 29 of 29.
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-search-and-retrieve-locations-through-the-api-plan.md`
  summary: Log a safe provider failure detail for /api/v1 routes that wrap third-party errors.
  evidence: errorResponse logs only the error name, so a missing Mapbox token, timeout, provider 4xx and bad coordinates look identical to a self-hoster; the former server actions logged the message. Any added log must not include tokens or request URLs.
  completed: 2026-11-29 on `story/8-7-refactor-sweep`; a failed location search or retrieve, destination lookup or cover search logs one line naming the service and a cause (`not configured`, `timed out`, `HTTP <status>`, `unexpected response` or `request failed`), never an error message (`describeProviderFailure`, `src/lib/services/mapbox.ts`). Responses and `errorResponse` logging are unchanged, so a route that answers 500 still logs its `[api] Unexpected error` line too. Tests: `mapbox.test.ts` and the "failure logging" blocks in `locations.test.ts` and `cover-search.test.ts`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-search-and-retrieve-locations-through-the-api-plan.md`
  summary: Cap the location search query at Mapbox's 256-character limit.
  evidence: The contract and location inputs allow 300 (FIELD_LIMITS.locationAddress); Mapbox documents 256 for the Search Box suggest query, so 257-300 characters spend budget and return 500. The former actions forwarded any length.
  completed: 2026-11-27 on `story/8-1-locations-search-api`; the contract caps `query` at 256 (`MAX_LOCATION_SEARCH_QUERY_LENGTH`), the typeahead searches the first 256 characters of a longer address, which still saves up to 300, and the cover search input stops at 256. Tests: `contract/locations.test.ts`, `search/route.test.ts`, `use-location-autocomplete.test.tsx`, `cover-location-search.test.tsx`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-search-and-retrieve-locations-through-the-api-plan.md`
  summary: Share the Mapbox location types, coordinate schema and timeout wrapper between locations.ts and cover-search.ts.
  evidence: Both services declare the same administrative type list, coordinate tuple and 10 s abort handling; a change to one will drift from the other.
  completed: 2026-11-29 on `story/8-7-refactor-sweep`; `src/lib/services/mapbox.ts` holds the one definition of the administrative types, the coordinate schema and the 10 s timeout, used by `locations.ts`, `cover-search.ts` and, for the timeout, the static tile route. Tests: `mapbox.test.ts`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-search-and-retrieve-locations-through-the-api-plan.md`
  summary: Before story 8.5 moves the cover typeahead onto the endpoints, guard it against parallel requests.
  evidence: cover-location-search.tsx applies any retrieve that resolves, re-searches the picked name if the retrieve takes over 300 ms, and rotates the session token only on success; serial server actions currently mask the first two.
  completed: 2026-11-29 on `story/8-7-refactor-sweep`; covered by the four story 8.5 entries below (duplicate search, superseded retrieve, token rotation, blank label). Tests: `cover-location-search.test.tsx`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-search-and-retrieve-locations-through-the-api-plan.md`
  summary: Close cover search suggestions when the input drops below two characters.
  evidence: The search effect returns early without clearing suggestions, so stale options stay selectable; unchanged from the former search tab.
  completed: 2026-11-29 on `story/8-7-refactor-sweep`; an edit that leaves fewer than two characters closes the list. Tests: "closes the suggestions when the input drops to ..." in `cover-location-search.test.tsx`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-schedule-conflicts-through-the-api-plan.md`
  summary: The schedule-conflict hook posts every day event, so a day with a reservation-linked event shows no conflicts at all.
  evidence: Linked events have `linked-<uuid>` ids (`src/lib/linked-events.ts`) that the v1 contract rejects with 400, which the hook turns into no conflicts; legacy also failed on them. The same unfiltered body counts unrouted events toward the 100-event cap and routing budget. Medium; posting only located, timed, persisted events with a linked-reservation test should settle it.
  completed: 2026-11-28 on `story/8-3-schedule-conflicts`; `use-schedule-conflicts.ts` posts only events with coordinates, `startAt` and `endAt`, and queries only when two remain. Plan: `plan-8-3-linked-event-conflicts.md`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-event-distance-through-the-api-and-remove-legacy-routing-han-plan.md`
  summary: Prune or bound `route_cache`, which keeps travelers' live origin coordinates indefinitely.
  evidence: Nothing in `src/` deletes `route_cache` rows; 24 hours is only the reuse window, and distance lookups key rows on the traveler's current position. Predates story 8.4.
  disposition: 2026-11-29 — deferred by decision; pruning needs its own retention decision. Still open: `src/lib/route.ts` only reads and upserts `routeCache`, and nothing in `src/` deletes from it.
  completed: 2026-11-29 on `fix/epic-8-deferred-work`; rows are reused for 24 h (`ROUTE_CACHE_TTL_MS`) and deleted by the next maintenance pass after that (throttled by `ACTIVITY_MAINTENANCE_INTERVAL_HOURS`, max 20 batches per pass). The shared maintenance pass runs `purgeExpiredRouteCache` (`src/lib/route-cache-retention.ts`) in bounded batches, backed by `route_cache_fetched_at_idx` (`drizzle/0016_glamorous_the_hood.sql`). Plan: `plan-epic-8-deferred-work.md`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-event-distance-through-the-api-and-remove-legacy-routing-han-plan.md`
  summary: Fix the transit routing profile so uncached transit lookups are not always unavailable.
  evidence: `src/lib/route.ts` maps transit to `mapbox/transit` inside a URL that already has `mapbox/`; Mapbox Directions also documents no transit profile. Predates story 8.4.
  completed: 2026-11-29 on `story/8-7-refactor-sweep`, for the wasted call only; an uncached transit lookup now returns `unavailable` without calling Mapbox, and a fresh cached row is still returned. Transit routing stays unavailable (Directions has no transit profile) and no other profile stands in for it. Tests: `route.test.ts`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-event-distance-through-the-api-and-remove-legacy-routing-han-plan.md`
  summary: Confirm the reservation drawer in the app-activity budget-and-reservation E2E step cannot be reset after it first appears.
  evidence: Maybe-false, medium if true. The retry now reopens until "Provider *" is visible but fills outside the loop; repeated affected runs under load would settle it.
  completed: 2026-11-29 on `story/8-7-refactor-sweep`; observed twice (an affected run, then a feature run), and the budget-and-reservation scenario reloaded the whole page (document requests for `?tab=budget`, then `?tab=res`) after the Reservations tab click, in all four traced runs. The step now loads `?tab=res` afresh before opening the drawer, in `tests/e2e/steps/app-activity.steps.ts`. Six feature runs passed (32/32 each) with no reload between tab load and save.

- source_plan: epic-locations-routing-api/story-move-the-cover-picker-to-the-location-endpoints-plan.md
  summary: Suppress a duplicate cover search while the selected location is being retrieved.
  evidence: The programmatic input update can schedule a search with the token used by a pending retrieve.
  completed: 2026-11-29 on `story/8-7-refactor-sweep`; the picked name is not searched for until the input is edited, including a search already debounced or in flight when the pick leaves the value unchanged. Tests: `cover-location-search.test.tsx`.
- source_plan: epic-locations-routing-api/story-move-the-cover-picker-to-the-location-endpoints-plan.md
  summary: Ignore cover location retrieves superseded by a later selection.
  evidence: Either completion currently applies its location regardless of selection order.
  completed: 2026-11-29 on `story/8-7-refactor-sweep`; only the latest pick applies its retrieve, success or failure, and a later edit also discards it, auth redirect included. Tests: "a superseded retrieve that ..." in `cover-location-search.test.tsx`.
- source_plan: epic-locations-routing-api/story-move-the-cover-picker-to-the-location-endpoints-plan.md
  summary: Review cover location session token rotation after a failed retrieve.
  evidence: The picker retains its token after errors even if the provider processed the retrieve.
  completed: 2026-11-29 on `story/8-7-refactor-sweep`; the token rotates at the pick, so the retrieve uses the search's token and the next search a new one whether or not the retrieve succeeds. Tests: `cover-location-search.test.tsx`.
- source_plan: epic-locations-routing-api/story-move-the-cover-picker-to-the-location-endpoints-plan.md
  summary: Handle blank provider location labels in cover search.
  evidence: A provider suggestion with an empty name and context is rendered as a blank option.
  completed: 2026-11-29 on `story/8-7-refactor-sweep`; suggestions with a blank `placeName` are dropped before the list is cut to five. Tests: `cover-location-search.test.tsx`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-serve-static-map-covers-through-the-api-plan.md`
  summary: Give the Mapbox static tile fetch in `src/app/api/v1/maps/static/route.ts` a timeout and abort it when the client disconnects.
  evidence: The fetch passes no signal (carried over from the old route), so a stalled Mapbox call is held until the runtime default instead of returning 502, while location lookups time out at 10 s.
  completed: 2026-11-29 on `story/8-7-refactor-sweep`; a tile fetch with no response headers after 10 s is 502 `upstream_error` and logs `timed out`, and the request's abort signal stops the upstream fetch and its body. Documented in `docs/api-v1.md`. Tests: `maps/static/route.test.ts` (service-level; no E2E disconnects a real client).

- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-serve-static-map-covers-through-the-api-plan.md`
  summary: Make `isMapTileCover` in `src/lib/url-policy.ts` refuse blank coordinates, matching the tile route.
  evidence: A cover PUT with `lat=%20` is accepted because `Number(" ")` is 0, but the tile route answers 422, so the saved cover never renders; predates story 8.6.
  completed: 2026-11-29 on `story/8-7-refactor-sweep`; `isMapTileCover` refuses a blank `lat` or `lng`, so the write is the existing 422. A cover already saved that way is not rewritten. Tests: `url-policy.test.ts`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-serve-static-map-covers-through-the-api-plan.md`
  summary: Stabilize the `template-reuse` E2E scenario step that waits for the inserted checklist in day 1.
  evidence: It failed once in a full-suite run (day 1 still showed 0 stops 15 s after the create POST) and passed alone on rerun; story 8.6 touches no checklist or packing code.
  disposition: 2026-11-29 — retained as an unreproduced test-only finding. The story 8.5 full run recorded the same packing-template reuse timeout once; both passed alone and no cause is established.
  superseded: 2026-11-30 — cause diagnosed as a product bug; tracked by the `source_plan: none` entry "Fix the trip page's refresh stall".

- source_plan: none
  summary: Fix the trip page's refresh stall when a URL change lands on an in-flight `router.refresh()`, then remove `@fixme` from the `template-reuse` scenario.
  evidence: |
    Product bug, not a test flake (diagnosed 2026-11-30). A `pushState`/`replaceState` (tab switch), back/forward or `router.push` during a pending refresh makes Next mark it discarded (`next/dist/client/components/app-router-instance.js`, `dispatchAction`/`handleResult`) and never settle the promise it passed to `startTransition`. The `useTransition` around our `router.refresh()` (`use-live-refresh.ts`, `use-api-mutation.ts`, `use-refresh-after-write.ts`) stays pending forever, so `src/lib/refresh-coordinator.ts` never advances and every later refresh on the page waits until reload: saved edits and live updates stop appearing.
    Repro: the `template-reuse` scenario with Chromium CPU throttled 8x (CDP `Emulation.setCPUThrottlingRate`) fails every run; full-suite load hits it in every recent full run. Instrumented timeline: live refresh starts after the pull, tab-switch `pushState` lands ~1 s later, the live refresh never settles, the checklist POST's refresh stays queued.
    Fix options: (1) patch Next so a discarded action settles its promise with the current state (fixes every trigger and hook; re-check on each Next bump; report upstream); (2) app-level recovery: the coordinator detects discards and re-runs the refresh, and the hooks stop relying on `isPending`; (3) defer our own history writes until the queue is idle: covers only tab switches, and the late write collapsed day 1 in the throttled scenario.
    Partial option-3 attempt and the throttled regression scenario are in the local stash "template-reuse: partial queueHistoryWrite fix + throttled regression scenario (refresh discard stall)" on `fix/template-reuse-flake`.
    Separate test-only bug: `the template {string} holds exactly ...` (`save-trip-as-template.steps.ts`) looks templates up by name across all users, so parallel copies of a scenario collide (seen with `--repeat-each`).
  completed: 2026-12-15 on `chore/close-deferred-work`; reproduced on Next 16.4.6, where no Next patch fixed it; the refresh coordinator now releases a refresh that a history change lands on, and `useApiMutation`'s `isPending` ignores the refresh transition. Tests: `refresh-coordinator.test.ts`, `use-api-mutation.test.tsx`, the throttled `template-reuse` scenario (10 of 10; `@feat:template-reuse|reservations|budget` 341 of 341 over 10 repeats on 3 workers). Upstream: vercel/next.js#100489.

- source_plan: none
  summary: Stabilize the `reservations` scenario "A lodging reservation and its budget survive reload until the lodging is deleted", whose currency-button click timed out under full-suite load.
  evidence: Full run on `fix/template-reuse-flake` (2026-11-30, 4 workers): `budget.steps.ts:154` click on the budget dialog's `Currency:` button resolved the element but never completed within 30 s. Passed 3 of 3 alone. Unrelated to that branch (E2E runner flag and a skipped scenario). Cause unverified; the dialog may still be animating or covered when the click fires.
  recurrence: 2026-12-08 on `story/13-4-end-sessions-on-user-sessions` (full run, same click). The log shows the button found but not stable, a same-URL navigation (`?tab=budget`), then the button detached and never back, so the edit sheet most likely closed or remounted under the click. 15 of 15 repeats passed, and 3 of 3 with every RSC request delayed 1.5 s after the expense save, so a late refresh alone does not trigger it. Cause still unverified; next step is a trace of a failing run to see what removes the sheet.
  completed: 2026-12-15 on `chore/close-deferred-work`; did not recur once the stall was fixed: 10 repeats on 3 workers, no failure.

- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-refactor-sweep-plan.md`
  summary: Log a safe cause when a Directions lookup fails.
  evidence: Medium. `src/lib/route.ts` returns `unavailable` for a missing token, timeout, provider status or thrown error without logging, so a self-hoster cannot tell them apart. Predates story 8.7.
  completed: 2026-11-30 on `fix/epic-8-logging-cover-search`; each failed walk or drive lookup logs `[maps] Directions lookup failed:` with `HTTP <status>`, `timed out`, `unexpected response` or `request failed`, and a missing token logs `not configured` once per process. A transit miss logs nothing. Tests: `route.test.ts`. Plan: `plan-epic-8-logging-cover-search.md`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-refactor-sweep-plan.md`
  summary: Log `not configured` when the static tile route has no Mapbox token.
  evidence: Low. The route throws a plain `Error`, so `errorResponse` logs only the error name. Predates story 8.7.
  completed: 2026-11-30 on `fix/epic-8-logging-cover-search`; the route logs `[maps] Map tile request failed: not configured` before the unchanged 500. Tests: `maps/static/route.test.ts`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-refactor-sweep-plan.md`
  summary: Make the trip creation cover failure log safe.
  evidence: Low. `generateTripCover` logs the whole error, message and cause included, and a failed cover search there now logs that line after the safe `[unsplash]` one. Predates story 8.7.
  completed: 2026-11-30 on `fix/epic-8-logging-cover-search`; failures log `[covers] Trip cover failed:` with `HTTP <status>`, `timed out`, `not configured` or `request failed`, and a missing token skips the tile fetch. Tests: `trip-cover-generation.test.ts`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-refactor-sweep-plan.md`
  summary: Close cover search suggestions when the input returns to the active location's query.
  evidence: Low. The search effect returns early without clearing, so the list for the previous text stays selectable. Predates story 8.7.
  completed: 2026-11-30 on `fix/epic-8-logging-cover-search`; an edit back to the active location's query clears the suggestions and the highlight. Tests: "closes the suggestions when the input returns to the active location's query" in `cover-location-search.test.tsx`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-refactor-sweep-plan.md`
  summary: Raise the cover search input to the 44px target.
  evidence: Low. `cover-location-search.tsx` gives the combobox 8px vertical padding on 0.875rem text and no minimum height. Predates story 8.7.
  completed: 2026-11-30 on `fix/epic-8-logging-cover-search`; the input has `min-h-11` (44px). Tests: `cover-location-search.test.tsx`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-refactor-sweep-plan.md`
  summary: Move the `app-activity` reservation provider fill inside the drawer `toPass` loop.
  evidence: Medium. In the story 8.7 affected run the drawer was reset after "Provider *" appeared and `provider.fill` timed out; the scenario passed alone. See the story 8.4 entry's 2026-11-29 disposition.
  disposition: 2026-11-29 — superseded; refilling inside the loop still failed when the reload landed before Save. Fixed by loading the tab afresh (see the story 8.4 drawer entry).
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/story-refactor-sweep-plan.md`
  summary: Find why switching trip tabs right after saving an expense can reload the whole page.
  evidence: Medium, cause unverified. In four traced E2E runs the page issued document requests for `?tab=budget` then `?tab=res` after the Reservations tab click that followed an expense save, which closes any open drawer. Suspected: a router refresh still pending when `handleTabChange` calls `history.pushState`. Settle it by reproducing by hand and tracing what triggers the navigation.
  completed: 2026-12-15 on `chore/close-deferred-work`; did not recur once the stall was fixed (341 of 341 over 10 repeats on 3 workers); no separate cause established.
- source_plan: `_bmad-output/initiative-mobile-api/plan-epic-8-deferred-work.md`
  summary: Close the epic 8 logging and cover search items D2–D6 (safe Directions failure log, static tile `not configured` log, safe trip cover log, close cover suggestions on return to the active query, 44px cover search input).
  evidence: Split from the epic 8 deferred-work plan on 2026-11-29 so `route_cache` retention ships alone; each item keeps its original story 8.7 entry above.
  completed: 2026-11-30 on `fix/epic-8-logging-cover-search`; D2–D6 closed, see each story 8.7 entry above. Plan: `plan-epic-8-logging-cover-search.md`.
- source_plan: `_bmad-output/initiative-mobile-api/plan-epic-8-deferred-work.md`
  summary: Investigate (time box ~2 h) and fix only an established cause for the full-page reload when switching trip tabs right after saving an expense (D7).
  evidence: Split from the epic 8 deferred-work plan on 2026-11-29; cause unverified, needs reproduction first. See the story 8.7 entry above.
  completed: 2026-12-15 on `chore/close-deferred-work`; did not recur once the stall was fixed (341 of 341 over 10 repeats on 3 workers); no separate cause established.
- source_plan: `_bmad-output/initiative-mobile-api/plan-epic-8-deferred-work.md`
  summary: Run the shared maintenance pass (activity, idempotency and route-cache sweeps) on instances that serve only `/api/v1` traffic or sit idle.
  evidence: `scheduleActivityMaintenance` is called only from `src/app/(app)/layout.tsx` and `src/app/(app)/admin/activity/actions.ts`, throttled to 12 h per process, so an API-only instance never deletes expired `route_cache`, `idempotency_keys` or activity rows. Medium; pre-existing, surfaced by the route-cache retention review.
  disposition: 2026-12-06 — still deferred per the epic 11 decision: not an admin-API cleanup; take it with the API-only deployment work.
  completed: 2026-12-15 on `chore/close-deferred-work` (already done; closed in the deferred-work triage): 14.6 (`8d6a402c`) schedules maintenance from `apiRoute`; an idle instance accrues nothing to sweep.
- source_plan: `_bmad-output/initiative-mobile-api/plan-epic-8-deferred-work.md`
  summary: The `template-reuse` "checklist titled \"Reuse Kit\" should appear in day 1" timeout now recurs in every full-suite run, so it needs a real fix, not a retry.
  evidence: Failed in both full runs on `fix/epic-8-deferred-work` (2026-11-29 and 2026-11-30), after one failure each in stories 8.5 and 8.6; passes alone. Failure snapshot: day 1 still "0 stops" and no checklist after the awaited create POST. The snapshot's day buttons read Fri Jan 1 to Sun Jan 3 while the trip header says Jan 11 to Jan 13, 2027, which may point at how the inserted checklist picks its day. Unverified.
  superseded: 2026-11-30 — cause diagnosed as a product bug; tracked by the `source_plan: none` entry "Fix the trip page's refresh stall".
- source_plan: `_bmad-output/initiative-mobile-api/epic-locations-routing-api/epic-locations-routing-api-retrospective.md`
  summary: Bound Mapbox Directions spend on the routing endpoints by (1) rounding the live origin of distance lookups more coarsely and (2) charging the `mapboxRouting` budget per uncached Directions lookup instead of per request.
  evidence: |
    Epic 8 retro findings L2 and L3 (2026-11-30). Decided: 1 + 2 together; a per-request cap on uncached lookups and loading coordinates from the DB were considered and not chosen (the latter would reverse `docs/decisions/adr-routing-reads-are-post-queries-without-idempotency.md`).
    (1) `src/lib/route.ts:27` keys `route_cache` on coordinates rounded to 6 decimals (~11 cm). The Now Card polls `POST /api/v1/trips/:tripId/routing/distance` every 60 s from the traveler's GPS position, whose jitter makes nearly every poll a cache miss: about one Directions call and one new `route_cache` row (holding a live position) per minute per open Now Card. The #607 sweep deletes at most 20 × 1,000 rows per pass, one pass per 12 h per process (`route-cache-retention.ts:9-10`, `activity-maintenance.ts:47`), so busy instances can outgrow it. Fix: round the origin of distance lookups to about 4 decimals (~11 m) before the cache key and the provider call; leave event-to-event hops at their current precision unless measurement says otherwise.
    (2) `day-summary/route.ts:18` and `conflicts/route.ts:18` spend one `mapboxRouting` token (120/min, `rate-limit.ts:19`) per request, but `resolveDayHopRoutes` (`route.ts:219-229`) routes up to 99 hops at once, each with a possible second walk lookup (`resolveHopRoute`, `route.ts:185-200`), on client-posted coordinates: up to 198 Directions calls per request, about 23k per minute per user. Fix: spend the budget per uncached provider lookup (cache hits and shared in-flight lookups cost nothing); when the budget runs out mid-request, the remaining hops answer `unavailable` rather than the whole request failing. Keep the public contract unchanged; document the per-lookup charge in `docs/api-v1.md` (rate-limit table and Routing section).
    Tests: `route.test.ts` (origin rounding into one cache key; per-lookup charge, cache hit free, budget exhaustion mid-day), the three `routing/*/route.test.ts` files, and `rate-limit` tests if the limiter needs a weighted spend. Schedule before epic 14 (mobile contracts).
  completed: 2026-12-01 on `fix/routing-mapbox-spend`; distance origins are rounded to 4 decimals and `mapboxRouting` is charged per Mapbox Directions call. Plan: `_bmad-output/initiative-mobile-api/plan-routing-mapbox-spend.md`.
- source_plan: `_bmad-output/initiative-mobile-api/plan-routing-mapbox-spend.md`
  summary: Eight `api.feature` checklist lifecycle scenarios fail on a hard-coded "Fri, Jan 1" day button.
  evidence: `tests/e2e/api-support.ts:82` matches `/Fri, Jan 1 .*stops/`, but `E2E_TRIP_START_DATE` is the first day of the month after next (UTC), 2027-02-01 since 2026-12-01 UTC. Failed in the 2026-11-30 full run that crossed that boundary; not rerun. High: should fail on every branch until the month turns again.
  completed: 2026-12-01 in PR #611 (`fix/e2e-date-dependent-scenarios`).
- source_plan: `_bmad-output/initiative-mobile-api/plan-routing-mapbox-spend.md`
  summary: `linked-events` "Reservation before trip startDate" fails while the UTC month and the local month differ.
  evidence: `selectCalendarDate` in `tests/e2e/steps/linked-events.steps.ts` counts month steps from `getUTCMonth()` while the calendar opens on the local month. Failed once in the 2026-11-30 run; cause read from code, not reproduced. Low: month-boundary hours only.
  completed: 2026-12-01 in PR #611 (`fix/e2e-date-dependent-scenarios`).

- source_plan: `_bmad-output/initiative-mobile-api/epic-profile-api/story-edit-profile-fields-through-the-api-plan.md`
  summary: Split `preferences-section.tsx` (~394 lines) and `identity-section.tsx` (~269 lines) below the ~250-line component guideline.
  evidence: plan-reviewer flagged both as oversized; story 9.1 only swapped the save call, so splitting was out of scope.
  completed: 2026-12-02 in story 9.5. Preferences use a typed draft and sparse PATCH builder. Identity delegates photo preview, mutations, and focus restoration to the route-local photo editor. Both original components are below 250 lines.

- source_plan: `_bmad-output/initiative-mobile-api/epic-profile-api/story-refactor-sweep-plan.md`
  summary: Preserve dirty tracking for preference edits made while a save is pending.
  evidence: Save success clears the section's dirty flag while other controls remain editable. The same callback existed before story 9.5.
  completed: Story 9.5 now compares edits made in flight with the submitted draft and saves any remaining changes separately.

- source_plan: `_bmad-output/initiative-mobile-api/epic-profile-api/story-refactor-sweep-plan.md`
  summary: Prevent selecting a warning threshold that leaves no valid danger threshold.
  evidence: A 100% warning clamps danger to 100%, and the service rejects equal thresholds. This option existed before story 9.5.
  completed: Story 9.5 caps Warning at 90%. Danger can still reach 100%.

- source_plan: `_bmad-output/initiative-mobile-api/epic-profile-api/epic-profile-api-retrospective.md`
  summary: Profile API guard parity — bring the 9.1/9.3 guards up to the fixes 9.4 made for companions, and fix the whitespace-name crash. Schedule before epic 10 edits the profile files.
  evidence: |
    Epic 9 retro L1, L2, L3, L8, L9 (2026-12-02), each confirmed in the tree at `feb412b6`.
    L1: `hasNoNullCharacter` (`src/lib/api/contract/profile.ts:107-130`) covers companion fields only; profile `name` (:32), `passportNationality` (:64), loyalty `programName`/`memberNumber` (:162-163) and wishlist `name` (:183) let `\0` reach Postgres (22021), answered as 500, against 9.3's "422, never 500". Extend the `it.each` at `contract/profile.test.ts:94`.
    L2: `src/lib/services/profile.ts:47-50` checks the travel-document key before `withIdempotency` (a keyed retry after the key is removed gets 422, not its stored 200) and names only `passportNumber` when both numbers are sent. Share `checkDocumentKey` (`companions.ts:35-40`) and call it inside `mutate`; replace the `not.toHaveBeenCalled()` pin at `profile.test.ts:105`.
    L3: `getInitials` (`src/app/(app)/profile/identity-section.tsx:21-27`) throws on a whitespace-only display name (`" ".trim().split(/\s+/)` is `[""]`), crashing Profile. Predates the epic.
    L8: pin the avatar rate limit after both validators with a mismatched-bytes rate-limit test (`profile-avatar.test.ts:125`), and say in `docs/api-v1.md:275` that a decode-failure 422 spends the budget.
    L9: companion endpoint headers use `|` not `·` (`docs/api-v1.md:311,319,327`); thresholds are integers (contract `:26`) but documented as "0–100" (`:265`); `UpdateUserProfilePatch` (`src/data/types.ts:536`) is unreferenced.
  completed: 2026-12-02 on `fix/profile-api-guard-parity`, for L1-L3 only. Every free-text profile, loyalty, wishlist and companion field refuses NUL with 422 (`contract/profile.test.ts`); `assertTravelDocumentsKey` is shared by both services, runs inside `mutate` after the replay lookup and names every sent number (`profile.test.ts`, `companions.test.ts`); `getInitials` falls back to the username initial (`identity-section.test.tsx`). Plan: `_bmad-output/initiative-mobile-api/plan-profile-api-guard-parity.md`. L8 and L9 completed 2026-12-02 on `fix/profile-api-l8-l9`: `profile-avatar.test.ts` pins the avatar rate limit after both validators (mismatched bytes spend nothing, a decode failure spends budget; mutation-checked by moving the limiter between the validators), `docs/api-v1.md` says which refusals count toward the limit, documents whole-number thresholds and uses `·` in the companion headers, and the unreferenced `UpdateUserProfilePatch` is deleted from `src/data/types.ts`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-profile-api/epic-profile-api-retrospective.md`
  summary: Profile UI save-race and sparse-patch parity with companions and preferences.
  evidence: |
    Epic 9 retro A6, L4 (2026-12-02). `identity-section.tsx:59` and `passport-section.tsx:65` call `onDirtyChange(false)` on success unconditionally, so edits typed during a save read as clean and the page guard (`page-client.tsx:58-67`) lets the user leave; 9.5's confirmed-draft comparison (`preferences-section.tsx`) is the model. Loyalty and wishlist inputs stay editable while adding, `onSuccess` clears text typed since, and Enter (`loyalty-section.tsx:120-122`, `wishlist-section.tsx:27`) sends during an in-flight add; companions use `readOnly` while pending. `passport-section.tsx:55-66` sends all four document fields on every save (needs the key to edit only nationality; overwrites mobile changes). `isNameDirty` (`identity-section.tsx:36`) compares untrimmed input.
  completed: 2026-12-15 on `story/web-ui-races-accessibility`; identity and passport compare the confirmed draft before clearing dirty, passport sends only changed fields, loyalty and wishlist lock their inputs and ignore Enter while adding, and the name compares trimmed. Tests: `identity-section.test.tsx`, `passport-section.test.tsx`, `loyalty-section.test.tsx`, `wishlist-section.test.tsx`, `profile.feature` "An edit typed while the name saves still blocks leaving".

- source_plan: `_bmad-output/initiative-mobile-api/epic-profile-api/epic-profile-api-retrospective.md`
  summary: Profile API limits — decide before epic 14 (mobile contracts), since each changes the public contract.
  evidence: Epic 9 retro L5-L7 (2026-12-02). Profile `passportNumber`, `passportNationality`, `knownTravelerNumber` (`contract/profile.ts:58,64-65`) are not trimmed or blank-to-null like companion fields (`nullableCompanionText`, :102-108). Loyalty and wishlist have no per-user cap (`profile-lists.ts:72-85`, `:180-187`) while companions cap at `MAX_COMPANIONS`; `GET /me` returns all rows unpaginated. Companion `username` has no length limit (`contract/profile.ts:130`, `docs/api-v1.md:313`).
  completed: 2026-12-13 by story 14.7: profile document fields trim and store blank as null, loyalty numbers cap at 50 (`MAX_LOYALTY_NUMBERS`), wishlist destinations at 100 (`MAX_WISHLIST_DESTINATIONS`), companion `username` at `USERNAME_MAX_LENGTH`; limits apply on write only, `GET /me` stays unpaginated. Tests: `contract/profile.test.ts`, `profile-lists.test.ts`, `api-profile.feature`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-profile-api/epic-profile-api-retrospective.md`
  summary: Two unit-test flakes made coverage pass only on retry.
  evidence: Story 9.5's first coverage run failed an unchanged trip-notes focus assertion; story 9.6's failed an unchanged setup-link dialog assertion (plans, Verification). Both passed on retry; cause not investigated.
  completed: 2026-12-06 — completed on `story/11-9-refactor-sweep`: the setup-link dialog test passed 20 of 20 consecutive runs after the story 11.8 rewrite; the trip-notes assertion has not recurred. Reopen if either flakes again.

- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/story-enroll-in-mfa-through-the-api-plan.md`
  summary: MFA code throttle is checked before the transaction and failures recorded after it, so parallel guesses can exceed the attempt budget.
  evidence: Same shape in the removed confirmMfaEnrollment and in changeMfa; fix belongs in auth-throttle design, not this story (unverified severity: medium).
  disposition: 2026-12-03 — completed on `story/10-7-refactor-sweep`; `reserveAttempt` (`auth-throttle.ts`) counts each credential attempt under the key's row lock before it is verified, in `confirmMfaEnrollment`, `changePassword`, `withSecondFactor` and `deleteAccount`; a correct attempt clears the count. Tests: `auth-throttle.test.ts`, `account-security.test.ts` ("reserve-then-settle throttling"), `api-account-security.feature` ("Parallel wrong current passwords", mutation-checked: 10 checked without the reservation, at most 5 with it).
- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/story-enroll-in-mfa-through-the-api-plan.md`
  summary: A lost confirm response leaves MFA on with recovery codes unrecoverable and no documented recovery path.
  evidence: Confirm ends the session in the same request, so a retry is 401; needs a product decision (regenerate codes after sign-in vs. re-deliverable codes).
  disposition: 2026-12-03 — deferred by decision: product choice. Current path: sign in (session ended, MFA on) and regenerate through `POST /me/mfa/recovery-codes`; document that in the self-hosting docs when epic 14 fixes the mobile contract.
  completed: 2026-12-13 by story 14.7: the sign-in then `POST /me/mfa/recovery-codes` path is documented in `docs/self-hosting.md` (Recovering an account).
- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/story-enroll-in-mfa-through-the-api-plan.md`
  summary: POST /api/v1/me/mfa has no per-account limit beyond the generic API rate limit.
  evidence: Each call writes a pending secret and renders a QR code; the confirm endpoint has the mfa throttle, start does not.
  disposition: 2026-12-03 — deferred by decision: the generic `api` rate limit bounds it and each call only overwrites one pending secret; add a per-account budget only if abuse shows up.
  discarded: 2026-12-15 — the 2026-12-03 decision stands: the generic `api` limit bounds it and each call only overwrites one pending secret. No abuse signal exists.

- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/story-regenerate-recovery-codes-and-turn-off-mfa-through-the-api-plan.md`
  summary: Regenerating recovery codes and turning MFA off record no activity event.
  evidence: The old `changeMfa` server action recorded none either, so this is carried over, not new; both are security-relevant and `confirmMfaEnrollment` also records none.
  disposition: 2026-12-03 — deferred by decision: new activity event types are a public activity-feed change (events, types, docs); take it with epic 12 admin/activity work. 2026-12-04 — rerouted to epic 11 (admin API), which owns activity operations; epic 12 is web API cleanup.
  completed: 2026-12-06 — completed by story 11.5 (`8d61d0c7`).
- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/story-regenerate-recovery-codes-and-turn-off-mfa-through-the-api-plan.md`
  summary: The `mfa` failure budget checks the throttle before the transaction and records the failure after it, so parallel wrong guesses can pass the check together.
  evidence: Same pattern as `changeMfa`, `confirmMfaEnrollment` and `changePassword`; unverified how many guesses a burst gets (disable serialises on the app lock, regenerate on the version lock). Fix would be a shared change to the throttle helpers.
  disposition: 2026-12-03 — completed on `story/10-7-refactor-sweep`; same `reserveAttempt` change; see the entry above.
- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/story-regenerate-recovery-codes-and-turn-off-mfa-through-the-api-plan.md`
  summary: The mfa.feature regenerate scenario spends its only seeded recovery code as the factor, so it never tries a second unused old code.
  evidence: `replaceRecoveryCodes` deletes every code for the user and is unchanged here; a seed with two old codes would prove replacement end to end.
  disposition: 2026-12-03 — deferred by decision: `replaceRecoveryCodes` deletes every row for the user and has its own tests; story 10.8's end-to-end pass may seed two old codes.
  completed: 2026-12-15 on `story/test-debt-and-flakes`; the `mfa.feature` regenerate scenario now seeds a second recovery code nothing spends and asserts it is refused after regeneration (`mfa.steps.ts`). `@feat:mfa` passes 8 of 8.

- source_plan: epic-account-security-api/story-delete-the-account-through-the-api-plan.md
  summary: Bound account deletion's post-commit storage cleanup so it cannot delay the success response and session cookie expiry indefinitely.
  evidence: The shared cleanup helper awaits storage deletes after the account transaction commits. Both the old profile action and the API wait for that helper before signing out.
  disposition: 2026-12-03 — completed on `story/10-7-refactor-sweep`; `runAccountDeletionEffects` stops waiting for stored-file deletes after `STORAGE_CLEANUP_TIMEOUT_MS` (5 s) and logs a warning; the deletes keep running. Shared with admin deletion. Test: `account-deletion-effects.test.ts`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/story-refactor-sweep-plan.md`
  summary: Sibling of 10.6's JSON-only guard: `/me/password`, `/me/mfa/confirm`, `/me/mfa/recovery-codes` and `/me/mfa/disable` do not set `requireJsonBody`.
  evidence: Setting it changes malformed-JSON answers from 400 `bad_request` to 422 `validation_failed` and stops multipart passing the CSRF check, a public contract change the sweep may not make.
  disposition: 2026-12-03 — deferred to epic 14 (mobile contracts), which decides error-shape changes together.
  completed: 2026-12-13 by story 14.7: one rule in `apiRoute` (malformed JSON or non-object body is 400 `bad_request`, a failed field 422, multipart only where `endpoint.multipart` is declared, else 403); `requireJsonBody` removed. Tests: `route.test.ts`, `json-body-errors.test.ts`, `api.feature`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/story-refactor-sweep-plan.md`
  summary: Sibling of 10.6's stale-version-before-bcrypt check: `changePassword` hashes the new password before the version lock.
  evidence: Intentional (hash outside the transaction, version checked under the lock) and recorded in story 10.3's design notes; a revoked session costs one wasted hash.
  disposition: 2026-12-03 — rejected, no change.
- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/story-refactor-sweep-plan.md`
  summary: Sibling of 10.6's route auth coverage: sibling `/me` route tests mock `apiRoute` and do not assert the 401 and enrollment refusals.
  evidence: Refusal is enforced once in `apiRoute` (`route.test.ts`) and exercised end to end by `api-account-security.feature`; only the delete route test runs the real wrapper.
  disposition: 2026-12-03 — rejected, no change.
- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/story-refactor-sweep-plan.md`
  summary: Fixed siblings: account-security transactions now use `guarded` (`guardTransactionDeadline`), and `mfa-enrollment.tsx` uses `authRedirectPath`.
  evidence: Siblings of 10.6's deadline guard and 10.4's lost-session handling.
  disposition: 2026-12-03 — completed on `story/10-7-refactor-sweep`. Tests: `account-security.test.ts` ("request deadline"), `mfa-enrollment.test.tsx`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/story-refactor-sweep-plan.md`
  summary: Post-commit throttle clearing that throws returned a 500 for a change that had committed (story 10.3 deferred it, 10.5 rejected it).
  evidence: `clearFailures` ran after the transaction in `changePassword`, `confirmMfaEnrollment`, `withSecondFactor` and `deleteAccount`.
  disposition: 2026-12-03 — completed on `story/10-7-refactor-sweep`; `clearAttempts` logs and continues, and `recordFailure` is no longer called after commit. `endApiSession` failing after commit is left throwing: the version bump already revokes the session and swallowing it would leave the cookie set. Tests: `account-security.test.ts` ("still succeeds when clearing the budget fails").

- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/epic-account-security-api-retrospective.md`
  summary: Real-DB parallel-burst coverage for account deletion, MFA confirm, recovery-code regeneration and MFA disable (retro F7).
  evidence: Only change-password had a burst scenario; the others relied on unit tests that mock `reserveAttempt`, and deletion reserves outside `guarded()`.
  disposition: 2026-12-04 — completed on `chore/close-epic-10-final`; four "Parallel wrong …" scenarios in `api-account-security.feature`, the deletion one mutation-checked (10 checked against a budget of 5 with the reservation moved after bcrypt).
- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/epic-account-security-api-retrospective.md`
  summary: The four sign-in, reset, setup and admin-recovery throttles still checked then recorded, the race 10.7 fixed for account security (retro A2, security part).
  evidence: `authorize-credentials.ts`, `password-reset-session.ts`, `account-setup-session.ts`, `admin-recovery-session.ts`.
  disposition: 2026-12-04 — completed in PR #648 (`fix/auth-throttle-race`): `reserveAttempt` before verification, `refundAttempt` for failure-only budgets; `auth.feature` burst scenario. ADR: `docs/decisions/adr-credential-attempts-are-reserved-before-verification.md`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/epic-account-security-api-retrospective.md`
  summary: Duplication inside `account-security.ts` (retro A2, cleanup part): the throttle pre-check plus `LockedOutError` is repeated five times, reset-link voiding SQL is inline in `changePassword` beside the `invalidateResetLinks` helper, the 401 refusal is built inline three times beside `revokedSession()`, and `mfa_policy_unavailable` is built twice.
  evidence: `account-security.ts:97,124,178,288,377`; `:208-210` vs `:246-249`; `:67,81,213` vs `:231`; `:242,387` (line numbers at `984d8eb2`).
  disposition: 2026-12-04 — deferred: behavior-neutral cleanup; take it with epic 12 (web API cleanup) or when epic 11 adds admin session-ending flows to this service.
  completed: 2026-12-06 — completed on `story/11-9-refactor-sweep`: the shared helpers replace the repeated throttle pre-check, revoked-session and policy-unavailable refusals and reset-link voiding, and the file is split into sessions, password and MFA modules behind the `account-security.ts` barrel.
- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/epic-account-security-api-retrospective.md`
  summary: `ApiError` takes eight positional arguments, so callers pass rows of `undefined` (retro A4).
  evidence: `errors.ts:10-21`; `account-security.ts:145-154`.
  disposition: 2026-12-04 — deferred: switch to an options object in epic 12, before more callers appear.
  completed: 2026-12-06 — completed by story 11.1 (`6ecefaeb`): options object.
- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/epic-account-security-api-retrospective.md`
  summary: The account deletion and MFA disable dialogs do nothing when a 200 body fails `sessionEndedPath` (retro F4).
  evidence: `delete-account-dialog.tsx` and `security-section.tsx` (disable) navigate only when the path parses; the account is already deleted or MFA already off, and the next action is 401.
  disposition: 2026-12-04 — deferred: only a proxy rewriting the body triggers it; fall back to `/sign-in` when epic 13 reworks session ending.
  completed: 2026-12-08 by story 13.4 (`story/13-4-end-sessions-on-user-sessions`); both dialogs go to `/sign-in` when the body cannot be read.
- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/epic-account-security-api-retrospective.md`
  summary: The "no legacy server actions behind group C pages" guard scans folders, not imports (retro F6).
  evidence: `group-c-invariants.test.ts` would miss a group C action moved into a shared actions file and imported back.
  disposition: 2026-12-04 — deferred to epic 12, which owns final enforcement that no web data path uses server actions.
  completed: 2026-12-07 by story 12.3; the ESLint `"use server"` allowlist replaces the folder-scan guard.
- source_plan: `_bmad-output/initiative-mobile-api/epic-account-security-api/epic-account-security-api-retrospective.md`
  summary: Confirm that sign-in treats an unknown trusted-device id as a new browser (retro F10 follow-up).
  evidence: Password change, MFA confirm and MFA disable delete every trusted-device row but leave `arrivo_device` set (matches the old server actions).
  disposition: 2026-12-04 — deferred to epic 13 (unified sessions), which replaces device and session handling.
  completed: 2026-12-08 by story 13.4; it already behaved this way, now pinned by `authorize-credentials.test.ts`, `trusted-devices.test.ts` and an `api-account-security.feature` scenario.

- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/story-delete-an-account-as-admin-through-the-api-plan.md`
  summary: Add HTTP-level E2E for admin deletion of another user, pending accounts, last-admin 409 and 503 paths; document 401/429 and retry-after-lost-response guidance for the admin deletion endpoints.
  evidence: Review found new api-admin scenarios only cover self-deletion, stale and non-admin; the rest is covered by mocked route tests only, and docs omit shared failures and lost-response retry ambiguity.
  completed: 2026-12-06 — completed on `story/11-9-refactor-sweep`: `api-admin.feature` deletes another finished user and a pending user over HTTP with scenario-owned users, and `docs/api-v1.md` documents 401, 429, 503 and the lost-response retry. Last-admin 409 and 503 stay on the route tests: the E2E database holds one baseline admin, so a second admin cannot be made without shared fixtures.

- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/story-read-activity-and-set-retention-through-the-api-plan.md`
  summary: Recheck the authenticated session version after acquiring the retention policy write lock.
  evidence: The existing retention store rechecks role and password presence under lock, so a session revoked after initial authentication can still have a write in progress while its account remains an admin.
  completed: 2026-12-06 — completed on `story/11-9-refactor-sweep`: the retention store and its siblings (password policy, role changes, account creation, setup-link regeneration) recheck the session version under the lock; the MFA policy and password-reset stores already did and gained the deadline guard.

- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/story-refactor-sweep-plan.md`
  summary: Native clients sign in and end sessions through web cookie flows; the admin API has no token auth (story 4).
  evidence: Admin endpoints accept the web session only.
  disposition: 2026-12-06 — deferred to epic 13 (unified sessions), which owns native auth.
  completed: 2026-12-10 — completed in story 13.9: sign-in, MFA and sign-out accept `client: "app"` and return tokens, and every `/api/v1` route, admin included, accepts an `Authorization: Bearer` session.
- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/story-refactor-sweep-plan.md`
  summary: The reset-password and setup-link dialogs match a 409 on status alone (story 8).
  evidence: Only 409 `conflict` with `stale` reaches them from these endpoints today.
  disposition: 2026-12-06 — rejected: no second 409 exists for these endpoints; revisit if one is added.
- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/story-refactor-sweep-plan.md`
  summary: `tests/e2e/feature-map.mjs` is about 1,600 lines.
  evidence: Config rather than logic; per-area modules would only move the lines.
  disposition: 2026-12-06 — logged, not split; split per area when it passes 2,000 lines.
  discarded: 2026-12-15 — it is a config file; the entry's own evidence says per-area modules "would only move the lines", and `feature-map.test.mjs` already enforces its correctness. The 2,000-line threshold rule is dropped.

- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/epic-admin-api-retrospective.md`
  summary: Give the admin components one `ApiClientError` mapping helper, and the admin services one safe-revalidate helper (retro AV-2).
  evidence: Ten admin components map errors by hand, and `admin-security.ts` `revalidateAfterSave` and `admin-users.ts` `revalidateUsers` duplicate the revalidate-and-log helper; this is why fixes had to be swept story by story.
  disposition: 2026-12-06 — deferred to epic 12 (web API cleanup).
  completed: 2026-12-07 by story 12.6 (`story/12-6-share-admin-helpers`); the admin components classify through `adminFailure` (`src/lib/api/admin-failure.ts`) and the admin services use `revalidateSafely` (`src/lib/services/revalidate-safely.ts`).
- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/epic-admin-api-retrospective.md`
  summary: Answer an unready app with 503 `app_unavailable` from the security and retention stores, and a missing per-user MFA target with 404 or 409 instead of 403 (retro AV-5, L-3).
  evidence: `password-policy-store.ts`, `activity-retention.ts` and `mfa-policy.ts` return `forbidden` for `!scope.appLocked` while `account-creation.ts` returns `AppUnavailable`; a deleted MFA target reads as "Your admin access changed" while role change answers 404.
  disposition: 2026-12-06 — deferred to epic 14 (contract freeze); both change public answers.
  completed: 2026-12-13 by story 14.7: the three stores return `app-unavailable` (503 `app_unavailable`) and `mfa-policy` returns `not-found` (404 `not_found`) for a missing target user. Tests: `activity-retention.test.ts`, `password-policy-store.test.ts`, `mfa-policy.test.ts`, `admin-security.test.ts`, `admin-activity.test.ts`, `api-admin.feature`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/epic-admin-api-retrospective.md`
  summary: Decide and record whether the admin guard should run before or after the rate limit (retro L-4).
  evidence: `route.ts` runs `requireApiAdmin` (a database read) before `assertWithinRateLimit`, so a non-admin's refused calls never spend their budget; the order was a plan decision with no recorded reason.
  disposition: 2026-12-06 — deferred to a decision; no target epic yet.
  completed: 2026-12-15 on `story/close-service-setup-gaps`; the guard stays before the limit. A refused non-admin spends no budget and costs one indexed read; recorded in `docs/decisions/adr-api-contracts.md` ("Admin guard runs before the rate limit"). Test already in place: `api/route.test.ts`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/epic-admin-api-retrospective.md`
  summary: Show a correct message when the session end fails after a committed admin self-deletion (retro L-6).
  evidence: If `endApiSession` throws after the commit, the route returns 500 and the dialog says "Couldn't delete the account. Try again." for an account that is already gone.
  disposition: 2026-12-06 — deferred to epic 13 (unified sessions), which reworks session ending.
  completed: 2026-12-08 by story 13.4; `endApiSession` no longer fails, so a committed deletion answers 200. This also replaces 10.7's choice to leave it throwing. Test: `session.test.ts`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/epic-admin-api-retrospective.md`
  summary: Normalize or drop Activity deep-link filters the contract rejects, so the next page does not fail (retro L-7).
  evidence: `admin/activity/page.tsx` keeps unreadable `from`/`to` and an unchecked `actor` for the first render; `getActivity` rejects them on the next filter change or page.
  disposition: 2026-12-06 — deferred (low; recoverable by editing the URL).
  completed: 2026-12-15 on `story/web-ui-races-accessibility`; `parseActivityQuery` in `src/lib/activity-deep-link.ts` drops an unreadable `from`/`to`, a non-id `actor`, an unknown type and a bad cursor when the page reads the URL. Test: `activity-deep-link.test.ts`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/epic-admin-api-retrospective.md`
  summary: Add one real-database `session_version` mismatch case for the stores 11.9 changed (retro L-9).
  evidence: The under-lock recheck in account creation, role changes, setup-link regeneration, password policy and retention is proven only against in-memory fakes; only the deletion stores have a real-database case.
  disposition: 2026-12-06 — deferred; add to an existing E2E fixture when one of these stores next changes.
  completed: 2026-12-15 on `story/test-debt-and-flakes`; `admin-account-deletion.feature` "Every admin store refuses a session that has moved on, under its locks" runs account creation, role change, setup-link regeneration, password policy and retention against real Postgres with a stale session version and asserts each answers forbidden and the accounts, app settings and credential authorizations are unchanged. The deletion fixture gained the `credential_authorizations` table.
- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/epic-admin-api-retrospective.md`
  summary: Stop the brief error flash when a per-user or instance MFA policy save redirects to sign-in or enrollment.
  evidence: On redirect, `mfa-policy-settings.tsx` `saveRequirement` returns `unavailable`, so the error shows until navigation completes.
  disposition: 2026-12-06 — deferred (cosmetic).
  completed: 2026-12-15 on `story/web-ui-races-accessibility`; `saveRequirement` answers a redirect with `redirecting`, which the control shows nothing for. Test: `mfa-policy-settings.test.tsx`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/epic-admin-api-retrospective.md`
  summary: Push down the 11.10 end-to-end scenarios that the invariant sweep makes redundant (scenarios 2, 8, 9, 14, 17, 18, 23, 27 and 28).
  evidence: `story-verify-administration-end-to-end-plan.md:131` lists them for removal once the sweep is green; nobody owns the removal.
  disposition: 2026-12-06 — deferred; no owner yet, take with the next admin E2E change.
  completed: 2026-12-15 on `story/test-debt-and-flakes`; the nine scenarios are removed from `api-admin.feature` (matched by name, since the plan's numbers had drifted) and their eight orphaned steps deleted. Each invariant was checked first: the contract-enumerated 403 sweep and `admin-routes-invariant.test.ts` cover the six 403 scenarios; `apiRoute` answers 401 before the admin guard (`route.test.ts`) and eight other API features check signed-out 401; the `Idempotency-Key` refusals are in the add-user, password-reset, setup-link and retention route tests. `@feat:api-admin` passes 25 of 25.
- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/epic-admin-api-retrospective.md`
  summary: Tighten the admin deletion deadline tests: assert the `statement_timeout` value, and cover the late-commit rollback and the preview path.
  evidence: `tests/support/account-deletion-database.ts` logs every non-lock `execute` as `guard`; `account-deletion-admin.test.ts` has no case where the budget expires after the writes.
  disposition: 2026-12-06 — deferred; take with the next change to the deletion stores.
  completed: 2026-12-15 on `story/test-debt-and-flakes`; `account-deletion-admin.test.ts` asserts the `statement_timeout` value is the time left and no more than the budget, covers the preview path (cap before the first lock, spent budget refused before any lock) and a budget that expires after the writes rolls back and is not retried. The fake database records the timeout values.
- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/epic-admin-api-retrospective.md`
  summary: Replace the export-list "module boundary" test with an import-cycle check, and move `pickSuccessor` into the admin module or fix the core module's header.
  evidence: `account-deletion.test.ts` asserts only the export list; `pickSuccessor` in `account-deletion-core.ts` is used by admin deletion alone.
  disposition: 2026-12-06 — deferred to epic 12 (web API cleanup).
  completed: 2026-12-07 by story 12.6 (`story/12-6-share-admin-helpers`); `account-deletion-cycle.test.ts` replaces the export-list test and `pickSuccessor` lives in `account-deletion-admin.ts`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/epic-admin-api-retrospective.md`
  summary: Share one `UUID_PATTERN` and one retryable-SQLSTATE check across the account stores.
  evidence: Copies remain in `password-reset-issuance.ts`, `account-deletion-admin.ts` and `account-deletion-core.ts`.
  disposition: 2026-12-06 — deferred to epic 12 (web API cleanup).
  completed: 2026-12-07 by story 12.6 (`story/12-6-share-admin-helpers`); the stores use `isUuid` (`src/lib/validation-limits.ts`) and `isRetryableTransactionError` (`src/lib/sql-state.ts`).
- source_plan: `_bmad-output/initiative-mobile-api/epic-admin-api/epic-admin-api-retrospective.md`
  summary: Extend the U+FFFD guard from `docs/api-v1.md` to every `docs/**/*.md`.
  evidence: `api-reference.test.ts` reads only the API reference.
  disposition: 2026-12-06 — deferred (low).
  completed: 2026-12-15 on `story/test-debt-and-flakes`; `api-reference.test.ts` checks every `docs/**/*.md` (50 pages) for U+FFFD.
- source_plan: `_bmad-output/initiative-mobile-api/epic-web-api-cleanup/story-retire-non-auth-server-action-waits-plan.md`
  summary: Three E2E scenarios failed once in the full suite and passed on rerun.
  evidence: 3 of 1444 on 2026-12-07 -- account security "Removing the current browser" (200 not 401, also seen in story 12.3), admin MFA policy stale save (403 not 409), budget "Recalculated conversions persist" (5s response wait timed out). Their features then passed 62/62.
  disposition: 2026-12-07 — deferred: no established cause for any of the three, and each passed on rerun. Revisit when any of them fails again.
  update: 2026-12-07 on `story/12-9-retro-remediation`. Fixed: "Removing the current browser" (the step added a second device and swapped the cookie, leaving the session token's device active; it now removes the device sign-in created and replays the old cookie). Fixed later on the same branch: the admin MFA policy stale save, which failed again (see its own entry below). Still open: the budget conversion failure, seen once; the repeat rule in `AGENTS.md` covers it.

- source_plan: `_bmad-output/initiative-mobile-api/epic-web-api-cleanup/story-share-admin-helpers-and-rename-the-write-lock-module-plan.md`
  summary: Ten non-admin services (`account-password`, `companions`, `packing-templates`, `packing-template-items`, `profile`, `profile-avatar`, `profile-lists`, `sharing`, `trip-write-effects`, `trips`) call `revalidatePath` unguarded after a commit.
  evidence: A cache failure there would turn a committed write into a 500; `revalidateSafely` now exists and only admin services use it.
  disposition: 2026-12-07 — deferred: guarding changes failure behavior, outside this cleanup-only sweep. Revisit when one of these services next changes, or a committed write answers 500 from revalidation.
  widened: 2026-12-07 by the epic 12 retrospective (AV-2). `revalidatePath` throws only outside a request and has never failed in a route.
  discarded: 2026-12-15 — `revalidatePath` throws only outside a request context; every caller runs inside a route handler and it has never failed in a route (retro AV-2). A guard would add code for an unreachable path.
- source_plan: `_bmad-output/initiative-mobile-api/epic-web-api-cleanup/story-share-admin-helpers-and-rename-the-write-lock-module-plan.md`
  summary: Packing scenario "Ungrouped items render below labeled sections" failed once in the full suite and passed on rerun.
  evidence: New label not visible after a successful save on 2026-12-07; cause not established.
  disposition: 2026-12-07 — deferred: cause not established. Revisit if the scenario fails again.
  completed: 2026-12-15 on `chore/close-deferred-work` (already done; closed in the deferred-work triage): fixed 2026-12-08 (see the follow-up on this entry).

- source_plan: `_bmad-output/initiative-mobile-api/epic-web-api-cleanup/story-rewrite-agents-md-for-api-conventions-plan.md`
  summary: Comments outside story 12.5's named files still describe server actions as the write path.
  evidence: `src/lib/auth-helpers.ts` (`assertTripAccess`: "Every Server Action MUST call this before any write"), `src/lib/validation-limits.ts:1`, `src/lib/validation-schemas.ts:12` and `:65`, `src/data/types.ts:1163`.
  disposition: 2026-12-07 — fixed on `story/12-5-agents-md-api-conventions`, with the same wording in other `src` comments.

- source_plan: `_bmad-output/initiative-mobile-api/epic-web-api-cleanup/story-rewrite-agents-md-for-api-conventions-plan.md`
  summary: A `trip-notes-sortable.test.tsx` rollback test fails its focus assertion intermittently under full coverage runs.
  evidence: "rolls back to the persisted order, toasts, and announces the restored position on failure" failed `toHaveFocus()` in two of four full runs on 2026-12-07; the file passed alone.
  disposition: 2026-12-07 — fix applied on `story/12-7-refactor-sweep` (the focus assertion waits for the effect that moves focus), not yet confirmed: repeated full coverage runs have not been done. Revisit if the test fails again.
  completed: 2026-12-15 on `story/test-debt-and-flakes`; confirmed: 20 runs of the file together with the account-recovery test while a full coverage run loaded the machine, and that coverage run (639 files, 10,308 tests), all passed.

- source_plan: `_bmad-output/initiative-mobile-api/epic-web-api-cleanup/story-refactor-sweep-plan.md`
  summary: The step `I change the trip date range to {string} through {string}` in `day-planning-trip-dates.steps.ts` is used by no feature file.
  evidence: No match in `tests/e2e/features/`; it was dead before the split and moved verbatim.
  completed: 2026-12-07 on `story/12-9-retro-remediation`; the step is deleted.
- source_plan: `_bmad-output/initiative-mobile-api/epic-web-api-cleanup/story-refactor-sweep-plan.md`
  summary: `I delete the displaced events` does not await the trip PATCH, unlike `I keep the displaced events as unscheduled` (unverified flake risk, low).
  evidence: It waits only for the dialog to close before the next step reads the database; checking when the dialog closes relative to the response would settle it.
  completed: 2026-12-07 on `story/12-9-retro-remediation`; the step awaits `waitForTripPatchResponse`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-web-api-cleanup/story-verify-the-web-migration-end-to-end-plan.md`
  summary: Make live-update streams and stored files usable by the phone app before it ships (phase 6b).
  evidence: `/api/users/me/events`, `/api/trips/:id/events` and `/api/storage/` sit outside `/api/v1`, authenticate with the page helper `requireUser()` (redirects, no 401), and are not in the `src/proxy.ts` public paths, so a bearer-only request would likely be stopped there once 6a checks the session cookie. Phase 6b in `docs/plans/mobile-api.md` lists none of this.
  disposition: 2026-12-07 — deferred to phase 6b, which now lists it: no phone app yet.
  completed: 2026-12-15 on `chore/close-deferred-work` (already done; closed in the deferred-work triage): story 14.5 (`ee757241`) made live-update streams and stored files usable by the phone.

- source_plan: `_bmad-output/initiative-mobile-api/plan-epic-12-retrospective-remediation.md`
  summary: Own-account deletion has no deadlock retry mapping (retro L-1).
  evidence: `account-deletion.ts` never calls `isRetryableTransactionError`, unlike admin deletion and the other account stores, so a deadlock there answers 500.
  disposition: 2026-12-07 — deferred: needs a lock cycle during a one-off action; nothing is written and a second click works.
  completed: 2026-12-15 on `story/close-service-setup-gaps`; a deadlock or serialization failure answers `AccountDeletionFailure.Retry`, which the service maps to 409 "Your account couldn't be deleted just now. Try again.", like admin deletion. Tests: `account-deletion.test.ts`, `services/account-password.test.ts`.
- source_plan: `_bmad-output/initiative-mobile-api/plan-epic-12-retrospective-remediation.md`
  summary: Plain sign-out can be undone by a request that answers after it (retro RT-2).
  evidence: `signOutAction` leaves the device row active, so a session cookie re-issued by an in-flight request stays valid. Not observed.
  disposition: 2026-12-07 — deferred: narrow window, and phase 6a's database sessions remove it. Fixing now means deleting the device, which also forgets "don't ask for a code".
  update: 2026-12-08 — closed for database sessions by `DELETE /api/v1/auth/session` (story 13.3); Auth.js fallback sessions keep a replayable cookie until story 13.11 retires Auth.js.
  completed: 2026-12-10 on story 13.11. Arrivo no longer accepts Auth.js session cookies.

- source_plan: `_bmad-output/initiative-mobile-api/plan-epic-12-retrospective-remediation.md`
  summary: Put the repeat-E2E-failure rule in `AGENTS.md`; as a `bmad-build` fact it binds only build runs.
  evidence: `_bmad/custom/bmad-build.toml` `persistent_facts` is not read by `build-validator`, retrospectives or ad hoc work.
  completed: 2026-12-07 on `story/12-9-retro-remediation`; added to `AGENTS.md` Testing conventions.

- source_plan: `_bmad-output/initiative-mobile-api/plan-epic-12-retrospective-remediation.md`
  summary: Admin MFA policy stale save answered 403 instead of 409 a second time.
  evidence: Turning the policy off with `expected: true` locks every account and answers `forbidden` if a listed one vanished first (`mfa-policy.ts`). E2E scenario cleanup deleted users without the app lock the product's deletions hold. Traced in code, not captured on a failing run.
  completed: 2026-12-07 on `story/12-9-retro-remediation`; `scenario-fixture.ts` cleanup takes the app lock.

- source_plan: `_bmad-output/initiative-mobile-api/epic-unified-sessions/story-sign-in-with-a-password-on-a-database-session-plan.md`
  summary: `trip-cover-overflow` "User removes a photo cover and menu items update" failed once under full-suite load; investigate if it repeats.
  evidence: 2026-12-08 on `story/13-1-password-sign-in-database-session`, 1445 passed and 1 failed: the "Edit Cover" menu item was not found within 5000 ms after the trigger step, and the page snapshot showed the menu closed. The `@feat:trip-cover-overflow` run alone then passed 7 of 7. No cause established.
  completed: 2026-12-08 on `story/13-3-sign-out-api`: it failed again in the full suite, so it was investigated. The menu was closed in the snapshot after the trigger step, which fits a lost click (before hydration, or while the last menu was closing; inferred, not traced). `openCoverOptionsMenu` now retries the open.

- source_plan: `_bmad-output/initiative-mobile-api/epic-unified-sessions/story-sign-out-through-the-api-plan.md`
  summary: `mfa.feature` "A recovery code signs in only once" and "Don't ask for a code on this browser skips it next time" fail at "I sign out" because the account menu does not open; investigate.
  evidence: 2026-12-08, the first failed once in the full suite (1448 passed). `--grep=@feat:mfa(?!-)` then failed one or both in 5 of 5 runs with the story's changes and 3 of 3 with them stashed (baseline `c4d49c9c`): 30 s timeout waiting for the "Log out" menu item. Both pass in a small targeted run. No cause established.
  completed: 2026-12-08 on `story/13-3-sign-out-api`: the server-rendered account-menu trigger was clicked before hydration; "I sign out" now retries the open. `@feat:mfa` passed 14 of 14 three times.

- source_plan: `_bmad-output/initiative-mobile-api/epic-unified-sessions/story-end-sessions-on-user-sessions-for-signed-in-security-operati-plan.md`
  summary: `packing-tab` "Ungrouped items render below labeled sections" timed out waiting for the section POST.
  evidence: 2026-12-08, once in the full suite (1450 passed). "I add a packing label named" sent Enter to the focused element, which the closing "List options" menu can reclaim (inferred from the code, not traced).
  completed: 2026-12-08 on `story/13-4-end-sessions-on-user-sessions`: the step presses Enter on the section input.

- source_plan: `_bmad-output/initiative-mobile-api/epic-unified-sessions/story-create-the-first-admin-through-the-api-plan.md`
  summary: `POST /api/v1/setup` has no name length cap and no per-IP rate limit.
  evidence: The old action had neither and the intent excludes a per-user budget, but the route is public while setup is open, so an anonymous caller can post oversized names or many hashing requests.
  completed: 2026-12-15 on `story/close-service-setup-gaps`; the setup `name` is capped at the profile limit (100) and refuses a null character with 422 under `name`, before any hashing. No per-IP limit: the route answers only until the first account exists and a closed app refuses before hashing, so the budget would guard a window that closes with the first account. Tests: `services/app-setup.test.ts`, `app-bootstrap.feature`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-unified-sessions/story-create-the-first-admin-through-the-api-plan.md`
  summary: Setup maps any unique violation from `bootstrapFirstAccount` to "That username is taken."
  evidence: Pre-existing in the action; the app-state row lock means only the username index can collide on a fresh app, so this is unverified for any other constraint.
  completed: 2026-12-15 on `story/close-service-setup-gaps`; only a violation of `users_username_lower_unique` answers "That username is taken."; any other unique violation propagates as a 500. `isUniqueViolationOn` in `sql-state.ts`. Tests: `sql-state.test.ts`, `services/app-setup.test.ts`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-unified-sessions/story-create-the-first-admin-through-the-api-plan.md`
  summary: A null character in the setup `name` is not refused with 422 like other free-text endpoints, so it likely reaches Postgres and answers 500.
  evidence: The old action did not refuse it either; unverified against Postgres here.
  completed: 2026-12-15 on `story/close-service-setup-gaps`; refused with 422 under `name` (see the setup name cap entry). Test: `app-bootstrap.feature` "A setup name with a null character is refused".

- source_plan: `_bmad-output/initiative-mobile-api/epic-unified-sessions/story-create-the-first-admin-through-the-api-plan.md`
  summary: `AGENTS.md` still says "four auth-boundary `actions.ts` files" and lists app-bootstrap steps among the server-action waits; three action files remain.
  evidence: This change removed `src/app/(auth)/actions.ts`; edits to agent-context files are deferred by the review rules.
  completed: 2026-12-15 on `chore/close-deferred-work` (already done; closed in the deferred-work triage): the text is gone; `AGENTS.md` now says lint rejects `"use server"` throughout `src`.

- source_plan: `_bmad-output/initiative-mobile-api/epic-unified-sessions/story-retire-auth-js-and-the-last-server-actions-plan.md`
  summary: App Activity scenario "Rescinding a pending invitation records one private Activity row" missed its Created invitation row under broad affected E2E load.
  evidence: The persisted invitation audit row passed the database assertions. Concurrent scenarios displaced it from the first unfiltered page. The assertion now selects the scenario actor before checking the row.
  completed: 2026-12-15 on `chore/close-deferred-work` (already done; closed in the deferred-work triage): the entry records its own fix: the assertion selects the scenario actor.


- source_plan: epic-unified-sessions/story-drop-the-adapter-tables-and-document-the-upgrade-plan.md
  summary: Automate populated upgrade checks for future migrations that might remove active session data.
  evidence: Schema-only drift checks and clean E2E fixtures cannot detect rows removed during upgrades. Migration 0018 has exact SQL assertions and passed a separate populated PostgreSQL 17 upgrade.
  discarded: 2026-12-15 — no planned migration removes data and 0018 had its one-off populated check. A generic harness for a hypothetical migration is speculative; a destructive migration gets its own populated check in its own story.

- source_plan: epic-unified-sessions/story-drop-the-adapter-tables-and-document-the-upgrade-plan.md
  summary: Intermittent password-reset E2E timeout in “A replacement makes an opened reset context unavailable”.
  evidence: The affected run timed out waiting for the Password field in password-reset.steps.ts. The scenario passed in 1.6s on isolated rerun against the same production build.
  discarded: 2026-12-15 — one failure (2026-12-10), none since; the repeat rule already covers a second failure and 14.14's full run is the watch.

- source_plan: epic-unified-sessions/story-security-review-of-database-sessions-and-auth-endpoints-plan.md
  summary: Reserve an account-setup completion attempt before hashing the submitted password.
  evidence: Concurrent submissions holding a valid setup link can each reach bcrypt. Transactional link consumption permits only one completion to commit. Deferred as availability hardening during ticket 13.13.
  discarded: 2026-12-15 — only the holder of a valid, single-use setup link reaches bcrypt, and that holder can already take the account. It is not an anonymous amplification path.

- source_plan: epic-unified-sessions/plan-epic-13-size-and-e2e-audit.md
  summary: Files over 250 lines after epic 13 are not split; the 250-line cap applies to components and route files only.
  evidence: Only `src/components/arrivo/auth-forms.tsx` (193 to 272) breached the cap; split into `auth-forms.tsx` (154), `admin-setup-form.tsx` (113) and `auth-form-support.ts`. Left whole, one cohesive module each: `src/lib/authorize-credentials.ts` (333), `src/lib/authorize-credentials.test.ts` (885), `src/lib/api/route.test.ts` (653), `src/lib/db-session.test.ts` (385), `src/lib/services/auth-session.test.ts` (294), `auth-forms.test.tsx` and the E2E step files grown by epic 13 (`api-account-security`, `auth`, `app-bootstrap`, `password-reset`, `profile`). Registry or single-file-by-design: `tests/e2e/feature-map.mjs` (1975), `src/data/types.ts` (1542), `src/db/schema.ts` (679). Pre-existing and barely grown: `app-activity.steps.ts`, `packing-tab.steps.ts`, `password-policy.steps.ts`.
  completed: 2026-12-15 on `chore/close-deferred-work` (already done; closed in the deferred-work triage): informational record, no action.

- source_plan: epic-unified-sessions/plan-epic-13-size-and-e2e-audit.md
  summary: Epic 13 E2E scenarios kept because unit tests cannot reproduce what they prove.
  evidence: Row-lock races (two revoked-before-write scenarios, single-use MFA challenge with two valid factors, session removal waiting for the account lock) need real Postgres. Cookie scoping, replayed cookies and bearer flows (setup cookie scope, sign-out replay, app bearer sign-in, app MFA, legacy cookie redirect) need the real HTTP stack. "The code step locks after repeated wrong codes", "A refused factor leaves the two-factor challenge usable" and the two app-bootstrap setup-refusal scenarios assert route wiring and persisted rows that `auth-throttle.test.ts`, `auth-session.test.ts` and `app-setup.test.ts` mock. Removed as covered by unit tests: unauthenticated list/remove session (`route.test.ts` 401 gate), unknown-session 404 (`account-sessions.test.ts`), bearer plus session cookie 400 (`route.test.ts` "refuses a bearer token sent with a session cookie").
  completed: 2026-12-15 on `chore/close-deferred-work` (already done; closed in the deferred-work triage): informational record, no action.

- source_plan: `_bmad-output/initiative-mobile-api/epic-mobile-contracts/story-give-every-trip-row-a-version-plan.md`
  summary: Client-built placeholder objects use `version: 1` (place-row, reservation-cost-chip, draft items); use the server version before 14.3 sends If-Match.
  evidence: Optimistic expense is created then converted, so the server row can already be at 2.
  discarded: 2026-12-15 — the web client sends no `If-Match`, so the placeholder version is never sent; the phone builds its own rows from responses. Reopen only if the web client adopts `If-Match`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-mobile-contracts/story-give-every-trip-row-a-version-plan.md`
  summary: Rows restored after deletion restart at version 1 and may match a stale client version (unverified).
  evidence: Settle by checking the restore path (deletion-records) before 14.3.
  discarded: 2026-12-15 — it needs a client offline past the 30-day deletion record, holding version 1 of a row someone recreated under the same client id; version 1 is also any fresh row's version, so it is indistinguishable from a legitimate first edit. Not worth a schema change.
- source_plan: `_bmad-output/initiative-mobile-api/epic-mobile-contracts/story-give-every-trip-row-a-version-plan.md`
  summary: Only the event response has a `version` schema/OpenAPI entry; other resources and a cross-day event move bump rule need schemas and docs.
  evidence: Other resources have no response schemas (response/pending.ts); day_id change bumps because only position is excluded.
  completed: 2026-12-15 by story 14.13: every trip-content resource now has a response schema carrying `version` (stories 14.9 to 14.11); `docs/api-v1.md` Ordering says a cross-day event move changes `version`.
- source_plan: `_bmad-output/initiative-mobile-api/plan-close-deferred-work.md`
  summary: `src/app/account-recovery/page-client.test.tsx` "shows the generic unavailable page for an unusable link" failed once in a full coverage run: `Recovery link unavailable` heading was not focused (body was).
  evidence: 2026-12-15, story E validator coverage run (10,252 passed, 1 failed). The same file passes alone (4 of 4). Focus is asserted right after render, so it depends on the effect running before the assertion under load. A repeat is investigated, not deferred again.
  disposition: 2026-12-15 — first failure recorded; rerun in the same validator pass.
  retained: 2026-12-15 on `story/test-debt-and-flakes`; one failure only. 20 repeats of the file under a full coverage run and that run itself passed, so there is nothing to fix yet. The repeat rule stands: a second failure is investigated, not deferred.
  completed: 2026-12-16 on `chore/epic-14-retro`; the test now waits for the heading to take focus instead of asserting it as soon as the heading renders.
- source_plan: `_bmad-output/initiative-mobile-api/epic-mobile-contracts/epic-mobile-contracts-retrospective.md`
  summary: The "bearer or cookie, not both" refusal was written twice (finding 6).
  completed: 2026-12-16 on `chore/epic-14-retro`; `assertSingleCredential` (`lib/api/csrf.ts`) serves `apiRoute` and `streamRoute`.
- source_plan: `_bmad-output/initiative-mobile-api/epic-mobile-contracts/epic-mobile-contracts-retrospective.md`
  summary: Picking an Unsplash cover never called its `download_location` (part of issue #471).
  completed: 2026-12-16 on `chore/epic-14-retro`; search results carry `downloadUrl`, and the cover PUT reports the pick after saving.
- source_plan: `_bmad-output/initiative-mobile-api/epic-mobile-contracts/epic-mobile-contracts-retrospective.md`
  summary: A versioned delete of a list or day removes children changed since they were read (finding 8).
  discarded: 2026-12-16 — never: deleting a parent means deleting its contents, as on the web. Bumping the parent version on child edits would refuse unrelated parent edits. Documented in `docs/api-v1.md`, Row versions.
- source_plan: `_bmad-output/initiative-mobile-api/epic-mobile-contracts/epic-mobile-contracts-retrospective.md`
  summary: Only some routing endpoints check event ids against the trip (epic 8 retro L9).
  discarded: 2026-12-16 — never: distance takes only coordinates, so it has no event ids to check; day-summary and conflicts take events.
- source_plan: `_bmad-output/initiative-mobile-api/epic-mobile-contracts/epic-mobile-contracts-retrospective.md`
  summary: A retention pass removes at most 20,000 idempotency rows every 12 hours (finding 9).
  discarded: 2026-12-16 — never: it falls behind only above 40,000 keyed writes a day, far past a self-hosted travel planner.
- source_plan: `_bmad-output/initiative-mobile-api/epic-mobile-contracts/epic-mobile-contracts-retrospective.md`
  summary: Some response schema types are not checked at compile time (finding 10).
  discarded: 2026-12-16 — never: `openapi.test.ts`, route tests and the E2E build check the bodies the server sends.
- source_plan: `_bmad-output/initiative-mobile-api/epic-mobile-contracts/epic-mobile-contracts-retrospective.md`
  summary: Intermittent E2E failures in full runs (issue #450).
  discarded: 2026-12-16 — never as a standing item: E2E now runs on a production build and the 2026-12-16 full run passed 1,540 of 1,540. A repeat is investigated as a new failure.
