import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  date,
  doublePrecision,
  numeric,
  timestamp,
  jsonb,
  index,
  unique,
  uniqueIndex,
  primaryKey,
  check,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ── Accounts and credential authorizations ───────────────────────────────────

export const users = pgTable(
  "users",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    name: text("name"),
    image: text("image"),
    passwordHash: text("password_hash"),
    dateFormat: text("date_format"),
    currency: text("currency"),
    distanceUnit: text("distance_unit"),
    transitMode: text("transit_mode"),
    walkThresholdMeters: integer("walk_threshold_meters"),
    passportNumber: text("passport_number"),
    passportExpiry: date("passport_expiry"),
    passportNationality: text("passport_nationality"),
    knownTravelerNumber: text("known_traveler_number"),
    defaultCoverType: text("default_cover_type"),
    warningThreshold: integer("warning_threshold").default(80).notNull(),
    dangerThreshold: integer("danger_threshold").default(90).notNull(),
    // Baked into every sign-in token; bumping it signs the user out on every device.
    sessionVersion: integer("session_version").default(0).notNull(),
    // TOTP secrets are stored encrypted (src/lib/field-encryption.ts). Two-factor is on iff mfaEnabledAt is set.
    totpSecret: text("totp_secret"),
    totpPendingSecret: text("totp_pending_secret"),
    totpLastStep: integer("totp_last_step"),
    mfaEnabledAt: timestamp("mfa_enabled_at", { withTimezone: true }),
    // Sign-in identifier; stored lowercased (src/lib/username.ts).
    username: text("username").notNull(),
    // App authority: "admin" | "member" (UserRole in src/data/types.ts).
    role: text("role").default("member").notNull(),
    mfaRequired: boolean("mfa_required").default(false).notNull(),
  },
  (table) => [uniqueIndex("users_username_lower_unique").on(sql`lower(${table.username})`)]
);

// Singleton row (id is always true). initializedAt is set once, when the first account is created or the sole
// legacy account is promoted; after that public sign-up stays closed.
export const appState = pgTable(
  "app_state",
  {
    id: boolean("id").primaryKey().default(true),
    initializedAt: timestamp("initialized_at", { withTimezone: true }),
    activityRetentionDays: integer("activity_retention_days").notNull().default(90),
    // New-password policy (GH-363). The defaults keep upgraded installs at the former minimum of 8 with nothing else
    // required; a class minimum of 0 means that class is not required. The checks mirror validatePasswordPolicy so no
    // write path can store an impossible policy.
    passwordMinLength: integer("password_min_length").notNull().default(8),
    passwordMaxLength: integer("password_max_length").notNull().default(20),
    passwordMinUppercase: integer("password_min_uppercase").notNull().default(0),
    passwordMinNumbers: integer("password_min_numbers").notNull().default(0),
    passwordMinSpecial: integer("password_min_special").notNull().default(0),
    mfaRequired: boolean("mfa_required").default(false).notNull(),
  },
  (table) => [
    check("app_state_singleton", sql`${table.id}`),
    check("app_state_activity_retention_days", sql`${table.activityRetentionDays} in (30, 90, 180, 365)`),
    check("app_state_password_min_length", sql`${table.passwordMinLength} between 8 and 16`),
    check("app_state_password_max_length", sql`${table.passwordMaxLength} between 15 and 30`),
    check("app_state_password_length_order", sql`${table.passwordMinLength} <= ${table.passwordMaxLength}`),
    check(
      "app_state_password_class_minimums",
      sql`${table.passwordMinUppercase} between 0 and 20 and ${table.passwordMinNumbers} between 0 and 20 and ${table.passwordMinSpecial} between 0 and 20`
    ),
    check(
      "app_state_password_feasible",
      sql`${table.passwordMinUppercase} + ${table.passwordMinNumbers} + ${table.passwordMinSpecial} <= ${table.passwordMaxLength}`
    ),
  ]
);

export const credentialAuthorizations = pgTable(
  "credential_authorizations",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: text("purpose").notNull(),
    digest: text("digest").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    invalidatedAt: timestamp("invalidated_at", { withTimezone: true }),
    /** Encrypted replacement TOTP secret of a recovery attempt; never `users.totp_pending_secret`. */
    pendingTotpSecret: text("pending_totp_secret"),
  },
  (table) => [
    check("credential_authorizations_purpose", sql`${table.purpose} in ('setup', 'reset', 'recovery')`),
    index("credential_authorizations_user_purpose_idx").on(table.userId, table.purpose),
  ]
);

