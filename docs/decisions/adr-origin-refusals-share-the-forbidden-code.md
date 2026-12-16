# Origin refusals share the 403 `forbidden` code

Date: 2026-12-06. Status: accepted (decided in the epic 11 retrospective remediation).

The origin and content-type check (`src/lib/api/csrf.ts`) answers 403 `forbidden`, the same code a signed-in non-admin gets from an admin endpoint, so a client cannot tell them apart by code and the web admin screens show both as lost admin access. We keep one code rather than adding a separate one for the origin refusal. Why: a new code would change the documented `/api/v1` CSRF answer that 23 E2E table rows and the route tests assert, two epics before the epic 14 contract freeze, and the misleading text appears only when a proxy breaks the client headers, which breaks every page anyway. `docs/api-v1.md` documents the ambiguity. Source: `plan-epic-11-retrospective-remediation.md` (L-1 decision), commit `835591bb` (PR #661).
