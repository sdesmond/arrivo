---
type: epic
title: "Arrivo is ready for the mobile app"
parent: none
covers: []
after: []
assignee: ""
risk: medium
---

# Arrivo is ready for the mobile app

## Description

The arrivo-mobile app ([sdesmond/arrivo-mobile](https://github.com/sdesmond/arrivo-mobile)) never imports Arrivo source. It reads the server's `/api/v1`, gates features by the capabilities `GET /api/v1/meta` lists, and copies `docs/openapi.json` and a design export from a tagged Arrivo release. This epic holds the Arrivo server and web PRs that the app's architecture needs. Each is a normal Arrivo PR with its own tests and docs. The app's planning (spec, architecture AD-1..AD-23, UX) is kept in that repo and is cited here by AD id.

## Outcome

A tagged Arrivo release gives the app everything it gates on: two new capabilities in `meta`, a stated time convention, a design export with a drift test, contrast-checked tokens, and a published privacy policy. The web app looks and behaves the same as before, apart from the contrast fixes.

## Requirements

Source: the [app architecture](https://github.com/sdesmond/arrivo-mobile/blob/main/_bmad-output/initiative-mobile-offline-app/architecture-mobile-offline-app/architecture-mobile-offline-app.md), cited by AD.

- E1: Capability `stored-file-validators`: `/api/storage/**` answers with `ETag` and `Content-Length`, and serves Range requests with `206`. (AD-8, AD-7)
- E3: Capability `offline-structure-writes`: the structural writes (trip create, day append, day remove, trip dates, trip delete, cover upload) accept client-supplied ids. Destructive ones refuse with `conflict` when they would delete anything the client did not confirm. (AD-8, AD-19)
- E4: `docs/api-v1.md` states the wall-clock time convention for event and reservation times. (AD-13, AD-15)
- E5: `globals.css` has a named text size and weight scale. Web components use it instead of inline `calc(Npx * var(--font-scale))` sizes and inline weights. (AD-22)
- E6: Every foreground/background pair the shared contrast test checks passes, in light and dark, at 4.5:1 (3:1 for large text and icons). A text-on-danger token is added and `--fg-on-accent` is defined. (AD-22, AD-23)
- E7: Arrivo generates and commits `design/tokens.json` (with `formatVersion` and a JSON schema) and `design/fonts/`, and a drift test keeps them equal to their sources. (AD-22)
- E8: A privacy policy is published on the docs site. It states that data goes only to the server the user enters, and it can be linked from the store listings and the app's Profile page. (AD-20)

## Done when

1. `GET /api/v1/meta` on a build from main lists `stored-file-validators` and `offline-structure-writes`. `docs/api-v1.md` and `docs/openapi.json` describe each one, and `api-reference.test.ts` and `openapi.test.ts` pass.
2. A ranged `GET` on a stored file returns `206` with the requested bytes, and a conditional `GET` with the file's `ETag` returns `304`.
3. Replaying any structural write with the same client ids and `Idempotency-Key` changes nothing the second time. A `day.remove` or `trip.dates` that would delete an item the client did not list is refused with `conflict`.
4. The contrast test passes for every listed pair in light and dark, and the design drift test passes on a clean checkout. The affected Playwright E2E still pass.
5. The privacy policy page is live on the docs site at a stable URL.

## Boundaries

This epic is limited to Arrivo server, web and docs changes, built in this repo. App code, the app's copy of `openapi.json` and `design/`, and store listings belong to arrivo-mobile. Moving an event to another day is out of scope: the API has no move, and the app doesn't offer one (user, 2026-12-17; tracked in issue #720). The existing `edit-conflicts` capability is also out of scope: the app ignores it on purpose (AD-8). Live-update streams are unchanged.

## References

- architecture — https://github.com/sdesmond/arrivo-mobile/blob/main/_bmad-output/initiative-mobile-offline-app/architecture-mobile-offline-app/architecture-mobile-offline-app.md (AD-7, AD-8, AD-13, AD-15, AD-19, AD-20, AD-22, AD-23)
- design — https://github.com/sdesmond/arrivo-mobile/blob/main/_bmad-output/initiative-mobile-offline-app/ux-mobile-offline-app/DESIGN.md (colour pairs the contrast test checks, `status` section)
- api — docs/api-v1.md, docs/openapi.json
- code — src/lib/api/contract/meta.ts (capability enum), src/app/api/storage/[...path]/route.ts, src/app/globals.css, src/lib/size-tokens.ts, src/lib/trip-tints.ts, src/lib/budget.ts, src/lib/utils.ts (covers), site/ (docs site)

## Notes

- Decision: the planning for the mobile app moved to arrivo-mobile, and this repo keeps only this epic (user, 2026-12-17).
- Assumption: release timing is not part of this epic. The app pins whatever tag first contains these PRs.
- Decision (2026-12-17, user approved): there is no cross-layer tracer bullet. The stories are separate PRs in three lanes (API, design, docs). Entry 1 goes first because it turns the meta capabilities into the enum that 4 extends.
- Decision (2026-12-17, user approved): the API lane is chained 1 → 3 → 4 because each story edits the meta enum, `docs/api-v1.md` and the generated `docs/openapi.json`. The design lane runs 6 → 11 → 7 → 8: they all edit `globals.css`, and the export needs the final scale, the weight set and the contrast pair list.
- Decision: moving events between days is dropped from this epic. The API has no move, so the app doesn't offer one. E2 and entry 2 are retired, and their ids are not reused. Reservation-linked entries are never moved by dragging; a reservation's day changes from the Reservations screen (user, 2026-12-17).
- Decision (2026-12-17, user): every story in this epic branches from `feat/mobile-app-prerequisites` and ends with a PR into that branch, not `main`. This applies to builds, review diffs and PR bases. The feature branch reaches `main` through its own PR once the epic is done.