// ── App tables ───────────────────────────────────────────────────────────────

export const trips = pgTable("trips", {
  id: uuid("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  startDate: date("start_date"),
  endDate: date("end_date"),
  coverImageUrl: text("cover_image_url"),
  coverPhotographer: text("cover_photographer"),
  coverPhotographerUrl: text("cover_photographer_url"),
  destinationName: text("destination_name"),
  destinationCountry: text("destination_country"),
  destinationCountryCode: text("destination_country_code"),
  notes: text("notes"),
  budgetCurrency: text("budget_currency"),
  budgetTotal: numeric("budget_total", { precision: 12, scale: 2 }),
  budgetPerPerson: numeric("budget_per_person", { precision: 12, scale: 2 }),
  tags: text("tags")
    .array()
    .default(sql`'{}'`),
  transitMode: text("transit_mode"),
  createdAt: timestamp("created_at", { withTimezone: true }).default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`now()`),
  version: integer("version").notNull().default(1),
});

export const routeCache = pgTable(
  "route_cache",
  {
    originLat: doublePrecision("origin_lat").notNull(),
    originLng: doublePrecision("origin_lng").notNull(),
    destLat: doublePrecision("destination_lat").notNull(),
    destLng: doublePrecision("destination_lng").notNull(),
    transitMode: text("transit_mode").notNull(),
    distanceMeters: integer("distance_meters").notNull(),
    durationSeconds: integer("duration_seconds").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true })
      .default(sql`now()`)
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.originLat, table.originLng, table.destLat, table.destLng, table.transitMode] }),
    index("route_cache_fetched_at_idx").on(table.fetchedAt),
  ]
);

export const days = pgTable(
  "days",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    dayNumber: integer("day_number").notNull(),
    date: date("date"),
    label: text("label").notNull(),
    subtitle: text("subtitle"),
    weather: text("weather"),
    travelSummary: text("travel_summary"),
    version: integer("version").notNull().default(1),
  },
  (table) => [unique().on(table.tripId, table.dayNumber)]
);

export const events = pgTable(
  "events",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    dayId: uuid("day_id").references(() => days.id, { onDelete: "cascade" }),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    note: text("note"),
    startAt: timestamp("start_at", { withTimezone: true }),
    endAt: timestamp("end_at", { withTimezone: true }),
    displacedDate: date("displaced_date"),
    locationName: text("location_name"),
    locationAddress: text("location_address"),
    locationLat: doublePrecision("location_lat"),
    locationLng: doublePrecision("location_lng"),
    confirmationNumber: text("confirmation_number"),
    position: integer("position").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`now()`),
    version: integer("version").notNull().default(1),
  },
  (table) => [index().on(table.dayId, table.position)]
);

export const reservations = pgTable("reservations", {
  id: uuid("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  tripId: uuid("trip_id")
    .notNull()
    .references(() => trips.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  provider: text("provider").notNull(),
  startAt: timestamp("start_at", { withTimezone: true }),
  endAt: timestamp("end_at", { withTimezone: true }),
  startAddress: text("start_address"),
  startLocationName: text("start_location_name"),
  startLocationLat: doublePrecision("start_location_lat"),
  startLocationLng: doublePrecision("start_location_lng"),
  endAddress: text("end_address"),
  endLocationName: text("end_location_name"),
  endLocationLat: doublePrecision("end_location_lat"),
  endLocationLng: doublePrecision("end_location_lng"),
  confirmationCode: text("confirmation_code"),
  serviceNumber: text("service_number"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`now()`),
  version: integer("version").notNull().default(1),
});

export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
    reservationId: uuid("reservation_id").references(() => reservations.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    currency: text("currency").notNull(),
    convertedAmountTrip: numeric("converted_amount_trip", { precision: 12, scale: 2 }),
    conversionRateTrip: numeric("conversion_rate_trip", { precision: 18, scale: 8 }),
    convertedCurrencyTrip: text("converted_currency_trip"),
    convertedAmountProfile: numeric("converted_amount_profile", { precision: 12, scale: 2 }),
    conversionRateProfile: numeric("conversion_rate_profile", { precision: 18, scale: 8 }),
    convertedCurrencyProfile: text("converted_currency_profile"),
    date: date("date").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`now()`),
    version: integer("version").notNull().default(1),
  },
  (table) => [index().on(table.tripId), index().on(table.eventId), index().on(table.reservationId)]
);

