# Full E2E suite run record

- Date: 2026-12-16
- Command: `npm run test:e2e`
- Status: passed, 1,540 of 1,540, no flaky results (12.2m), on `64b13858` with only docs and plan edits uncommitted. Run at the user's request.

AGENTS.md reserves the full suite for the user, so no result is recorded here until it is observed. Each failure is
investigated under the repeat-failure rule and becomes a fix entry or a recorded deferral.

| Scenario | First seen | Fix entry or deferral |
| -------- | ---------- | --------------------- |
| Reservations › A lodging reservation and its budget survive reload until the lodging is deleted | 2026-11-26 (`deferred-work.md`); repeated in the 2026-12-15 full run | Fixed on this branch: step locator scoped to the row. |
