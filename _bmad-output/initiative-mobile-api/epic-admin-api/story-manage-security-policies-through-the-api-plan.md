---
title: "Manage security policies through the API"
type: "feature"
ticket: "3"
created: "2026-12-04"
status: "done"
pr: "#653"
baseline_revision: "452141e55dc18b71e3a6c67ef2bf2be5c8599d0e"
route: "full"
route_source: "auto"
risk: "medium"
review: "thorough"
review_source: "auto"
lenses_ran: ["blind-hunter", "edge-case-hunter", "verification-gap", "intent-alignment"]
review_loop_iteration: 0
context: ["{project-root}/_bmad-output/initiative-mobile-api/AGENTS.md"]
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The admin Security tab saves password and two-factor policy through server actions, so a native client cannot read or change them. The MFA save body is duplicated in the security and users actions.

**Approach:** Move the policy reads and writes into `services/admin-security.ts` behind `GET/PUT /api/v1/admin/security/password-policy` and `PUT /api/v1/admin/security/mfa-policy`, with one `saveMfaPolicyAsAdmin` that story 7 reuses. Switch the two settings components and the E2E waits to the API, then delete `security/actions.ts`.

## Boundaries & Constraints

**Always:** Branch `story/11-3-admin-security-policies-api` from latest `feature/api-v1`; PR base `feature/api-v1`. Tests first. Guard with `admin: true`; store under-lock `forbidden` also maps to 403 with no `requiredRole`. Stores (`password-policy-store.ts`, `mfa-policy.ts`) stay unchanged. A failed `revalidatePath` never fails a committed save. Reuse `AdminForbiddenError`, `AdminUnavailableError` and the stale `ApiError` shape from story 2. Update `docs/api-v1.md` in the same change.

**Never:** Add other admin endpoints, touch users/activity actions beyond routing `saveUserMfaRequirement` through `saveMfaPolicyAsAdmin`, or change `/admin` page concealment. Accept `Idempotency-Key`. Edit migrations (none needed).

## I/O & Edge-Case Matrix

| Scenario                 | Input / State                           | Expected Output / Behavior                         | Error Handling                  |
| ------------------------ | --------------------------------------- | -------------------------------------------------- | ------------------------------- |
| Read password policy     | admin, GET                              | 200 `PasswordPolicy`                               | —                               |
| Save password policy     | admin, `{policy, expected}` matches     | 200 saved `PasswordPolicy`; `/admin/security` revalidated | —                        |
| Stale save               | `expected` differs from stored          | 409 `conflict`, `stale: true`                      | UI refetches via GET            |
| Invalid policy           | breaks bounds or malformed `expected`   | 422 `validation_failed`, `fields` keyed by field   | UI focuses field                |
| Store unreadable/throws  | either policy endpoint                  | 503 `password_policy_unavailable`                  | UI shows retry text             |
| Save MFA policy          | admin, `{required, expected}`           | 200 `{required}`; three paths revalidated          | —                               |
| MFA stale / invalid      | expected differs / non-boolean body     | 409 stale / 422                                    | —                               |
| MFA store throws         | any                                     | 503 `mfa_policy_unavailable`                       | —                               |
| Require MFA without key  | `required: true`, no encryption key     | 503 `key_unavailable`                              | UI names `DATA_ENCRYPTION_KEY`  |
| Non-admin / demoted      | member; admin demoted under lock        | 403 `forbidden`, no `requiredRole`                 | —                               |

</frozen-after-approval>

## Code Map