export const documents = pgTable(
  "documents",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tripId: uuid("trip_id").references(() => trips.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
    reservationId: uuid("reservation_id").references(() => reservations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").notNull(),
    size: text("size"),
    url: text("url"),
    previewLines: jsonb("preview_lines"),
    addedAt: timestamp("added_at", { withTimezone: true }).default(sql`now()`),
    version: integer("version").notNull().default(1),
  },
  // The storage route finds a kept document's trip by file URL once its event is gone.
  (table) => [index().on(table.url)]
);

export const collaborators = pgTable(
  "collaborators",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    initials: text("initials").notNull(),
    role: text("role").notNull(),
    isCreator: boolean("is_creator").notNull().default(false),
    tintBg: text("tint_bg"),
    tintFg: text("tint_fg"),
    // Orders the successor when an owner deletes their account (role first, then earliest added).
    addedAt: timestamp("added_at", { withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (table) => [unique().on(table.tripId, table.userId)]
);

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    invitedBy: uuid("invited_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`now()`),
    inviteeId: uuid("invitee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("invitations_pending_trip_invitee_unique")
      .on(table.tripId, table.inviteeId)
      .where(sql`${table.status} = 'pending'`),
    index("invitations_invitee_id_idx").on(table.inviteeId),
  ]
);

export const userLoyaltyNumbers = pgTable(
  "user_loyalty_numbers",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    programName: text("program_name").notNull(),
    memberNumber: text("member_number").notNull(),
    position: integer("position").notNull(),
  },
  (table) => [index().on(table.userId, table.position)]
);

export const userWishlistDestinations = pgTable(
  "user_wishlist_destinations",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull(),
  },
  (table) => [index().on(table.userId, table.position)]
);

export const tripPackingLists = pgTable(
  "trip_packing_lists",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`now()`),
    version: integer("version").notNull().default(1),
  },
  (table) => [index().on(table.tripId, table.position)]
);

export const packingItems = pgTable("packing_items", {
  id: uuid("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  tripId: uuid("trip_id")
    .notNull()
    .references(() => trips.id, { onDelete: "cascade" }),
  listId: uuid("list_id").references(() => tripPackingLists.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  done: boolean("done").default(false),
  isLabel: boolean("is_label").default(false).notNull(),
  position: integer("position").notNull(),
  labelId: uuid("label_id").references((): AnyPgColumn => packingItems.id, { onDelete: "set null" }),
  version: integer("version").notNull().default(1),
});

export const itineraryChecklists = pgTable(
  "itinerary_checklists",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    dayId: uuid("day_id")
      .notNull()
      .references(() => days.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    title: text("title"),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`now()`),
    version: integer("version").notNull().default(1),
  },
  (table) => [index().on(table.dayId, table.position)]
);

export const checklistItems = pgTable(
  "checklist_items",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    checklistId: uuid("checklist_id")
      .notNull()
      .references(() => itineraryChecklists.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    isChecked: boolean("is_checked").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`now()`),
    version: integer("version").notNull().default(1),
  },
  (table) => [index().on(table.checklistId, table.createdAt)]
);

export const itineraryNotes = pgTable(
  "itinerary_notes",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    dayId: uuid("day_id")
      .notNull()
      .references(() => days.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`now()`),
    version: integer("version").notNull().default(1),
  },
  (table) => [index().on(table.dayId, table.position)]
);

export const notes = pgTable(
  "notes",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    title: text("title"),
    body: text("body"),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`now()`),
    version: integer("version").notNull().default(1),
  },
  (table) => [index().on(table.tripId, table.position)]
);

export const userCompanions = pgTable(
  "user_companions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    age: integer("age"),
    passportNumber: text("passport_number"),
    passportExpiry: date("passport_expiry"),
    passportNationality: text("passport_nationality"),
    knownTravelerNumber: text("known_traveler_number"),
    username: text("username"),
    position: integer("position").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`now()`),
  },
  (table) => [index().on(table.userId, table.position)]
);

export const packingTemplates = pgTable(
  "packing_templates",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (table) => [index("packing_templates_user_id_idx").on(table.userId)]
);

