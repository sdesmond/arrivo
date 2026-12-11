# Epic 13 size and E2E audit

Branch `refactor/epic-13-size-and-e2e-audit`. Baseline `63b21fc7`.

## Scope
- Split components over 250 lines that grew during epic 13: `auth-forms.tsx` only.
- Move E2E scenarios to unit tests where unit coverage already proves the behavior.
- Record justifications for the rest in `../deferred-work.md`.

## Tests
- `src/components/arrivo/admin-setup-form.test.tsx` (moved from `auth-forms.test.tsx`, unchanged assertions).
- `src/components/arrivo/auth-forms.test.tsx` (sign-in half).
- `src/app/(auth)/setup/page.test.tsx` (mock path).
- E2E removed: 3 in `api-account-security.feature`, 1 in `api.feature`, plus orphaned steps.

## Verification
- Build-validator result: lint PASS, tsc PASS, build PASS, coverage PASS (9756 tests; lines 98.6%, branches 95.06%, functions 98.05%), affected E2E PASS (845 scenarios).
