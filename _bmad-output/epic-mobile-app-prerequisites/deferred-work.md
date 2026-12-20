- source_plan: `_bmad-output/epic-mobile-app-prerequisites/tickets/story-stored-files-answer-with-validators-and-byte-ranges-plan.md`
  summary: E2E "Recorder persistence failure leaves sign-in and trip edits intact on mobile" timed out once waiting for the New trip dialog's Title field.
  evidence: First failure, 2026-12-17, in a full-suite run on a storage-only change (`app-activity.steps.ts:385`, 30s `locator.fill` timeout); the same scenario passed in the preceding full run and 3/3 when re-run alone. A repeat is investigated, not deferred again.
- source_plan: `_bmad-output/epic-mobile-app-prerequisites/tickets/story-named-text-size-scale-in-globals-css-plan.md`
  summary: First failure of mfa.feature "Regenerating recovery codes retires the old ones": `page.waitForResponse` timed out at 15000ms in `tests/e2e/steps/mfa.steps.ts:41` during a full-scope run (1551 passed, 1 failed).
  evidence: Passes in isolation (`run-e2e.mjs --grep=@feat:mfa`, 14/14), and the change is font-size tokens only, so a load timeout is likely. If it fails again, investigate; do not defer again.
- source_plan: `_bmad-output/epic-mobile-app-prerequisites/tickets/story-named-text-size-scale-in-globals-css-plan.md`
  summary: Second full-run failure of mfa.feature "Regenerating recovery codes retires the old ones" (same 15s `waitForResponse` timeout at `mfa.steps.ts:41`), now alongside a first failure of packing-tab.feature "New sections appear above existing sections and stay there after reload" (`packing-tab.steps.ts:369`, `locator.fill` timed out at 30s, "element was detached from the DOM, retrying").
  evidence: Run took 24.2m against 18.7m the run before, so the machine was slower. Both features pass together in isolation (39/39). No page snapshot was captured. Root cause is unproven; next step is a full run on the base branch without this change to see whether the same two scenarios fail there.

- source_plan: `_bmad-output/epic-mobile-app-prerequisites/tickets/story-contrast-test-and-fixes-for-every-failing-pair-plan.md`
  summary: Pin `text-destructive` on its 10%/20% tint and extra surfaces (fg-4/fg-2/accent-brand on surface-2, accent-soft) in `CONTRAST_PAIRS`.
  evidence: Unverified; destructive button/badge variants and fg-4 text on surface (~4.2:1) may fall under 4.5:1. Compute the ratios to settle.
- source_plan: `_bmad-output/epic-mobile-app-prerequisites/tickets/story-contrast-test-and-fixes-for-every-failing-pair-plan.md`
  summary: Darken `--input`/`--border` (still 8% alpha, ~1.2:1) so real input borders meet 3:1; add cover-text-dim/sub pairs against the bottom scrim and move the warning Badge to tokens.
  evidence: Decision 1 fixed only `--line-strong`; shadcn inputs read `--input`; hero dim/sub text and the warning variant have no pair.
- source_plan: `_bmad-output/epic-mobile-app-prerequisites/tickets/story-design-export-with-drift-test-plan.md`
  summary: Design export: harden against future token shapes (dark-only cover pattern/scrim overrides, schema `required` keys, light/dark key parity, pinned fonttools and download timeout in build-design-fonts.py, Tailwind theme path via require.resolve).
  evidence: Reviewers flagged these as latent; none occurs in today's globals.css. Unverified beyond inspection.

- source_plan: `_bmad-output/epic-mobile-app-prerequisites/tickets/story-refactor-sweep-plan.md`
  summary: Outcome of the investigation of the two repeated E2E failures (mfa.feature "Regenerating recovery codes retires the old ones", `mfa.steps.ts:41`; packing-tab.feature "New sections appear above existing sections", `packing-tab.steps.ts:369`).
  evidence: mfa reproduced in a 6-worker run of `@feat:(mfa|packing-tab)` at the step "I enter a new recovery code". Root cause: `MfaCodeForm` clears the field (`form.reset()`) after the response is handled, and Playwright sees the response first; the step before already showed the same "That code didn't work" text from the earlier refusal, so its assertion passed at once and the next fill was wiped, leaving Verify with an empty required field and no POST. Fix is in `submitCode` (waits for the emptied field and enabled Verify after a refusal). Product code is correct. packing-tab did not reproduce (passed every run); inferred cause is a refresh from the previous add remounting the new-section input, so the step now reopens the form and refills inside `expect().toPass()`. The packing cause is unproven; if it fails again, capture a trace.

- source_plan: `_bmad-output/epic-mobile-app-prerequisites/tickets/story-refactor-sweep-plan.md`
  summary: `--border` (8% alpha divider) is not pinned in `CONTRAST_PAIRS` and does not meet 3:1; B2 named it.
  evidence: Dividers are WCAG-exempt and raising to 3:1 would visibly redesign every surface, which the plan says to stop and ask about. Needs a product decision; `--input` was fixed.