- `src/app/(app)/admin/security/actions.ts` + `actions.test.ts` -- delete; logic moves to the service. `page.tsx` keeps SSR reads.
- `src/app/(app)/admin/users/actions.ts:124` -- `saveUserMfaRequirement` keeps its signature (story 7 moves it) but calls `saveMfaPolicyAsAdmin` instead of duplicating the body; update `actions.test.ts`.
- `src/lib/services/admin-security.ts` (new) -- `readPasswordPolicyAsAdmin(actor)`, `savePasswordPolicyAsAdmin(actor, {policy, expected})`, `saveMfaPolicyAsAdmin(actor, {required, expected, targetUserId?})`. Wrap store calls in try/catch → unavailable; map statuses: forbidden → `AdminForbiddenError`, stale → `ApiError` 409 `conflict` `stale: true`, invalid → `ValidationFailedError`, unavailable → `ApiError` 503 `password_policy_unavailable` / `mfa_policy_unavailable`, key-unavailable → 503 `key_unavailable`. Revalidate in try/catch. Pattern: `services/admin-users.ts`. Stores: `savePasswordPolicy(db, id, policy, expected)`, `readPasswordPolicyForAdmin(db, id)`, `saveMfaPolicy(db, {id, sessionVersion}, required, expected, targetUserId?)`.
- `src/lib/api/contract/admin.ts` -- add `getPasswordPolicy`, `savePasswordPolicy` (body `z.strictObject({policy: z.unknown(), expected: z.unknown()})`; store validates for field-level errors), `saveMfaPolicy` (`z.strictObject({required: z.boolean(), expected: z.boolean()})`, result `{required: boolean}`). Update `admin.test.ts`.
- `src/app/api/v1/admin/security/password-policy/route.ts` (GET, PUT) and `mfa-policy/route.ts` (PUT) -- `apiRoute(..., {admin: true, requireJsonBody: true})` on writes; colocated `route.test.ts` each, pattern from `users/[id]/delete/route.test.ts`.
- `src/components/arrivo/password-policy-settings.tsx` -- replace actions with `api()`; map `ApiClientError`: 409 stale → refresh + `STALE_MESSAGE`, 403 → forbidden text, 422 → `error.message` + first `fields` key as focus field, else unavailable. Update `.test.tsx` (mock `@/lib/api/client`).
- `src/components/arrivo/mfa-policy-settings.tsx` -- `onSave` wrapper calls `api(saveMfaPolicy)` and maps `ApiClientError` back to `MfaPolicySaveResult` statuses so `MfaRequirementControl` and `user-mfa-requirement.tsx` stay unchanged. Update `.test.tsx`.
- `tests/e2e/steps/password-policy.steps.ts:119-138` -- `clickAndWaitForAction` waits on the PUT `/api/v1/admin/security/password-policy` response (armed before click, awaited after) instead of `waitForServerActionResponse`.
- `tests/e2e/steps/mfa-policy.steps.ts:96-112, 223-236` -- instance toggle waits on PUT `/api/v1/admin/security/mfa-policy`; per-user toggle on the users action stays a server action. The replay step captures the PUT url and body and replays it with `page.request.put`, expecting 403 `mfa_enrollment_required` and `app_state.mfa_required` unchanged.
- `tests/e2e/features/api-admin.feature` + `steps/api-admin.steps.ts` -- non-admin 403 for the three endpoints, stale 409, invalid 422, admin read/save round trip.
- `tests/e2e/feature-map.mjs` -- add `services/admin-security.ts` to `api-admin`; add the new service and `src/app/api/v1/admin/security/**` to `password-policy` and `mfa-policy`; `contract/admin.ts` to both. Run `scripts/feature-map.test.mjs`.
- `docs/api-v1.md` -- three sections under `## Admin`; add `key_unavailable` to the error table; extend 503 rows. `api-reference.test.ts` enforces headings.

## Tasks & Acceptance

**Execution:**

- [ ] `admin-security.test.ts`, three `route.test.ts`, `contract/admin.test.ts`, `admin/users/actions.test.ts` -- write failing tests for the matrix (403 guard and under-lock, 409 stale, 422, 503s, revalidate-failure tolerated, `targetUserId` passthrough) -- tests first
- [ ] `src/lib/services/admin-security.ts`, `contract/admin.ts`, three route files -- new endpoints and `saveMfaPolicyAsAdmin`
- [ ] `admin/users/actions.ts` -- delegate to `saveMfaPolicyAsAdmin`
- [ ] `password-policy-settings.tsx`, `mfa-policy-settings.tsx` and tests -- switch to `api()`; delete `security/actions.ts` and its test
- [ ] `password-policy.steps.ts`, `mfa-policy.steps.ts`, `api-admin.feature`, `api-admin.steps.ts`, `feature-map.mjs` -- E2E waits, replay step, API scenarios, registration
- [ ] `docs/api-v1.md` -- document endpoints and `key_unavailable`

**Acceptance Criteria:**

