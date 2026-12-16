# Row versions are maintained by a database trigger

Date: 2026-12-16. Status: accepted (decided in story 14.2).

Conflict detection needs a `version` on the twelve trip-content tables that rises on every content change, including indirect writers such as expense conversion, a reservation extending the trip, or a section removal. One `BEFORE UPDATE` trigger function (`bump_row_version`, `drizzle/0021_row_version_trigger.sql`) does this instead of each service: it compares the old and new row as JSON, ignoring `position`, `version` and `updated_at`, so one rule covers every table and every writer and a no-op write is free. A write that must not count sets `arrivo.keep_version` to `on` for its transaction; only the automatic cover saved at trip creation does (`src/lib/services/trips.ts`). The setting covers every update in that transaction. The cost is a row-to-JSON conversion per update, accepted at this scale. A new trip-content table needs its own trigger, and mocked-database unit tests cannot exercise it, so behavior is proved in E2E.

Source: plan `story-give-every-trip-row-a-version-plan.md`, commit `69d0d4ca` (merge of story 14.2). See [If-Match refuses stale edits](adr-if-match-refuses-stale-trip-content-edits.md).
