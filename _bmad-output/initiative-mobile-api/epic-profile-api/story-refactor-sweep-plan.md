---
title: "Profile refactor sweep"
type: "refactor"
ticket: "5"
created: "2026-12-02"
status: "built"
baseline_revision: "7db269f3a571130c89906e171043e6fe4402995c"
route: "full"
route_source: "auto"
risk: "low"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap"]
review_loop_iteration: 0
context: ["{project-root}/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Finish profile cleanup identified by stories 9.1–9.4. Bring the two oversized profile components below the 250-line guideline and record a disposition for each deferred finding.

## Boundaries & Constraints

Preserve profile UI, accessibility, PATCH fields and omission semantics, avatar upload and removal behavior, and public API contracts. Keep 44px targets, accessible names, and icon titles. Work on `story/9-5-profile-refactor-sweep` from the updated `feature/api-v1`, which is also the PR base.

</frozen-after-approval>

## Code Map

- `src/app/(app)/profile/identity-section.tsx` owns identity edits and derives initials from the live display name. Move photo preview, pending state, upload/remove controls, and focus restoration into route-local `profile-photo-editor.tsx`. Declare `"use client"` and an explicit `ProfilePhotoEditorProps` interface for initial image and live initials. Reuse existing controls and preserve their labels and focus destinations.
- `src/app/(app)/profile/preferences-section.tsx` repeats positional comparisons across eight controls. Consolidate into a typed draft and sparse PATCH builder in the same module. Derive the saved baseline from current user props and initialize the draft once. Reuse the comparison for dirty status. Preserve paired budget thresholds, the warning adjustment to danger, and meter storage across unit changes.
- `tests/e2e/feature-map.mjs` already covers the new photo editor under Profile. Existing preference-specific mappings still reach the preference logic through `preferences-section.tsx`.
- Story 9.1 deferred four findings. The anchored currency schema rejects blank values. The passport picker clears a populated date and PassportSection sends null. The shared route wrapper emits `Cache-Control: no-store` for GET `/me`. Their existing tests cover contract validation, service persistence, and wrapper caching respectively. Stories 9.2–9.4 already disposed of their review findings.

## Tasks & Acceptance

1. Start with `src/app/(app)/profile/preferences-section.test.tsx` and `src/app/(app)/profile/identity-section.test.tsx`. Cover editing and reverting multiple preferences, comparing dirty state after each change, and seeing fallback initials update as the display name changes without an avatar mutation. Keep existing sparse PATCH, paired thresholds, unit conversion, upload/remove, and focus tests.
2. Update `src/app/(app)/profile/preferences-section.tsx` and extract photo behavior from `src/app/(app)/profile/identity-section.tsx` into `src/app/(app)/profile/profile-photo-editor.tsx`. Keep tests at the parent entry points.
3. Update `_bmad-output/initiative-mobile-api/deferred-work.md` with the completed component cleanup. Record each of the four deferred findings and supporting paths in this plan's implementation notes. Cite the existing triage logs for stories 9.2–9.4.

- Given two edited preferences, when each is restored to its saved value, then Save stays enabled until the final difference is cleared.
- Given a profile without a photo, when the display name changes, then the fallback initials update immediately. Given an avatar upload or removal, when it finishes, then the existing preview and focus behavior still pass.
- Given reviews for stories 9.1–9.4, when the sweep is complete, then every deferred finding has an evidence-backed disposition and both oversized components are below 250 lines.

## Implementation Notes

Story 9.1 deferred four findings in its [review triage log](story-edit-profile-fields-through-the-api-plan.md#review-triage-log).

- **Oversized components — completed in 9.5.** [Preferences](../../../src/app/(app)/profile/preferences-section.tsx) uses a typed draft and shares the sparse PATCH comparison with dirty tracking. [Identity](../../../src/app/(app)/profile/identity-section.tsx) passes live initials into the [route-local photo editor](../../../src/app/(app)/profile/profile-photo-editor.tsx). Both original files are below 250 lines. Recorded in [deferred work](../deferred-work.md).
- **Blank currency accepted — already resolved.** The [profile contract](../../../src/lib/api/contract/profile.ts) matches the entire currency string against exactly three uppercase letters. The [contract tests](../../../src/lib/api/contract/profile.test.ts) reject an empty string.
- **Passport expiry cannot be cleared — already supported.** The [date picker](../../../src/components/ui/date-picker.tsx) emits `undefined` when Clear date is pressed. [PassportSection](../../../src/app/(app)/profile/passport-section.tsx) marks the changed value dirty and submits `passportExpiry: null`. The [picker test](../../../src/components/ui/date-picker.test.tsx) covers clearing a selected date, and the [service test](../../../src/lib/services/profile.test.ts) covers persisting null.
- **GET /me caching — verified as protected.** The [GET handler](../../../src/app/api/v1/me/route.ts) uses `apiRoute` without opting into ETag caching. The [shared wrapper](../../../src/lib/api/route.ts) sets `Cache-Control: no-store` on that response path. The [wrapper tests](../../../src/lib/api/route.test.ts) assert this header.

Stories 9.2–9.4 recorded dispositions in their existing triage logs. See [9.2 avatar](story-upload-and-remove-the-avatar-through-the-api-plan.md#review-triage-log), [9.3 loyalty and wishlist](story-loyalty-numbers-and-wishlist-through-the-api-plan.md#review-triage-log), and [9.4 companions](story-companions-through-the-api-plan.md#review-triage-log).

## Plan Change Log

- Follow-up on the existing story branch. Compare the latest edit with the confirmed draft after Save and cap the warning menu at 90%. The avatar refresh finding was dropped at the owner's direction.

## Review Triage Log

| Lens and finding | Verdict and disposition | Evidence |
| --- | --- | --- |
| Blind Hunter, pending save clears dirty state | Medium, resolved | Save now compares the confirmed draft with the latest draft and keeps newer edits dirty. |
| Blind Hunter, 100% warning threshold | Medium, resolved | The largest Warning option is 90%, and Danger can reach 100%. |
| Blind Hunter, date and distance assertions | Low, rejected | The baseline uses these same assertions. Controlled toggle options emit supported values, and unmatched persisted values are omitted from a sparse PATCH. |
| Blind Hunter, clearing a walk threshold | Medium, patched | Added a component assertion for the explicit null payload. |
| Blind Hunter, saving after partial reversion | Low, patched | Added an assertion that the restored field is omitted. |
| Blind Hunter, avatar state on prop refresh | Low, dropped | The owner declined this change. |
| Blind Hunter, passport test boundary | Low, rejected | The supplied picker and service tests verify the two boundaries and PassportSection's clear-to-null implementation is directly traceable. This finding asks to change the recorded plan evidence. |
| Edge Case Hunter, 100% warning threshold | Medium, resolved | The warning menu excludes 100%, and the adjusted danger threshold persists. |
| Edge Case Hunter, pending save clears dirty state | Medium, resolved | A component test verifies edits made while saving remain dirty until the next successful save. |
| Verification Gap, clearing a walk threshold | Medium, patched | Selecting Off now has a test asserting `walkThresholdMeters: null`. |
| Verification Gap, danger-only save | Medium, patched | The danger-only case now asserts both values in the PATCH. |

The independent intent-audit launch hit the agent limit. The lead checked alignment directly. The diff implements the two component changes and records each disposition. Existing contract and UI tests cover the preserved boundaries, with new component coverage for the changed preference comparison and live initials.

## Verification

- Run targeted Vitest with `npx vitest run "src/app/(app)/profile" src/lib/api/contract/profile.test.ts src/lib/services/profile.test.ts src/lib/api/route.test.ts`.
- Run `npm run test:e2e:affected` before broad validation. Reuse Profile's display name, photo upload/remove, preferences, and Getting Around scenarios and the preference cover/date format features. Existing scenarios exercise the same flows after the refactor.
- Run build-validator after targeted checks. Record lint, TypeScript, production build, coverage, and affected E2E outcomes.

**Build-validator result:** PASS for lint, TypeScript, production build, coverage, and affected Playwright. Coverage passed 8,953 tests with 98.47% lines, 97.92% functions, and 94.83% branches. Affected Playwright passed all 37 scenarios. Targeted Vitest passed all 367 tests.

**Follow-up build-validator result:** PASS for lint, TypeScript, production build, coverage, and affected Playwright. All 32 targeted component tests and all 79 affected scenarios passed. Coverage passed on retry with 8,954 tests, 98.47% lines, 97.92% functions, and 94.83% branches. The first coverage run failed an unchanged trip-notes focus assertion.
