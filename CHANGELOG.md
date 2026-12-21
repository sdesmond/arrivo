# Changelog

## [Unreleased]

## [0.12.0] - 2026-12-21

No migrations, Docker, port or environment changes. Nothing to do when updating.

### Added

- A [privacy policy](https://sdesmond.github.io/arrivo/support/privacy/) page on the docs site.
- For apps using `/api/v1`: stored files send an `ETag` and answer conditional and range requests; trip creation and
  day append accept ids chosen by the app; day removal and trip date changes can refuse to delete content the app has
  not seen; and a retried cover upload no longer stores a second file. `GET /api/v1/meta` lists the new
  `stored-file-validators` and `offline-structure-writes` capabilities.

### Changed

- Some text, borders, badges, switches and overlays are darker or stronger in both light and dark themes so they meet
  contrast guidelines. Text on light trip covers has a shaded backdrop to keep it readable.

## [0.11.0] - 2026-12-16

### Upgrading

- **Back up PostgreSQL and the `storage` folder before updating.** Nine database migrations (`0014`–`0022`) apply
  as the app starts; source installs run `npm run db:migrate` first. Migration `0018` removes the old Auth.js tables,
  so to roll back to 0.10.0 you must restore that backup.
- Sign-in now uses Arrivo's own database sessions. Anyone whose only sign-in came through the old Auth.js flow must
  sign in once after the update; other sessions keep working. Anyone partway through a two-factor sign-in when you
  update has to start it again.
- Setup, password reset and recovery links that someone opened before the update show "link unavailable" until they
  open the original link again.
- Over plain HTTP, `NEXTAUTH_URL` (or `AUTH_URL`) must be exactly the address people type in the browser, scheme and
  port included. If it differs, sign-in and every save fail with "Request origin is not allowed." Installs served over
  HTTPS are not affected.
- Sign-in and first-admin setup now need JavaScript in the browser; the no-JavaScript fallback is gone.

### Added

- A versioned JSON API under `/api/v1`, which the web app now uses for every change it makes. Apps can sign in to it
  with their own sessions. See [`docs/api-v1.md`](docs/api-v1.md) and the OpenAPI description in
  [`docs/openapi.json`](docs/openapi.json).
- Admin **Activity** records when someone turns two-factor authentication on or off or regenerates their recovery
  codes, and its filter lists those actions.

### Changed

- **Profile → Security** lists browsers and apps together under **Browsers and apps**, each with a **Sign out**
  button (was **Your browsers** with **Remove**). A browser signed out this way still skips the two-factor code at
  its next sign-in if it was trusted.
- The budget **Warning %** goes up to 90%, and raising it to **Danger %** or above moves Danger 10 points higher.
- New packing sections, in trip lists and templates, appear above the existing sections.
- Checklist, packing and document controls have 44px touch targets, so those rows are slightly taller. The
  reservation date editor's time inputs are taller and resize with the font-size setting.
- A save that gets no answer within 30 seconds shows "The request timed out. Try again." instead of hanging.
- The confirmation for a trip date change that drops days now says how many reservation files will be deleted.
- Location searches travel as URL query strings, so a reverse proxy's access log can record what people type there,
  including home or lodging addresses.
- Mapbox use is lower: route lookups are counted per Directions call, transit lookups no longer call Mapbox, and the
  Now Card's distance reuses cached routes for small moves. A map image that Mapbox doesn't start sending within
  10 seconds fails instead of hanging.
- Mapbox and Unsplash failures are logged as one `[maps]` or `[covers]` line naming the cause.
- With `UNSPLASH_ACCESS_KEY` set, picking a searched cover tells Unsplash about the download, as its API guidelines
  require.
- Records that make a retried save safe are kept for 30 days instead of 24 hours, so a retry after a long outage
  can't create a duplicate.

### Fixed

- Schedule conflicts show on days that also have a reservation.
- Rapid edits to an event keep the latest value, and closing a note or leaving a tab while a save is in flight no
  longer loses it.
- Adding a note, event or checklist no longer saves it twice when Enter is followed by a click elsewhere. A retried
  or double-submitted create (checklist, item, trip, document, cover) no longer makes a duplicate.
- Clearing a day's subtitle saves.
- Documents between 10 MB and 25 MB upload.
- Saving a map cover works, and the photo grid still loads when the map lookup fails. Picking a place in cover
  search no longer searches again, and only the latest pick applies.
- Creating a trip no longer stalls when Mapbox is slow.
- Reopening a trip's edit sheet right after saving shows the saved values.
- Saving a template from a trip with several packing lists saves only the open list. Pulling a template keeps both
  entries when a section and an item share a name. A failed template rename keeps the original title, and a failed
  list create keeps what you typed.
- Preference edits made while a save is in progress are kept.
- The Profile page no longer crashes when a display name is only spaces.
- Deleting your account or turning off two-factor no longer stalls or shows an error after it succeeded.
- A failed sign-out shows a message instead of an error page.
- The recovery-codes dialog's buttons fit narrow screens.
- Live updates (role changes, trip deletion, sharing) reach open pages.
- Trip covers are removed from storage when their trip is deleted or the cover is replaced. Files of a deleted event
  are cleaned up even if the server stops partway through.
- Expired route-cache and retry records are deleted by the regular maintenance pass.

### Security

- Account lockouts hold during a burst of parallel wrong passwords or codes: the lockout starts at the configured
  limit instead of after every in-flight guess has been checked.
- A two-factor sign-in ticket works only once.
- A session that was signed out can no longer change the password, change two-factor settings or delete the
  account.
- First-admin setup accepts only browser requests from Arrivo's own address.

## [0.10.0] - 2026-11-27

### Upgrading

- The server now checks GitHub for new releases. It is on by default, including on existing installs, and sends
  nothing about your instance. To turn it off, add `UPDATE_CHECK: "false"` under the `app` service's `environment` in
  your `docker-compose.yml`. Nothing else is needed to update.

### Added

- When a newer release is out, admins see **Version X.Y.Z available** at the bottom of the desktop sidebar, linking to
  its release notes. The server asks GitHub at most once a day, or hourly after a failed check.
- Itinerary events, notes and checklists can be reordered from the keyboard: focus a row's drag handle, press Space or
  Enter, move with the arrow keys, then press Space, Enter or Tab to drop, or Escape to cancel. Screen readers
  announce the row and its position.

### Changed

- Itinerary drag handles moved to the left of each row and are always visible, instead of appearing on hover next to
  Delete. The handle and delete icons are larger with bigger tap targets, so long event names wrap a little sooner on
  phones.

### Fixed

- Viewers see packing lists as read-only. Controls to add, rename, check off, reorder and delete, which always failed
  for them, are gone.
- The box for editing an itinerary note grows to show all of a long, wrapped note.

### Security

- Updated Next.js to 16.4.6, along with patched versions of PostCSS and Vite. Updating Arrivo as usual picks them up;
  if you build from source, rebuild.

## [0.9.0] - 2026-11-06

### Upgrading

- A database migration (`0013`) runs on start. It widens the check on the admin "Maximum length" password setting
  from 15–20 to 15–30; no data changes and no action is needed.
- If a reverse proxy or other gateway already sets `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`,
  `Permissions-Policy` or `Strict-Transport-Security`, responses now carry Arrivo's copy too. Remove the duplicates
  from the proxy, or let it overwrite them. Anything that embeds Arrivo in a frame on another origin stops working.

### Changed

- Deleting your own account asks for your current password.
- Admins can set the password **Maximum length** up to 30 (was 20). The default stays 20. Sign-in and the
  delete-account dialog accept passwords up to 30 characters, counted in characters like the password rules.
- Input limits are stricter. A trip name is required and holds up to 100 characters, notes up to 5,000, and other
  fields have caps to match; expense amounts top out at 50,000. Text already saved beyond a cap is still shown, but
  has to be shortened before you can edit it. Impossible dates and out-of-range coordinates are refused.
- Uploads are checked against their contents. A document or cover must really be the file type it claims (PDF, JPG,
  PNG, GIF, WEBP, HEIC or AVIF), and a PDF must start with its header, so files renamed to look like a PDF are
  refused.
- Cover image URLs must be http(s), a built-in graphic or a file uploaded to the same trip.
- Buttons keep their label while saving and show a spinner, instead of swapping the text. Save stays disabled on
  existing records until you change something.
- One "Copied to clipboard" message confirms every copy. Messages are gone where the result is already visible: role
  changes, leaving a trip, changing currency, deleting an account, sending or answering invitations, and the "items
  added" banner after pulling packing templates (skipped duplicates are still reported).

### Fixed

- Profile photo uploads are limited to 10 a minute per person, and overlapping uploads no longer leave an unused file
  behind in storage.
- A malformed trip link now shows "not found" instead of an error page.

### Security

- Closed a path-traversal hole that could delete files outside the storage folder through a crafted stored URL.
- Closed mass-assignment holes: a crafted request can no longer write role, two-factor or password fields through a
  profile update, or move itinerary items to another trip.
- Documents, expenses, reservations and packing template items can no longer be linked across trips or templates.
- The static map route requires sign-in. Map, place search, cover search and routing requests have per-person
  limits (120 a minute, 30 for Unsplash), and routing accepts at most 100 events.
- Added baseline security headers on every page: `X-Content-Type-Options`, `X-Frame-Options: SAMEORIGIN`,
  `frame-ancestors 'self'`, `Referrer-Policy`, `Permissions-Policy` and HSTS (6 months). Browsers ignore HSTS over
  plain HTTP.

## [0.8.0] - 2026-11-05

### Added

- People can add a profile photo (Profile → hover or focus the picture to upload or replace it, Remove sits underneath).
  JPG, PNG or WEBP up to 5 MB; the server crops it square, re-encodes it to a 256×256 WebP and never keeps the
  original. Photos show on the profile page, sidebar, trip cards, now-card stacks and the Share dialog, with initials
  when there is no photo. Any signed-in user can see any other user's photo. Files are stored in the existing storage
  folder under `user-avatars/` and are deleted with the account.
- Passport and Known Traveler Numbers have copy buttons.

### Changed

- Text is larger. The Small, Medium and Large font sizes are now 16, 18 and 20 px (previously 13, 16 and 18), and the
  default moves from 16 to 18 px, so everyone sees larger text until they pick a size.
- Icon controls for loyalty programs, wishlist items and companions on Profile are now 44 px tall and wide.
- Saving on Profile, and saving retention or password rules under Manage app, no longer shows a separate success
  message. Buttons still show a pending label while saving, and errors still appear.
- Maps use MapLibre GL 6.

### Fixed

- Copy buttons (Profile, recovery codes, setup links and the two-factor setup key) now work when Arrivo is served
  over plain HTTP, such as a LAN address, where browsers withhold the Clipboard API. They fall back to selecting and
  copying the text, and the loyalty copy button no longer says "Copied!" when the copy failed.
- Tapping **View in Itinerary** on a map pin no longer jumps back to the Map tab a few seconds later.
- The unavailable search button no longer appears on mobile Trips.

### Security

- Updated Auth.js (`next-auth` 5.0.0-beta.32), which fixes advisories including two rated critical: authentication
  checks that failed open after a configuration error, and an email-address normalization bypass. Updated MapLibre GL to
  6, which fixes a critical XSS sanitizer bypass, and `nanoid` and `source-map-js` (both high).

## [0.7.0] - 2026-11-03

### Upgrading

- **Migrations:** three new database migrations (0010–0012) apply on start. Defaults keep current behavior: passwords
  need 8–20 characters with no required character types, and two-factor authentication stays optional. Existing
  passwords and sessions are unaffected.
- **Before requiring two-factor authentication,** make sure `DATA_ENCRYPTION_KEY` is configured. Saving a requirement
  fails without a working key.

### Added

- Admins can set password rules under Manage app → Security: minimum length 8–16, maximum length 15–20, and a minimum
  count of uppercase letters, numbers and special characters (0 means not required). The rules apply when setting a
  new password in first-admin setup, account setup, reset, recovery and Profile, with a live checklist as people type.
  Sign-in never applies them. Passwords over 72 bytes are rejected.
- Admins can require two-factor authentication for everyone (Manage app → Security) or for individual accounts
  (Manage app → Users, "Require 2FA"). Requirements apply at next sign-in; existing sessions continue. People who
  haven't enrolled must set up an authenticator app and save recovery codes, then sign in again before reaching
  trips. Required accounts can't turn it off, and turning the instance requirement off clears individual
  requirements without disabling enrolled two-factor authentication.

### Changed

- The Share dialog's invite field is now a picker of registered users, so a mistyped username can't be submitted.
  It excludes you, current collaborators and pending invitees.
- Profile → Identity and Account are merged into one Account tab, and Change password opens in a dialog.
- The Support Arrivo card sits above the metrics on Admin → Overview.

## [0.6.2] - 2026-11-03

### Added

- User guide and self-hosting documentation at <https://sdesmond.github.io/arrivo/>.

### Fixed

- Account setup, password reset and recovery links no longer redirect to `http://0.0.0.0:4850` after opening when
  `NEXTAUTH_URL` is set. Unexpired links already sent work once you update.

## [0.6.1] - 2026-11-02

### Upgrading

- **Account links:** if not already configured, set `NEXTAUTH_URL` to the address users open Arrivo at,
  using the public reverse-proxy or tunnel address when applicable, including the scheme and any nonstandard port.
  Recreate the app container or redeploy the stack, then generate
  fresh setup or password reset links. This clarifies an existing requirement; previously copied links keep their
  old address. `AUTH_URL` is a fallback when `NEXTAUTH_URL` is unset.

### Added

- Admin → Overview includes a Support Arrivo card linking to GitHub Sponsors and Ko-fi.

### Changed

- Refreshed logo, SVG wordmark and browser tab icon. Sign-in, initial admin setup and new-user account setup
  show larger branding, with more space between the branding and sign-in form.

### Removed

- Inactive Search entry from the desktop sidebar and mobile navigation.

## [0.6.0] - 2026-10-31

### Upgrading

- **Docker:** the container now listens on port 4850 instead of 3550. If your compose file maps `3550:3550`, change
  it to `4850:4850`, or set `PORT=3550` to keep the old port. If you changed only the host side, for example
  `8080:3550`, change the container side to `8080:4850`. Anything else that connects to port 3550, such as a
  reverse proxy upstream, needs the same change.
- **Running from source:** run `npm run db:migrate`. Docker applies migrations on start.
- **Existing accounts:** migration `0004` refuses to run if more than one account exists. Back up your database
  and uploaded files before updating. Upgrading currently requires reducing the instance to the single account
  that should become admin; preserve other users' trips and files before deleting any accounts. The remaining
  account becomes admin automatically. There is no automatic upgrade path that preserves multiple accounts.
- **Usernames replace email addresses:** tell users to sign in with their migrated username. It comes from the
  part of their email before `@`, lowercased and sanitized, with a numeric suffix for collisions. List usernames
  with `docker exec arrivo-db psql -U arrivo -d arrivo -c "select name, username from users"`. Invitations with
  no matching account are removed during migration.
- **Registration:** remove `ALLOW_SIGNUP` from your configuration. Registration closes after the first account;
  admins add further users through Admin → Users and share setup links manually.
- **Account recovery:** replace scripts calling `mfa-reset.mjs` with
  `docker exec arrivo node /app/admin-recovery.mjs <username> <public-url>` for admin accounts. It prints a
  one-hour recovery link; completion requires a new password and authenticator setup. Regular users' password
  resets keep two-factor enabled, and users who lose both their authenticator and recovery codes currently
  have no recovery path.
- **Development:** replace `E2E_EMAIL` with `E2E_USERNAME=e2e` in `.env`.

### Added

- First-run setup creates and signs in the instance's first admin.
- Admin → Users lets admins add users, share or regenerate setup links, change admin roles, reset passwords,
  and delete accounts while handing owned trips to successors without exposing private trip contents.
  The last admin cannot be removed or demoted.
- Admin → Activity records authentication, account, trip, itinerary and invitation events, with filters and
  configurable retention of 30, 90, 180 or 365 days (90 by default).
- Admin → Overview shows user, trip and document counts, storage health and upload usage, plus recent admin
  actions and failed sign-ins. Metrics can be refreshed individually.
- AGPL-3.0 license and a security policy directing vulnerability reports to GitHub's private reporting channel.

### Changed

- Sign-in and trip sharing use usernames instead of email addresses. Users can change their username under
  Profile → Identity.

### Fixed

- Deleting an account deleted every trip the account owned, including shared trips, so collaborators lost them
  without warning. The delete dialog under Profile → Account now lists each shared trip you own and lets you hand
  it to a collaborator or delete it. It preselects the collaborator with the highest role, then whoever joined
  first, who becomes a manager. Pending invitations you sent are cancelled, and the people you invited are
  notified.
- Files belonging to trips deleted with an account are now removed from storage.
- Newly created checklists and checklists inserted from packing lists stay expanded when a refresh is slow.

## [0.5.1] - 2026-10-22

### Changed

- Arrivo has a logo. It appears with the app name in the sidebar and on the sign-in and sign-up pages, and
  replaces the default browser tab icon.

## [0.5.0] - 2026-10-22

### Upgrading

- **Docker:** nothing to do. Migrations run on start, and the first start generates a data encryption key in
  `storage/.arrivo/data-key`. Back that file up with your database: without it, encrypted passport numbers and
  two-factor secrets can't be read. Never replace it with a different key.
- **Running from source:** set `DATA_ENCRYPTION_KEY` (32 random bytes, base64; see [SETUP.md](SETUP.md)) before
  starting. A production server refuses to start without it. Run `npm run db:migrate`. Existing passport and Known
  Traveler Numbers stay readable and are encrypted the next time they're saved.
- **Development:** delete `.next` and `.next-e2e` once after pulling. The dev cache still points at the old
  `instrumentation.ts` location and fails to start with a `SyntaxError`.
- Existing sessions stay signed in.

### Added

- Two-factor authentication with an authenticator app, set up under Profile → Security. It comes with 10
  single-use recovery codes. Regenerating them or turning two-factor off needs your password and a code.
- "Don't ask for a code on this browser for 30 days" on the two-factor step.
- "Keep me signed in" on the sign-in form. Without it, you're signed out 12 hours after signing in.
- "Your browsers" under Profile → Security lists the browsers you've signed in from. Failed sign-ins elsewhere
  never lock you out of these. Removing one signs it out.
- "Sign out all devices" under Profile → Security.
- `docker exec arrivo node /app/mfa-reset.mjs <email>` turns off two-factor for an account that lost its
  authenticator and recovery codes.

### Changed

- Changing your password, or turning two-factor on or off, signs out every session.

### Security

- Repeated failed sign-ins are throttled:
  - An account locks after 5 failures in 15 minutes, on browsers it hasn't signed in from before. The lock lasts
    15 minutes and doubles on each repeat, up to 1 hour.
  - A client IP is blocked after 30 failures in 15 minutes.
  - Set `AUTH_MAX_FAILURES` and `AUTH_IP_MAX_FAILURES` to change the limits.
- Passport and Known Traveler Numbers are encrypted at rest (AES-256-GCM). Docker installs encrypt existing values
  during the upgrade.

[Unreleased]: https://github.com/sdesmond/arrivo/compare/v0.12.0...HEAD
[0.12.0]: https://github.com/sdesmond/arrivo/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/sdesmond/arrivo/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/sdesmond/arrivo/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/sdesmond/arrivo/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/sdesmond/arrivo/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/sdesmond/arrivo/compare/v0.6.2...v0.7.0
[0.6.2]: https://github.com/sdesmond/arrivo/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/sdesmond/arrivo/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/sdesmond/arrivo/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/sdesmond/arrivo/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/sdesmond/arrivo/compare/v0.4.1...v0.5.0