- Given password-policy.feature and mfa-policy.feature admin scenarios on the production build, when an admin saves, then they pass waiting on the API responses.
- Given a signed-in member, when calling any new endpoint, then 403 `forbidden` without `requiredRole`.
- Given a stale save, when the UI receives 409 `stale`, then it shows the refreshed rules and requires another save.
- Given the replay scenario, when a session owing MFA enrollment repeats the captured PUT, then it gets 403 `mfa_enrollment_required` and the instance policy is unchanged.

## Implementation Notes

Implemented directly (no subagent). `saveUserMfaRequirement` maps the service errors back to `MfaPolicySaveResult` until story 7. Stale save is a legitimate 409, so the password-policy E2E save wait settles on any status.

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| docs: U+FFFD in three new `**Auth**` lines (verification-gap, edge-case, blind) | medium | patch | Verified 3 lines of corrupt bytes; restored the middle dot. |
| docs: new 503 rows duplicate existing `mfa_policy_unavailable` / `password_policy_unavailable` rows (all four lenses) | medium | patch | Verified at lines 63-67; merged into the existing rows. |
| 401 / 403 `mfa_enrollment_required` shown as admin-access or generic failure in both components (verification-gap, edge-case, blind) | medium | patch | `authRedirectPath` exists and other components use it; both components now redirect, and only code `forbidden` is the admin-access message. Tests added. |
| API E2E scenarios leave minLength 12 in the shared app, next scenario asserted 8 (blind) | medium | patch | Verified: only global-setup resets; scenarios now record, save relative, and restore. |
| Retry of a committed save answers 409 stale (blind, edge-case) | low | patch | Doc sentence added; behavior is the plan's `expected` design. |
| MFA has no GET to re-read after stale (blind) | false | reject | The page reads it server-side and the control tells the admin to reload; the intent lists no MFA GET. |
| non-`ApiClientError` rethrown from `saveInstancePolicy` (verification-gap, edge-case, blind) | false | reject | `MfaRequirementControl` wraps `onSave` in try/catch and shows the unavailable text; existing test "reports rejected transport failures". |
| unused imports in `users/actions.ts` (edge-case, blind) | false | reject | ESLint and tsc pass. |
| local 503 helpers instead of `AdminUnavailableError` (edge-case) | false | reject | That error carries `app_unavailable` / `retry_later`; the plan names distinct policy codes. |
| `z.unknown()` body looseness (edge-case, blind) | false | reject | Plan decision: the store validates for field-level errors. |
| `clickAndWaitForSave` 5s retry could double-click (edge-case, blind) | low | reject | Same retry shape as before; a fix adds complexity for an unlikely case. |
| 429 mapped to unavailable in the per-user action; unused route-test mocks; positional `ApiClientError` in shims; no E2E for `key_unavailable` (blind) | low | reject | Cosmetic or covered by unit tests; fixes add surface. |
| Intent alignment: reading A with C on the users side; per-user path unit-tested only (intent-alignment) | false | none | Descriptive; matches the plan, story 7 moves the Users tab. |

## Design Notes

Branch `story/11-3-admin-security-policies-api` → PR base `feature/api-v1`; switch back to `feature/api-v1` after opening. `key_unavailable` is the new 503 code (the ticket named only the status).

`saveMfaPolicyAsAdmin` returns `{required}` and throws mapped errors, so story 7 passes `targetUserId` and reuses it unchanged.

## Verification

**Commands:**

- `npx vitest run src/lib/services/admin-security.test.ts src/lib/api/contract/admin.test.ts "src/app/api/v1/admin" src/components/arrivo/password-policy-settings.test.tsx src/components/arrivo/mfa-policy-settings.test.tsx "src/app/(app)/admin"` -- expected: pass
- `npm run test:e2e:affected` -- expected: `password-policy`, `mfa-policy`, `api-admin` pass
- `build-validator` -- expected: lint, TypeScript, build, coverage, affected E2E pass

**Build-validator result:** Lint PASS; TypeScript PASS; production build PASS; coverage PASS (9160 tests, lines 98.51%, branches 94.96%; one unrelated `trip-notes-sortable` focus flake on the first run, green on rerun); affected E2E PASS (1008 passed, includes `password-policy`, `mfa-policy`, `api-admin`). Branch `story/11-3-admin-security-policies-api`; PR base `feature/api-v1`.
