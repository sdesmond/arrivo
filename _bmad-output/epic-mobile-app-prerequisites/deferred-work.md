- source_plan: `_bmad-output/epic-mobile-app-prerequisites/tickets/story-stored-files-answer-with-validators-and-byte-ranges-plan.md`
  summary: E2E "Recorder persistence failure leaves sign-in and trip edits intact on mobile" timed out once waiting for the New trip dialog's Title field.
  evidence: First failure, 2026-12-17, in a full-suite run on a storage-only change (`app-activity.steps.ts:385`, 30s `locator.fill` timeout); the same scenario passed in the preceding full run and 3/3 when re-run alone. A repeat is investigated, not deferred again.
