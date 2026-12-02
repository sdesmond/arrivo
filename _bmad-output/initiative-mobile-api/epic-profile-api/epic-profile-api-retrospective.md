---
epic: epic-profile-api
date: 2026-12-02
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospective: Profile through the API (epic 9)

## Epic summary

Six tickets, build order 9.1 to 9.6, one linear PR chain onto `feature/api-v1` (#615, #616, #622, #623, #624, #625) with no other work interleaved on the first-parent spine. `pending_tickets` is empty (`tickets.py status`, 2026-12-02). Every row is `status: built`, `state: review`; none has been called `done`. The epic file has no closure decision yet.

| Ticket | Title | Status |
| --- | --- | --- |
| 9.1 | Edit profile fields through the API | built (`review`) |
| 9.2 | Upload and remove the avatar through the API | built (`review`) |
| 9.3 | Loyalty numbers and wishlist through the API | built (`review`) |
| 9.4 | Companions through the API | built (`review`) |
| 9.5 | Refactor sweep | built (`review`) |
| 9.6 | Verify profile end to end | built (`review`) |

**Ranges.** Baselines form one ancestor chain; `git_evidence.py` ran once per range. Every merge was measured.

| Ticket | Range | Commits / merges | PR |
| --- | --- | --- | --- |
| 9.1 | `108829bd..84935210` | 5 / 1 | #615 |
| 9.2 | `84935210..7a8c4478` | 5 / 1 | #616 |
| 9.3 | `7a8c4478..208fb008` | 5 / 1 | #622 |
| 9.4 | `208fb008..7db269f3` | 2 / 1 | #623 (one commit, 25 files) |
| 9.5 | `7db269f3..7faf5f09` | 3 / 1 | #624 |
| 9.6 | `7faf5f09..feb412b6` (HEAD), inferred | 3 / 1 | #625 |

Across `108829bd..feb412b6` there are 23 commits (6 merges) touching 70 files. Under `src tests docs scripts`, 63 files changed (+3,989/-2,077).

**Evidence inventory.** Available: the epic file (Done when and dated decisions), the initiative file, six plans (each with a Review Triage Log and Verification), `deferred-work.md`, the epic 8 retrospective and git history. Missing: story files (none were pulled; the entries hold the intent) and session logs (process lessons below come from the plans only). You gave no going-in concerns; the run did not pause for them.

## Findings

Sources: the plans, `git_evidence.py`, the current tree at `feb412b6`, and `bmad-review` (adversarial, edge-case, verification-gap) over the 7,528-line epic diff, weighted on the boundaries between tickets. I reopened every lens finding below in the current file before keeping it. Findings already in a story Review Triage Log or Plan Change Log were dropped. Tags in brackets show which lenses found each item.

### Spec reconciliation (Done when)

- **D1 met.** All eight profile actions are gone. `profile/actions.ts` exports only `changePassword` and `deleteAccount` (epic 10's, per epic Decision 2026-12-01), and `avatar-actions.ts` is deleted. The profile sections call `/api/v1/me*` through `useApiMutation`. 9.6's combined scenario asserts that no `Next-Action` POST reaches `/profile`, and it was mutation-checked (plan invariant table).
- **D2 met.** 9.6's combined scenario reloads after saving and after removing, for fields, photo, loyalty, wishlist and companions. Foreign-id ownership is snapshot-checked in `api-profile.feature`. Upload limits are covered by `profile-avatar.test.ts` and `me/avatar/route.test.ts`; the 9.6 follow-up removed the Playwright avatar-limit scenarios on purpose (plan Change Log).
- **D3 met, with mapping gaps.** Unit and route tests pass (see Behavior verification). The feature map is incomplete for shared modules the profile flows depend on (A3).

### Process and plan evidence

- **P1 (fix now, low). Ticket rows still `built`/`review`, fifth epic running.** Same as epic 8 P2, epic 7 F7 and epic 6 action 4. Epic 8's action 1 suggested making "mark done at merge" part of the PR checklist; nothing shows it was adopted.
- **P2 (process lesson). 9.4 fixed two shared-guard bugs on its own side only.** 9.4's triage patched "key validation overrides replay" and "only one document field error" in `companions.ts` (`checkDocumentKey`, :35-40, called inside `mutate` at :121 and :161). The same guard in `profile.ts:47-50` (9.1) still runs before `withIdempotency` and names only `passportNumber`. The NUL guard went the same way: L1 below. Each fix stayed inside the story that found it. Lesson: when a triage patch fixes a pattern, grep for its siblings in the epic before closing the finding.
- **P3 (accept). 9.4 shipped as one commit of 25 files** (`50537332`), against AGENTS.md's split-by-concern rule. The other stories split feat/refactor/test/docs.
- **P4 (fix now, low). Two unrelated unit flakes made coverage pass only on retry, and neither is tracked.** 9.5 hit a trip-notes focus assertion; 9.6 hit a setup-link dialog assertion (plans, Verification). `deferred-work.md` has no entry for either.
- **P5 (accept). 9.5's intent-alignment lens did not run** because it hit the agent limit. The lead checked alignment by hand (plan, Review Triage Log). The scope is narrowed and the narrowing is recorded.

### Aggregate views

- **A1 architecture delta (clean).** No `src/lib` file imports `@/app` (grep). The four new services sit beside the epic 1-8 services and use the shared `withIdempotency`, `lockClientIds`, `refuseRecentlyDeleted` and `guardTransactionDeadline`. `companions.ts` imports `TRAVEL_DOCUMENTS_NEED_KEY`/`travelDocumentsNeedKey` from `profile.ts` (`:22`), a service-to-service dependency as 9.1 intended.
- **A2 lock order (clean, undocumented).** Every path that takes the user lock takes the client-id lock first: `profile-lists.ts:46-47`, `:154-155`; `companions.ts:95-96`. Update and delete take only the client-id lock plus a row lock. `profile-avatar.ts` `swapImage` locks the user row with its own `.for("update")` rather than `lockUserForUpdate`. No deadlock exists today. The order is written down only in `adr-client-uuids-are-locked-before-the-trip-lock.md`, which covers trip-scoped resources, not user-scoped ones [adversarial].
- **A3 feature-map gaps (fix now, low).** The `api-profile` and `profile` entries (`feature-map.mjs:909-963`) omit `src/lib/services/deletion-records.ts` and `client-ids.ts`, which all three list services import. Those modules map only to the API checklist entry (`:160-165`), so a change to them never selects the profile foreign-delete, tombstone or keyed-replay scenarios. `file-cleanup.ts` reaches `profile` through `STORAGE` but not `api-profile` [adversarial, edge-case].
- **A4 size growth (accept).** No god class. 9.5 brought `preferences-section.tsx` to 248 lines and `identity-section.tsx` under 250 by extracting `profile-photo-editor.tsx` (170). `companion-row.tsx` is 318 lines and was already that size before the epic (+55/-50). The largest new services are `profile-lists.ts` (236) and `companions.ts` (212). The biggest churn is deletions: `actions.test.ts` -600, `actions.ts` -330, `avatar-actions*.ts` -431.
- **A5 duplication (accept).** `profile-lists.ts` has two near-identical add/delete pairs for loyalty (:30-138) and wishlist (:140-236). This keeps each resource readable, the shape copies the packing-templates exemplar, and the pairs have not diverged.
- **A6 pattern divergence, the profile UI didn't adopt 9.4/9.5 fixes (defer, medium).** 9.4 made companion inputs read-only while saving and 9.5 kept edits made during a pending save dirty. Their siblings did not follow: (a) `identity-section.tsx:59` and `passport-section.tsx:65` call `onDirtyChange(false)` on success unconditionally, so text typed during the save is treated as saved and the page guard (`page-client.tsx:58-67`) lets you leave; (b) loyalty and wishlist inputs stay editable while adding, `onSuccess` clears text typed since, and Enter (`loyalty-section.tsx:120-122`, `wishlist-section.tsx:27`) skips the disabled button and sends a second POST while the first is in flight [adversarial, edge-case].

### Diff-scope lenses (cross-ticket boundaries)

- **L1 (fix now, medium). The NUL guard covers companions only.** `hasNoNullCharacter` (`contract/profile.ts:107-130`, from 9.4) is not applied to profile `name` (:32), `passportNationality` (:64), loyalty `programName`/`memberNumber` (:162-163) or wishlist `name` (:183). Postgres `text` rejects `\0` (22021), and `src/` maps no such error, so these requests return 500. 9.3's acceptance criterion says "422 with a field error, never 500". 9.4's triage recorded the same failure for companions [all three lenses].
- **L2 (fix now, medium). The `PATCH /me` travel-document key guard misses two fixes companions got.** `profile.ts:47-50` runs before `withIdempotency`, so a keyed retry made after `DATA_ENCRYPTION_KEY` is removed gets 422 instead of its stored 200. When both numbers are sent, only `fields.passportNumber` is reported, and `passport-section.tsx:60-63` always sends both. `profile.test.ts:97-107` pins the old order (`expect(mocks.transaction).not.toHaveBeenCalled()` at :105) [all three lenses].
- **L3 (fix now, medium). A whitespace-only display name crashes Profile.** The bug predates the epic but sits in a touched hunk. Typing only whitespace in Display name crashes Profile. `getInitials` (`identity-section.tsx:21-27`) receives the live `name || null`; `" ".trim().split(/\s+/)` is `[""]`, so `parts[0][0].toUpperCase()` throws. The live-name call was already there at 9.4's head (`7db269f3`, line 52) [edge-case].
- **L4 (defer, medium). `passport-section` sends all four document fields on every save** (`passport-section.tsx:55-66`), unlike the sparse patches in companion-row and preferences. Editing only the nationality re-sends the stored passport number, which needs the key (422 without it). A web form left open also overwrites document fields mobile changed since the page loaded [adversarial].
- **L5 (defer, low). Profile document fields are not trimmed or blank-to-null like the companion ones.** Profile `passportNumber`, `passportNationality` and `knownTravelerNumber` (`contract/profile.ts:58,64-65`) store `""` or padded values. Companions use `nullableCompanionText` (:102-108). Whitespace-only input also trips the key check [adversarial, edge-case].
- **L6 (defer, low). No per-user cap on loyalty numbers or wishlist entries.** Companions cap at `MAX_COMPANIONS` (`companions.ts:111-120`). `profile-lists.ts:72-85`, `:180-187` have no cap, and `GET /me` returns every row unpaginated. This matters once mobile or script clients call the public API [adversarial, edge-case].
- **L7 (defer, low). Companion `username` has no length limit** (`contract/profile.ts:130`, documented without one at `docs/api-v1.md:313`). The column is unbounded `text` [adversarial, edge-case].
- **L8 (defer, low). A decode failure still spends avatar quota.** `assertWithinRateLimit` runs before `processAvatarImage` (`profile-avatar.ts:47-55`), which 9.2's frozen intent required ("before decode"). `docs/api-v1.md:275` says nothing changes on a 422, which is true of storage but not of the budget. The rate-limit placement is pinned only against type-invalid files (`profile-avatar.test.ts:159-165`); moving it between the two validators passes every test [adversarial, verification-gap].
- **L9 (fix now, low). Docs and dead types.** Companion endpoint headers use `|` instead of `·` (`docs/api-v1.md:311,319,327`). The thresholds are documented as "0–100" although the contract requires integers (`:265`, contract `:26`). `UpdateUserProfilePatch` (`src/data/types.ts:536`) has no references, and its `passportExpiry` cannot be null [adversarial, edge-case].
- **Accepted, low:** `isNameDirty` compares untrimmed input with the trimmed saved name (`identity-section.tsx:36`), so "Bob " stays dirty after saving. It is cosmetic and folds into A6's dirty-tracking fix.

## Behavior verification

- Vitest over 35 epic test files (four services, deletion records, contract, upload policy, every `/api/v1/me*` route, every profile component, `feature-map.test.mjs`, `api-reference.test.ts`): **525 passed**.
- E2E: `node scripts/run-e2e.mjs "--grep=@feat:profile|@feat:api-profile|@feat:preferences"` on a fresh production build at `feb412b6`: **47 passed**. That covers `profile.feature` (including 9.6's combined migrated-operations scenario), `api-profile.feature`, and both preferences features.
- The first E2E attempt failed TypeScript on a stale, gitignored `.next-validate/types/validator.ts` written at 11:19 today. It referenced routes epic 8 deleted (`src/app/api/mapbox/static`, `src/app/api/trips/[tripId]/routing/*`), so it came from a build of an older tree. I moved it to the job's temp folder, and the next `build-validator` run regenerates it. This is not an epic 9 defect, but anyone whose `.next-validate` came from an older checkout will see the same failure.
- Not exercised by hand in a browser. L3 rests on reading the code.

## Previous-retro follow-through

Epic 8 retrospective (`epic-locations-routing-api-retrospective.md`), Action items:

1. **Process owner: mark 8.1-8.8 done.** Landed: every 8.x row is `state: done` (`tickets.py status`). The "mark done at merge" checklist suggestion has no evidence (see P1).
2. **Developer: add a Directions timeout test in `route.test.ts` (L13).** Not landed. `route.test.ts` still stubs `fetch` with a ready-made `TimeoutError` (:234, :313-318). Grep for `signal|AbortSignal|3000` finds nothing.
3. **Developer: add the transit sentence to the day-summary and conflicts sections (L8).** Not landed. The Routing preamble (`docs/api-v1.md:931`) now says a transit lookup costs nothing, and distance says transit is `unavailable` (:949). The day-summary (:953-971) and conflicts (:973-985) sections still don't say it.
4. **Developer: decide and fix the transit walk fallback (L1).** Not landed. `resolveHopRoute` still returns on a non-ready first route (`route.ts:212-213`), and no decision is recorded in `deferred-work.md` or the epic file.
5. **Process owner: schedule routing cost (L2), the membership model (L9) and routing-hook auth (A4) before epic 14.** Partly landed. L2 was fixed by `fix/routing-mapbox-spend` (`deferred-work.md:516-521`, completed 2026-12-01). No entry exists for L9 or A4.
6. **Developer: route-cache volume (L3) plus the 0016 release-note line (L4).** Partly landed. Coarser origin rounding shipped with item 5's fix. No release-note line was found (no `CHANGELOG.md` or docs hit for `0016`/`CONCURRENTLY`; no release has been cut since).
7. **Developer: logging hygiene (L5-L7, A2), as one `deferred-work.md` entry.** No evidence found: no entry.
8. **Process lesson: verify stories mutation-check every absence assertion.** Landed. 9.6's invariant table records a mutation for every absence assertion (16 + 5 injected regressions, each failing at its intended check).

## Action items

All of these are proposed remediation for the normal dev loop; none was applied.

1. **Process owner: mark 9.1-9.6 done** through `bmad-ticket`, and record the closure decision in the epic file (P1). This is the fifth epic in a row that needed it afterwards: put "mark the ticket done" in the story PR checklist or in `bmad-build`'s finish step.
2. **Developer: one fix-up story, "profile API guard parity"**, before epic 10 edits `profile/actions.ts`:
   - L1: apply `hasNoNullCharacter` to profile `name` and `passportNationality`, the loyalty fields and wishlist `name`, as a shared helper. Extend the `it.each` at `contract/profile.test.ts:94`.
   - L2: move the key check in `profile.ts` inside `mutate` and report both document fields. Share `checkDocumentKey` with `companions.ts`. Replace `profile.test.ts:105`'s "no transaction" pin with a keyed-replay-without-key case and a both-fields case.
   - L3: guard `getInitials` against a whitespace-only name, and add a component test that types `" "`.
   - L9: fix the companion header separators, document integer thresholds, and delete `UpdateUserProfilePatch`.
   - L8 test only: add a rate-limit test with the mismatched-bytes file (`profile-avatar.test.ts:125`) so the limiter's position after both validators is pinned. Also say in `docs/api-v1.md:275` that a decode-failure 422 counts against the budget.
3. **Developer: register `src/lib/services/deletion-records.ts` and `client-ids.ts` (and `...STORAGE` for `api-profile`)** in the `profile` and `api-profile` entries of `tests/e2e/feature-map.mjs` (A3). Small; can ride with item 2.
4. **Developer: add one `deferred-work.md` entry, "profile UI save-race and sparse-patch parity"** (A6, L4, the `isNameDirty` trim): confirmed-draft dirty tracking in identity and passport, read-only inputs plus an `isPending` guard on Enter in loyalty and wishlist, and a sparse passport PATCH.
5. **Developer: add one `deferred-work.md` entry, "profile API limits before epic 14"** (L5, L6, L7): trim and blank-to-null for profile document fields, caps for loyalty and wishlist rows, and a length limit for companion username. Each one changes the public contract, so decide before mobile contracts ship.
6. **Developer: add `deferred-work.md` entries for the two unit flakes** (P4): the trip-notes focus assertion (9.5) and the setup-link dialog assertion (9.6). Both passed on retry, with cause unknown.
7. **Process lesson (P2), owner: process owner.** When a story's triage patches a pattern (a guard, a validator, a UI race), the fix includes a grep for the same pattern in the epic's earlier services and components. Fix or log each sibling before closing the finding. Add this to the refactor-sweep story template: 9.5 would have caught L1, L2 and A6.
8. **Process owner: carry over the epic 8 items that did not land** (follow-through items 2, 3, 4, 5's L9/A4 entry, 6's release note, 7). Either schedule them with action 5 before epic 14 or record a decision to drop them.

## Decision records

You approved both on 2026-12-02. Both are written and not yet committed. Neither was covered by an existing ADR. `adr-file-deletions-survive-transaction-commit.md` already covers 9.2's queued avatar deletion, and `adr-client-uuids-are-locked-before-the-trip-lock.md` covers client-id replay rules, so neither of those was proposed.

1. **`docs/decisions/adr-profile-list-deletes-answer-204-for-foreign-ids.md`**: owner-scoped 204 deletes for loyalty, wishlist and companions, an exception to `adr-api-access-statuses.md`; a foreign companion PATCH stays 404. Source: epic Decision 2026-12-01, plans 9.3 and 9.4, commits `4569e3a2` and `50537332`. The record states that no separate reason was written down for keeping PATCH at 404.
2. **`docs/decisions/adr-companion-writes-return-only-the-id.md`**: companion POST and PATCH return `{ id }` so replay storage never holds travel documents. Source: plan 9.4 Boundaries, commit `50537332`.

## Acceptance verdict

**accepted-with-open-items**, criteria declared. D1-D3 are met on the evidence above, and all six tickets are finished (`built`). Targeted Vitest (525) and profile E2E (47) pass on `feb412b6`. No finding blocks a Done when item. L1-L3 are real defects (a 500 where 422 is promised, a non-replayable retry, a page crash on whitespace input), but they are edge inputs outside the declared criteria. They are routed to action 2, and they should land before epic 10 starts editing the same files. Open items: actions 1-8. The epic file records no human closure decision yet.

## Open questions

- L5-L7: should the profile API's limits (blank-to-null documents, list caps, companion username length) be fixed now, while only the web client calls these endpoints, or left to epic 14? Each one changes the public contract.
- Should action 2 run as its own fix story on `feature/api-v1`, or as the first story of epic 10, which edits the same profile files?
- Epic 8's unlanded items (action 8): schedule them or drop them by decision, so they stop carrying forward without an owner.