export const packingTemplateItems = pgTable(
  "packing_template_items",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    templateId: uuid("template_id")
      .notNull()
      .references(() => packingTemplates.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    isLabel: boolean("is_label").default(false).notNull(),
    position: integer("position").notNull(),
    labelId: uuid("label_id").references((): AnyPgColumn => packingTemplateItems.id, { onDelete: "set null" }),
  },
  (table) => [
    index().on(table.templateId, table.position),
    index("packing_template_items_label_id_idx").on(table.labelId),
  ]
);

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    key: text("key").notNull(),
    userId: text("user_id").notNull(),
    result: jsonb("result").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`now()`)
      .notNull(),
  },
  // The retention sweep selects rows by age; without this index each batch scans the whole table.
  (table) => [
    primaryKey({ columns: [table.key, table.userId] }),
    index("idempotency_keys_created_at_idx").on(table.createdAt),
  ]
);

// Sign-in second-factor challenges that already issued a session. Only the signed ticket's random challenge id is kept
// (never a token or factor), so a ticket replayed within its TTL finds its id here and is refused. A row outlives its
// ticket by nothing: the maintenance pass deletes rows past `expires_at`.
export const consumedMfaChallenges = pgTable(
  "consumed_mfa_challenges",
  {
    challengeId: text("challenge_id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  // The cleanup selects rows by expiry; without this index each pass scans the whole table.
  (table) => [index("consumed_mfa_challenges_expires_at_idx").on(table.expiresAt)]
);

// Stored files whose rows were deleted. Queued in the deleting transaction so a crash after the commit cannot lose the
// file's name, then removed and cleared; a maintenance pass retries whatever is left.
export const pendingFileDeletions = pgTable("pending_file_deletions", {
  id: uuid("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  url: text("url").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .default(sql`now()`)
    .notNull(),
});

// Failed-attempt counters for sign-in, password change and two-factor codes, keyed by e.g. "username:<name>".
export const authThrottle = pgTable("auth_throttle", {
  key: text("key").primaryKey(),
  failures: integer("failures").default(0).notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lockCount: integer("lock_count").default(0).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

export const mfaRecoveryCodes = pgTable(
  "mfa_recovery_codes",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (table) => [index("mfa_recovery_codes_user_id_idx").on(table.userId)]
);

// Browsers a user has signed in from (OWASP "device cookies"). Failed sign-ins elsewhere can't lock the user out
// on these, and they can skip the two-factor code while mfaRememberedUntil is in the future. Only valid while
// sessionVersion matches the user's, so password/two-factor changes and "sign out all devices" forget them all.
export const trustedDevices = pgTable(
  "trusted_devices",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    label: text("label").notNull(),
    sessionVersion: integer("session_version").notNull(),
    mfaRememberedUntil: timestamp("mfa_remembered_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`now()`)
      .notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true })
      .default(sql`now()`)
      .notNull(),
  },
  (table) => [index("trusted_devices_user_id_idx").on(table.userId)]
);

// Database sign-in sessions (src/lib/db-session.ts). Only the SHA-256
// of the cookie's token is stored. Valid while unexpired and sessionVersion matches the user's; signing the session out
// or removing the account removes the row.
export const userSessions = pgTable(
  "user_sessions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => trustedDevices.id, { onDelete: "cascade" }),
    // SessionClient in src/data/types.ts.
    client: text("client").notNull(),
    label: text("label").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    sessionVersion: integer("session_version").notNull(),
    keepSignedIn: boolean("keep_signed_in").notNull(),
    // Fixed at sign-in: turning the MFA requirement on later leaves existing sessions alone.
    mfaEnrollmentRequired: boolean("mfa_enrollment_required").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`now()`)
      .notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true })
      .default(sql`now()`)
      .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("user_sessions_user_id_idx").on(table.userId),
    index("user_sessions_device_id_idx").on(table.deviceId),
  ]
);

// Best-effort audit trail (src/lib/activity.ts). Deliberately no foreign keys or cascades: history must survive
// account and trip deletion, so actors are a stable ID plus the username as it was at event time.
export const activityEvents = pgTable(
  "activity_events",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }).notNull(),
    type: text("type").notNull(),
    actorId: uuid("actor_id"),
    actorUsername: text("actor_username"),
    targetId: uuid("target_id"),
    targetUsername: text("target_username"),
    tripId: uuid("trip_id"),
  },
  (table) => [
    index("activity_events_ended_at_id_idx").on(table.endedAt.desc(), table.id.desc()),
    index("activity_events_actor_id_idx").on(table.actorId),
    index("activity_events_type_idx").on(table.type),
  ]
);
