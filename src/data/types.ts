// =============================================================================
// Canonical data model for Arrivo.
//
// All domain types live here. Data files import from this module;
// components import types from here or re-exported from their data file.
//
// Naming conventions:
//   - Enums: PascalCase const object + union type (e.g., TripStatus)
//   - ISO 8601 date strings: "YYYY-MM-DD"
//   - ISO 8601 datetime strings: "YYYY-MM-DDTHH:mm:ssZ"
//   - HH:mm time strings: "09:30"
//   - Duration: always in minutes (number)
// =============================================================================

// ─────────────────────────────────────────────────────────────────────────────
// ENUMS
// ─────────────────────────────────────────────────────────────────────────────

export const TripStatus = {
  Draft: "draft",
  Upcoming: "upcoming",
  Active: "active",
  Past: "past",
} as const;
export type TripStatus = (typeof TripStatus)[keyof typeof TripStatus];

export const ItineraryItemType = {
  Event: "event",
  Checklist: "checklist",
  Note: "note",
} as const;
export type ItineraryItemType = (typeof ItineraryItemType)[keyof typeof ItineraryItemType];

export const CollaboratorRole = {
  Manager: "manager",
  Editor: "editor",
  Viewer: "viewer",
} as const;
export type CollaboratorRole = (typeof CollaboratorRole)[keyof typeof CollaboratorRole];

export const UserRole = {
  Admin: "admin",
  Member: "member",
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const CredentialAuthorizationPurpose = {
  Setup: "setup",
  Reset: "reset",
  Recovery: "recovery",
} as const;
export type CredentialAuthorizationPurpose =
  (typeof CredentialAuthorizationPurpose)[keyof typeof CredentialAuthorizationPurpose];

/** Adapters authenticate admins; trusted operator context belongs exclusively to local operator tooling. */
export type CredentialIssuanceAuthority = { kind: "admin"; actorUserId: string } | { kind: "trusted-operator" };
export interface IssueCredentialAuthorizationInput {
  userId: string;
  purpose: CredentialAuthorizationPurpose;
}
export interface CredentialAuthorizationInput {
  token: string;
  purpose: CredentialAuthorizationPurpose;
}
export interface CredentialAuthorizationAccount {
  userId: string;
  username: string;
  purpose: CredentialAuthorizationPurpose;
  expiresAt: string;
}
export type CredentialAuthorizationFailure = {
  ok: false;
  reason: "invalid" | "forbidden" | "app-unavailable" | "retry";
};
export type IssueCredentialAuthorizationResult =
  { ok: true; token: string; expiresAt: string } | CredentialAuthorizationFailure;
export type ValidateCredentialAuthorizationResult =
  { ok: true; account: CredentialAuthorizationAccount } | CredentialAuthorizationFailure;
export type ConsumeCredentialAuthorizationResult = { ok: true } | CredentialAuthorizationFailure;
export type CredentialSecurityClock = () => Date;
export interface AdminRecoveryIssuanceInput {
  username: string;
  origin: string;
}
export type AdminRecoveryIssuanceOutcome =
  | { ok: true; userId: string; username: string; url: string; expiresAt: string }
  | {
      ok: false;
      reason: "invalid-username" | "invalid-origin" | "forbidden" | "changed-state" | "app-unavailable" | "retry";
    };

/** Browser-side replacement-MFA enrollment of a recovery authorization; the secret is shown for QR/key entry only. */
export type AdminRecoveryEnrollmentResult =
  { ok: true; secret: string; username: string } | { ok: false; reason: "unavailable" | "retry" | "needs-key" };
export interface AdminRecoveryCompletionInput {
  token: string;
  passwordHash: string;
  code: string;
}
export type AdminRecoveryCompletionResult =
  | { ok: true; userId: string; username: string; recoveryCodes: string[] }
  | { ok: false; reason: "unavailable" | "retry" | "invalid-code" };
export type AdminRecoveryStatus =
  { state: "ready"; policy: PasswordPolicy; secret: string; qrDataUrl: string } | { state: "unavailable" };
export interface AdminRecoveryCompletion {
  recoveryCodes: string[];
}

export interface BootstrapAccountValues {
  username: string;
  name: string;
  passwordHash: string;
  currency?: string | null;
}

/** What the setup page learns from its link: the form to show, the sign-out prompt, or the generic dead end. */
export type AccountSetupStatus =
  | { state: "ready"; username: string; policy: PasswordPolicy }
  | { state: "sign_out_required" }
  | { state: "unavailable" };

/** What finishing setup answers. `signedIn` is false when only the sign-in after the commit was refused. */
export interface AccountSetupResult {
  signedIn: boolean;
}

export type BootstrapResult = { ok: true; userId: string; username: string } | { ok: false; reason: "closed" };

export const ActivityEventType = {
  RetentionChanged: "retention_changed",
  SignIn: "sign_in",
  /** The target is the attempted account, never an authenticated actor. */
  SignInFailed: "sign_in_failed",
  SignOut: "sign_out",
  AccountCreated: "account_created",
  SetupLinkGenerated: "setup_link_generated",
  SetupLinkRegenerated: "setup_link_regenerated",
  /** The target is the deleted unfinished account; identities only. */
  PendingAccountDeleted: "pending_account_deleted",
  /** The actor is the account that finished setup. */
  SetupCompleted: "setup_completed",
  RoleChanged: "role_changed",
  UsernameChanged: "username_changed",
  PasswordChanged: "password_changed",
  PasswordResetLinkGenerated: "password_reset_link_generated",
  PasswordResetCompleted: "password_reset_completed",
  AdminRecoveryLinkGenerated: "admin_recovery_link_generated",
  /** The actor is the recovered admin; credentials, codes and tokens are never recorded. */
  AdminRecoveryCompleted: "admin_recovery_completed",
  AccountDeleted: "account_deleted",
  /** The actor is the admin; the target is the deleted completed account. Identities only, no trip detail. */
  AccountDeletedByAdmin: "account_deleted_by_admin",
  /** The actor is the account that turned MFA on; secrets and recovery codes are never recorded. */
  MfaEnrollmentConfirmed: "mfa_enrollment_confirmed",
  RecoveryCodesRegenerated: "recovery_codes_regenerated",
  MfaTurnedOff: "mfa_turned_off",
  TripCreated: "trip_created",
  /** Summary only: one row per burst of trip edits, merged by `src/lib/activity-batches.ts`. */
  TripUpdated: "trip_updated",
  InvitationCreated: "invitation_created",
  InvitationAccepted: "invitation_accepted",
  InvitationRescinded: "invitation_rescinded",
} as const;
export type ActivityEventType = (typeof ActivityEventType)[keyof typeof ActivityEventType];
export type InvitationActivityEventType =
  | typeof ActivityEventType.InvitationCreated
  | typeof ActivityEventType.InvitationAccepted
  | typeof ActivityEventType.InvitationRescinded;

/** Stable account ID plus the username at the time of the event; Activity has no foreign keys. */
export interface ActivityIdentity {
  id: string;
  username: string;
}

/**
 * The account an event is about. `id` set = a known account; `id` null with a username = a supplied name that matched
 * no account; omit the target entirely when no safe identity is available.
 */
export interface ActivityTarget {
  id: string | null;
  username: string;
}

export interface ActivityEventInput {
  type: ActivityEventType;
  /** Null only where nobody is authenticated: failed sign-ins, and a sign-out whose identity could not be read. */
  actor: ActivityIdentity | null;
  /** The account acted upon, when different from the actor. */
  target?: ActivityTarget;
  tripId?: string;
}

/** Trip summaries are partitioned by actor, so they always have one. */
export type ActivityBatchInput = ActivityEventInput & { actor: ActivityIdentity };

/** Safe read shape: no IPs, tokens, URLs or credentials. */
export interface ActivityEventSummary {
  id: string;
  type: ActivityEventType;
  actorUsername: string | null;
  /** The affected account's username when one was recorded; `targetKnown` is false for a name that matched no account. */
  targetUsername?: string;
  targetKnown?: boolean;
  /** ISO 8601 UTC. For a batched summary this is the latest edit (the end of the range). */
  occurredAt: string;
  /** Batched summaries only: ISO 8601 UTC start of the range that `occurredAt` ends. */
  startedAt?: string;
  /** Batched summaries only: the burst is recent enough that more edits may still join it. */
  ongoing?: boolean;
  tripId?: string;
}

/** Filters and cursor for the Activity read. Every field is untrusted input and validated server-side. */
export interface ActivityQuery {
  /** Stable account ID of the actor. */
  actorId?: string;
  type?: ActivityEventType;
  /** ISO 8601 UTC instant; rows whose interval overlaps [from, to] match. */
  from?: string;
  to?: string;
  /** Opaque cursor from a previous page's `nextCursor`. */
  cursor?: string;
}

/** An actor filter choice: the stable ID labelled by the account's latest recorded username. */
export interface ActivityActorOption {
  id: string;
  username: string;
}

export interface ActivityPage {
  events: ActivityEventSummary[];
  /** Present only when older rows exist. */
  nextCursor?: string;
  actors: ActivityActorOption[];
  /** ISO 8601 UTC time of the read. */
  loadedAt: string;
  /** The requested date range was unreadable or inverted; no rows are returned. */
  invalidRange?: boolean;
}

export type ActivityPageResult = ({ status: "ok" } & ActivityPage) | { status: "forbidden" };

export const ACTIVITY_RETENTION_DAYS = [30, 90, 180, 365] as const;
export type ActivityRetentionDays = (typeof ACTIVITY_RETENTION_DAYS)[number];
export interface ActivityRetentionInspection {
  days: ActivityRetentionDays;
  expired: boolean;
  checkedAt: string;
}
export type ActivityRetentionReadResult =
  ({ status: "ok" } & ActivityRetentionInspection) | { status: "forbidden" | "unavailable" };
export type ActivityRetentionCommitResult =
  | { status: "ok"; days: ActivityRetentionDays; changed: boolean; actor: ActivityIdentity }
  | { status: "invalid" | "stale" | "forbidden" | "app-unavailable" };

/**
 * Instance-wide new-password policy. Applies only where a password is chosen, never at sign-in. A class minimum of 0
 * means that class is not required (those characters are still allowed). Lowercase letters are always allowed and
 * never required.
 */
export interface PasswordPolicy {
  /** Code points, 8-16. */
  minLength: number;
  /** Code points, 15-30, at least `minLength`. */
  maxLength: number;
  /** Required ASCII uppercase letters, 0-20. */
  minUppercase: number;
  /** Required ASCII digits, 0-20. */
  minNumbers: number;
  /** Required Unicode punctuation and symbols, 0-20. */
  minSpecial: number;
}

export const PASSWORD_POLICY_BOUNDS = {
  minLength: { min: 8, max: 16 },
  maxLength: { min: 15, max: 30 },
  classMinimum: { min: 0, max: 20 },
} as const;

/** What fresh installs and upgraded installs start with: the former minimum of 8, nothing else required. */
export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = {
  minLength: 8,
  maxLength: 20,
  minUppercase: 0,
  minNumbers: 0,
  minSpecial: 0,
};

export type PasswordPolicyField = keyof PasswordPolicy;

export type PasswordPolicyReadResult =
  { status: "ok"; policy: PasswordPolicy } | { status: "forbidden" | "unavailable" };
export type PasswordPolicySaveResult =
  | { status: "ok"; policy: PasswordPolicy }
  | { status: "invalid"; error: string; field?: PasswordPolicyField }
  | { status: "stale" | "forbidden" | "unavailable" };
export type PasswordPolicyCommitResult =
  | { status: "ok"; policy: PasswordPolicy; changed: boolean }
  | { status: "invalid"; error: string; field?: PasswordPolicyField }
  | { status: "stale" | "forbidden" | "app-unavailable" };

export interface AppUserSummary {
  mfaRequired?: boolean;
  instanceMfaRequired?: boolean;
  id: string;
  username: string;
  /** Display name; omitted when the user has none. */
  name?: string;
  role: UserRole;
  setupComplete: boolean;
  /** ISO 8601 UTC expiry of the open setup link; present only for an unfinished account that has one. */
  setupExpiresAt?: string;
  isLastCompletedAdmin: boolean;
}

export const AddUserFailure = {
  InvalidUsername: "invalid-username",
  UsernameTaken: "username-taken",
  OriginUnavailable: "origin-unavailable",
  Forbidden: "forbidden",
  AppUnavailable: "app-unavailable",
  Retry: "retry",
} as const;
export type AddUserFailure = (typeof AddUserFailure)[keyof typeof AddUserFailure];

export interface AddUserInput {
  username: string;
}

export const RegenerateSetupLinkFailure = {
  OriginUnavailable: "origin-unavailable",
  Forbidden: "forbidden",
  ChangedState: "changed-state",
  AppUnavailable: "app-unavailable",
  Retry: "retry",
} as const;
export type RegenerateSetupLinkFailure = (typeof RegenerateSetupLinkFailure)[keyof typeof RegenerateSetupLinkFailure];
export type RegenerateSetupLinkOutcome =
  | { ok: true; userId: string; username: string; token: string; expiresAt: string; actor: ActivityIdentity }
  | { ok: false; reason: Exclude<RegenerateSetupLinkFailure, "origin-unavailable"> };
export type PasswordResetIssuanceOutcome = RegenerateSetupLinkOutcome;
export type PasswordResetStatus = { state: "ready"; policy: PasswordPolicy } | { state: "unavailable" };
export interface PasswordResetCompletion {
  reset: true;
}
export interface SetupLinkTargetState {
  userId: string;
  state: "unfinished" | "completed" | "missing";
  setupExpiresAt?: string;
}

/** Service result: the setup token (no origin) plus identities read under the lock, for the post-commit events. */
export type AddUserOutcome =
  | { ok: true; userId: string; username: string; token: string; expiresAt: string; actor: ActivityIdentity }
  | { ok: false; reason: Exclude<AddUserFailure, "origin-unavailable">; message?: string };

export const RoleChangeFailure = {
  Forbidden: "forbidden",
  NotFound: "not-found",
  AppUnavailable: "app-unavailable",
  LastAdmin: "last-admin",
  UnfinishedAccount: "unfinished-account",
  InvalidRole: "invalid-role",
  Retry: "retry",
} as const;
export type RoleChangeFailure = (typeof RoleChangeFailure)[keyof typeof RoleChangeFailure];

export interface ChangeUserRoleInput {
  targetUserId: string;
  role: UserRole;
}

// `changed` is false when the target already held the requested role.
export type ChangeUserRoleResult =
  { ok: true; userId: string; role: UserRole; changed: boolean } | { ok: false; reason: RoleChangeFailure };

/** What the service returns: the client-facing result plus usernames read under the lock, for the post-commit event. */
export type ChangeUserRoleOutcome =
  | (Extract<ChangeUserRoleResult, { ok: true }> & { actor: ActivityIdentity; target: ActivityIdentity })
  | Extract<ChangeUserRoleResult, { ok: false }>;

export const InvitationStatus = {
  Pending: "pending",
  Accepted: "accepted",
  Declined: "declined",
  Expired: "expired",
  Rescinded: "rescinded",
} as const;
export type InvitationStatus = (typeof InvitationStatus)[keyof typeof InvitationStatus];

// kind = the file format
export const DocKind = {
  PDF: "pdf",
  Image: "image",
  Doc: "doc",
} as const;
export type DocKind = (typeof DocKind)[keyof typeof DocKind];

export const CoverType = {
  Photo: "photo",
  Map: "map",
  Graphic: "graphic",
} as const;
export type CoverType = (typeof CoverType)[keyof typeof CoverType];

export const TransitMode = {
  Walk: "walk",
  Drive: "drive",
  Transit: "transit",
} as const;
export type TransitMode = (typeof TransitMode)[keyof typeof TransitMode];

export type DayRouteSummary =
  | { status: "loading" }
  | { status: "ready"; totalDistanceMeters: number; totalDurationSeconds: number; hopCount: number }
  | { status: "unavailable" };

export interface ScheduleConflict {
  eventIndex: number;
  previousEventId: string;
  currentEventId: string;
  travelTimeSeconds: number;
  scheduledGapSeconds: number;
}

export interface LocatedItemPin {
  id: string;
  name: string;
  address?: string;
  lat: number;
  lng: number;
  reservationType?: ReservationType;
}

export const ExpenseCategory = {
  Food: "food",
  Lodging: "lodging",
  Transport: "transport",
  Activity: "activity",
  Sightseeing: "sightseeing",
  Gas: "gas",
  Groceries: "groceries",
  Flights: "flights",
  CarRental: "car-rental",
  Shopping: "shopping",
  Misc: "misc",
} as const;
export type ExpenseCategory = (typeof ExpenseCategory)[keyof typeof ExpenseCategory];

export const BudgetStatus = {
  Neutral: "neutral",
  Warning: "warning",
  Danger: "danger",
} as const;
export type BudgetStatus = (typeof BudgetStatus)[keyof typeof BudgetStatus];

export const TripDetailTab = {
  Itinerary: "itin",
  Budget: "budget",
  Map: "map",
  Documents: "docs",
  Packing: "pack",
  Notes: "notes",
  Reservations: "res",
} as const;
export type TripDetailTab = (typeof TripDetailTab)[keyof typeof TripDetailTab];

export const SpendingDateRange = {
  ThisYear: "this-year",
  LastYear: "last-year",
  Last12Months: "last-12-months",
  AllTime: "all-time",
} as const;
export type SpendingDateRange = (typeof SpendingDateRange)[keyof typeof SpendingDateRange];

export interface SpendingSummary {
  totalSpend: number;
  averageTripSpend: number;
  averageDailySpend: number | null;
  averageTripDuration: number | null;
  tripCount: number;
  countedTripCount: number;
  totalTripDays: number;
  categoryBreakdown: { category: ExpenseCategory; total: number; count: number }[];
  destinationBreakdown: { countryCode: string | null; countryName: string; total: number }[];
  budgetAdherence: { underBudget: number; onBudget: number; overBudget: number };
}

// ─────────────────────────────────────────────────────────────────────────────
// USER
// ─────────────────────────────────────────────────────────────────────────────

export interface LoyaltyNumber {
  id: string;
  programName: string;
  memberNumber: string;
  position: number;
}

export interface WishlistDestination {
  id: string;
  name: string;
  position: number;
}

export interface UserProfile {
  id: string;
  name: string | null;
  username: string;
  // Stored profile photo URL; null shows initials.
  image?: string | null;
  dateFormat: string | null;
  currency: string | null;
  distanceUnit: string | null;
  transitMode?: TransitMode | null;
  walkThresholdMeters?: number | null;
  passportNumber: string | null;
  passportExpiry: string | null;
  passportNationality: string | null;
  knownTravelerNumber: string | null;
  defaultCoverType?: CoverType;
  warningThreshold: number;
  dangerThreshold: number;
  loyaltyNumbers: LoyaltyNumber[];
  wishlistDestinations: WishlistDestination[];
  companions: Companion[];
}

export interface Companion {
  id: string;
  name: string;
  age?: number;
  passportNumber?: string;
  passportExpiry?: string;
  passportNationality?: string;
  knownTravelerNumber?: string;
  username?: string;
  position: number;
}

export const ProfileSection = {
  traveler: "traveler",
  companions: "companions",
  preferences: "preferences",
  appearance: "appearance",
  security: "security",
  account: "account",
} as const;
export type ProfileSection = (typeof ProfileSection)[keyof typeof ProfileSection];

export const FontSize = {
  small: "small",
  medium: "medium",
  large: "large",
} as const;
export type FontSizeValue = (typeof FontSize)[keyof typeof FontSize];

export const DateFormat = {
  MDY: "MM/DD/YYYY",
  DMY: "DD/MM/YYYY",
} as const;
export type DateFormat = (typeof DateFormat)[keyof typeof DateFormat];

// ─────────────────────────────────────────────────────────────────────────────
// DOCUMENT
// ─────────────────────────────────────────────────────────────────────────────

export interface DocPreviewLine {
  text: string;
  // h = heading, m = subheading, b = body, sm = caption, "" = spacer
  level: "h" | "m" | "b" | "sm" | "";
}

export interface Document {
  id: string;
  /** Row version: raised by 1 on every content change, unchanged by reorders and no-op writes. */
  version: number;
  name: string;
  kind: DocKind;
  size?: string;
  scope: "trip" | "event" | "reservation";
  url?: string;
  previewLines?: DocPreviewLine[];
  addedAt?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// RESERVATION
// ─────────────────────────────────────────────────────────────────────────────

export const ReservationType = {
  Flight: "flight",
  Train: "train",
  Bus: "bus",
  Ferry: "ferry",
  RentalCar: "rental-car",
  Lodging: "lodging",
  Cruise: "cruise",
  Other: "other",
} as const;
export type ReservationType = (typeof ReservationType)[keyof typeof ReservationType];

export interface Reservation {
  id: string;
  /** Row version: raised by 1 on every content change, unchanged by reorders and no-op writes. */
  version: number;
  tripId: string;
  type: ReservationType;
  provider: string;
  startAt?: string;
  endAt?: string;
  startAddress?: string;
  startLocationName?: string;
  startLocationLat?: number;
  startLocationLng?: number;
  endAddress?: string;
  endLocationName?: string;
  endLocationLat?: number;
  endLocationLng?: number;
  expense?: Expense;
  confirmationCode?: string;
  serviceNumber?: string;
  notes?: string;
  documents?: Document[];
  createdAt?: string;
  updatedAt?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// SUPPORTING TYPES
// ─────────────────────────────────────────────────────────────────────────────

export interface GeoCoords {
  lat: number;
  lng: number;
}

export type RouteResult =
  | { status: "loading" }
  | { status: "ready"; distanceMeters: number; durationSeconds: number }
  | { status: "unavailable" };

export type GeoHintStatus = { state: "prompt"; permissionState: "prompt" | "unknown" } | { state: "denied" };

export interface CoverImageSearchResult {
  id: string;
  url: string;
  photographer: string;
  photographerUrl?: string;
  alt: string;
  /** Unsplash's download endpoint for this photo; send it back when the photo is picked. */
  downloadUrl?: string;
}

export interface CoverImageSelection {
  url: string;
  photographer?: string;
  photographerUrl?: string;
  downloadUrl?: string;
}

export interface EventLocation {
  name?: string;
  address?: string;
  geo?: GeoCoords;
}

export interface SavedLocationValue {
  name?: string;
  address: string;
  lat?: number;
  lng?: number;
}

export interface LocationLookupSelection {
  name: string;
  fullAddress: string;
  center: [number, number];
}

export interface CurrencyOption {
  code: string;
  name: string;
}

export interface Expense {
  id: string;
  /** Row version: raised by 1 on every content change, unchanged by reorders and no-op writes. */
  version: number;
  tripId: string;
  eventId?: string;
  reservationId?: string;
  category: ExpenseCategory;
  amount: number;
  currency: string;
  convertedAmountTrip?: number;
  conversionRateTrip?: number;
  convertedCurrencyTrip?: string;
  convertedAmountProfile?: number;
  conversionRateProfile?: number;
  convertedCurrencyProfile?: string;
  date: string;
  note?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** Trips the caller owns or edits that overlap a date range, with all of their expenses. */
export interface CrossTripExpenses {
  trips: Trip[];
  expenses: Expense[];
}

/** An expense create's response: `conversionError` is set when the rate lookup failed and it saved unconverted. */
export type ExpenseWithConversionFlag = Expense & { conversionError?: true };

// ─────────────────────────────────────────────────────────────────────────────
// TRIP EVENT
// ─────────────────────────────────────────────────────────────────────────────

/** Event identity plus fields explicitly saved by an editor. Present undefined clears optional values. */
export type EventUpdateIntent = Pick<TripEvent, "id"> &
  Partial<
    Pick<
      TripEvent,
      | "name"
      | "startAt"
      | "endAt"
      | "locationName"
      | "locationAddress"
      | "locationLat"
      | "locationLng"
      | "confirmationNumber"
      | "note"
    >
  >;

/** What a server offers beyond `apiVersion`, listed by `GET /api/v1/meta`. */
export const ApiCapability = {
  IdempotencyKey: "idempotency-key",
  SharingInvitations: "sharing-invitations",
  AppSessions: "app-sessions",
  EditConflicts: "edit-conflicts",
  LiveUpdates: "live-updates",
  StoredFiles: "stored-files",
  StoredFileValidators: "stored-file-validators",
  OfflineStructureWrites: "offline-structure-writes",
} as const;
export type ApiCapability = (typeof ApiCapability)[keyof typeof ApiCapability];

/** Public `GET /api/v1/meta` body. */
export interface ApiMeta {
  apiVersion: number;
  capabilities: readonly ApiCapability[];
  /** How long a retry of a keyed write, a create after a delete, or an invitation intent stays safe. */
  idempotencyRetentionHours: number;
}

export interface TripEvent {
  // ── Identity ──────────────────────────────────────────────────────────────
  id: string;
  /** Row version: raised by 1 on every content change, unchanged by reorders and no-op writes. */
  version: number;
  tripId?: string;
  dayId?: string;

  // ── Names & descriptions ──────────────────────────────────────────────────
  name: string;
  note?: string;

  // ── Scheduling ────────────────────────────────────────────────────────────
  startAt?: string;
  endAt?: string;
  displacedDate?: string;

  // ── Location ──────────────────────────────────────────────────────────────
  location?: EventLocation;
  // Flat DB-backed fields (prototype nested location above will be removed in Part 4)
  locationName?: string;
  locationAddress?: string;
  locationLat?: number;
  locationLng?: number;
  expense?: Expense;

  // ── Booking reference ─────────────────────────────────────────────────────
  confirmationNumber?: string;

  // ── Attached documents ────────────────────────────────────────────────────
  docs?: Document[];

  position: number;
  linkedReservationId?: string;
  reservationType?: ReservationType;
  createdAt?: string;
  updatedAt?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// CHECKLIST
// ─────────────────────────────────────────────────────────────────────────────

export interface ChecklistItem {
  id: string;
  /** Row version: raised by 1 on every content change, unchanged by reorders and no-op writes. */
  version: number;
  checklistId: string;
  content: string;
  isChecked: boolean;
  createdAt?: string;
}

export interface Checklist {
  id: string;
  /** Row version: raised by 1 on every content change, unchanged by reorders and no-op writes. */
  version: number;
  tripDayId: string;
  position: number;
  title?: string;
  items: ChecklistItem[];
  createdAt?: string;
  updatedAt?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// ITINERARY NOTE
// ─────────────────────────────────────────────────────────────────────────────

export interface Note {
  id: string;
  /** Row version: raised by 1 on every content change, unchanged by reorders and no-op writes. */
  version: number;
  tripDayId: string;
  position: number;
  content: string;
  createdAt?: string;
  updatedAt?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// TRIP NOTE
// ─────────────────────────────────────────────────────────────────────────────

export interface TripNote {
  id: string;
  /** Row version: raised by 1 on every content change, unchanged by reorders and no-op writes. */
  version: number;
  tripId: string;
  position: number;
  title?: string;
  body?: string;
  createdAt?: string;
  updatedAt?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// DAY ITINERARY
// ─────────────────────────────────────────────────────────────────────────────

export interface ItineraryNote {
  id: string;
  content: string;
  position: number;
}

export interface DayItinerary {
  id?: string;
  tripId?: string;
  dayNumber: number;
  date?: string;
  label: string;
  subtitle?: string;
  today?: boolean;
  weather?: string;
  travelSummary?: string;
  events: TripEvent[];
  notes?: ItineraryNote[];
  checklists?: Checklist[];
}

// ─────────────────────────────────────────────────────────────────────────────
// COLLABORATOR
// ─────────────────────────────────────────────────────────────────────────────

export interface Collaborator {
  id?: string;
  name: string;
  // Absent once the collaborator's account was deleted.
  username?: string;
  // The account's profile photo; absent without one or once the account was deleted.
  image?: string;
  initials: string;
  role: CollaboratorRole;
  isCreator?: boolean;
  tint?: {
    bg: string;
    fg: string;
  };
  // Flat DB-backed tint fields (nested tint above will be removed in Part 4)
  tintBg?: string;
  tintFg?: string;
}

export interface Invitation {
  id: string;
  tripId: string;
  inviteeUsername: string;
  role: CollaboratorRole;
  status: InvitationStatus;
  expiresAt: string;
  invitedBy: string;
  createdAt?: string;
}

export interface PendingInvitation {
  id: string;
  tripId: string;
  tripName: string;
  inviterName: string;
  inviterUsername: string;
  role: CollaboratorRole;
  expiresAt: string;
}

/** What `GET /api/v1/invitations` sends: the caller's pending, unexpired invitations. */
export interface MyInvitations {
  invitations: PendingInvitation[];
}

export type AcceptInvitationResult = { status: "accepted"; tripId: string };

export type DeclineInvitationResult = { status: "declined" };

export type RescindInvitationResult = { status: "success" };

export type DismissInvitationResult = { status: "success" };

export type ResendInvitationResult = { status: "success"; expiresAt: string };

export type ContributorChange =
  | { type: "role"; collaboratorId: string; fromRole: CollaboratorRole; toRole: CollaboratorRole }
  | { type: "remove"; collaboratorId: string };

// Guard failures are typed API errors (409 stale, 422 invalid), so a saved batch has only one result.
export type SaveContributorChangesResult = { status: "success" };

// ─────────────────────────────────────────────────────────────────────────────
// ACCOUNT DELETION
// ─────────────────────────────────────────────────────────────────────────────

export const TripDeletionAction = {
  Transfer: "transfer",
  Delete: "delete",
} as const;
export type TripDeletionAction = (typeof TripDeletionAction)[keyof typeof TripDeletionAction];

export type TripDeletionChoice =
  | { tripId: string; action: typeof TripDeletionAction.Transfer; newOwnerUserId: string }
  | { tripId: string; action: typeof TripDeletionAction.Delete };

export interface AccountDeletionCollaborator {
  userId: string;
  name: string;
  role: CollaboratorRole;
}

// A trip the departing user owns that still has other members, so it needs an explicit
// transfer-or-delete decision. `collaborators` excludes the departing user and is in heir order.
export interface AccountDeletionTrip {
  tripId: string;
  name: string;
  memberCount: number;
  collaborators: AccountDeletionCollaborator[];
  suggestedHeirUserId: string;
}

export const AccountDeletionFailure = {
  Unauthorized: "unauthorized",
  Stale: "stale",
  LastAdmin: "last-admin",
  /** A deadlock or serialization failure: nothing was written and the same request may succeed. */
  Retry: "retry",
} as const;
export type AccountDeletionFailure = (typeof AccountDeletionFailure)[keyof typeof AccountDeletionFailure];

// What a committed self-service deletion changed, for the caller's post-commit events and file cleanup.
export interface DeletedAccountSummary {
  rescindedInvitations: { inviteeId: string; tripId: string }[];
  transferredTrips: [tripId: string, heirUserId: string][];
  deletedTripIds: string[];
  deletedTripMembers: { tripId: string; userId: string }[];
  remainingTripIds: string[];
  storageUrls: string[];
  /** The deleted account as it was under the lock, for the caller's post-commit event. */
  account: ActivityIdentity;
}

export type DeleteOwnAccountResult =
  { ok: true; summary: DeletedAccountSummary } | { ok: false; reason: AccountDeletionFailure };

export const AdminDeletionFailure = {
  Forbidden: "forbidden",
  Changed: "changed",
  LastAdmin: "last-admin",
  AppUnavailable: "app-unavailable",
  Retry: "retry",
} as const;
export type AdminDeletionFailure = (typeof AdminDeletionFailure)[keyof typeof AdminDeletionFailure];

/**
 * What an admin sees before deleting an account: aggregate trip outcomes only. The fingerprint is a keyed digest of the
 * exact outcomes (trip IDs and successors included), so it proves a review without disclosing any of them.
 */
export interface AdminDeletionPreview {
  userId: string;
  username: string;
  setupComplete: boolean;
  transferredTripCount: number;
  deletedTripCount: number;
  fingerprint: string;
}

export type AdminDeletionPreviewResult =
  { ok: true; preview: AdminDeletionPreview } | { ok: false; reason: AdminDeletionFailure };

/** `preview` accompanies `changed` when the outcomes moved since review: the admin must confirm the new one. */
export type AdminDeletionFailureResult = { ok: false; reason: AdminDeletionFailure; preview?: AdminDeletionPreview };

export type AdminDeletionOutcome =
  | { ok: true; summary: DeletedAccountSummary; actor: ActivityIdentity; setupComplete: boolean }
  | AdminDeletionFailureResult;

export type DeleteAccountAsAdminResult = { ok: true; userId: string; username: string } | AdminDeletionFailureResult;

// ─────────────────────────────────────────────────────────────────────────────
// TRIP
// ─────────────────────────────────────────────────────────────────────────────

export interface Budget {
  currency: string;
  total?: number;
}

export interface PackingProgress {
  checked: number;
  total: number;
}

export interface Trip {
  id: string;
  /** Row version: raised by 1 on every content change, unchanged by reorders and no-op writes. */
  version: number;
  status: TripStatus;
  name: string;
  tags?: string[];
  transitMode?: TransitMode | null;
  packingProgress?: PackingProgress;

  // Canonical ISO dates. Prototype data still stores display strings
  // ("Apr 24", "May 1, 2026"); those will move to a UI formatting layer.
  startDate?: string;
  endDate?: string;

  // Prototype-era computed/display fields — derive from dates in the UI eventually.
  activeDayNumber?: number;
  dayTotal?: number;
  inDays?: number;
  todayDate?: number;
  todayMonth?: string;

  coverImageUrl?: string;
  coverPhotographer?: string;
  coverPhotographerUrl?: string;
  destinationName?: string;
  destinationCountry?: string;
  destinationCountryCode?: string;
  notes?: string;
  budget?: Budget;

  collaborators?: Collaborator[];

  docs?: Document[];

  createdAt?: string;
  updatedAt?: string;

  // Set only by list-context queries (listTripsForUser) — the current viewer's
  // role on this trip, for gating manager-only controls in list/card UI.
  accessRole?: CollaboratorRole;
}

// ─────────────────────────────────────────────────────────────────────────────
// PACKING
// ─────────────────────────────────────────────────────────────────────────────

export interface PackingItem {
  id?: string;
  /** Row version: raised by 1 on every content change, unchanged by reorders and no-op writes. */
  version: number;
  name: string;
  done: boolean;
  tripId?: string;
  listId?: string | null;
  position?: number;
  isLabel?: boolean;
  labelId?: string | null;
}

/** One packing list's complete order, as stored; `listId` null is the default list. */
export interface PackingTemplateItemOrder {
  items: { id: string; labelId: string | null }[];
  expectedItems: { id: string; position: number; labelId: string | null }[];
}

export interface PackingItemOrder {
  listId: string | null;
  items: { id: string; labelId: string | null }[];
}

export interface TripPackingList {
  id: string;
  /** Row version: raised by 1 on every content change, unchanged by reorders and no-op writes. */
  version: number;
  tripId: string;
  name: string;
  position: number;
  createdAt?: string;
}

export interface CreateTripPackingListInput {
  name: string;
}

export interface RenameTripPackingListInput {
  name: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// PACKING TEMPLATE
// ─────────────────────────────────────────────────────────────────────────────

export interface PackingTemplate {
  id: string;
  name: string;
  createdAt?: string;
}

export interface UpdatePackingTemplatePatch {
  name: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// LIVE SYNC EVENTS
// ─────────────────────────────────────────────────────────────────────────────

export const LiveSyncEventType = {
  ItineraryChanged: "itinerary-changed",
  MembershipChanged: "membership-changed",
  MembershipRemoved: "membership-removed",
  // Personal-channel only: the signed-in user left a trip themselves (from another tab or this one).
  // Distinct from MembershipRemoved, whose modal claims a manager removed them.
  MembershipLeft: "membership-left",
  // Personal-channel only: an invitation addressed to this user was created, resent or rescinded.
  InvitationChanged: "invitation-changed",
  TripDeleted: "trip-deleted",
} as const;
export type LiveSyncEventType = (typeof LiveSyncEventType)[keyof typeof LiveSyncEventType];

export const SyncConnectionStatus = {
  Connected: "connected",
  Reconnecting: "reconnecting",
  Offline: "offline",
} as const;
export type SyncConnectionStatus = (typeof SyncConnectionStatus)[keyof typeof SyncConnectionStatus];

export type LiveSyncEvent =
  | { type: typeof LiveSyncEventType.ItineraryChanged; tripId: string }
  | { type: typeof LiveSyncEventType.MembershipChanged; tripId: string }
  | {
      type: typeof LiveSyncEventType.MembershipRemoved;
      removedUserId: string;
      tripId: string;
      tripName: string;
      removedByName: string;
      removedByUsername: string;
    }
  | { type: typeof LiveSyncEventType.MembershipLeft; tripId: string }
  | { type: typeof LiveSyncEventType.InvitationChanged; tripId: string }
  | { type: typeof LiveSyncEventType.TripDeleted; tripId: string };

// ─────────────────────────────────────────────────────────────────────────────
// PACKING TEMPLATE ITEM
// ─────────────────────────────────────────────────────────────────────────────

export interface PackingTemplateItem {
  id: string;
  templateId: string;
  text: string;
  isLabel: boolean;
  position: number;
  labelId?: string | null;
}

export interface AddTemplateItemInput {
  text: string;
  isLabel?: boolean;
  afterItemId?: string;
  beforeItemId?: string;
  labelId?: string | null;
}

export interface UpdateTemplateItemInput {
  text: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// VISUAL / THEME HELPERS
// ─────────────────────────────────────────────────────────────────────────────

export interface TripTint {
  hue: number;
  light: string;
  dark: string;
}

export interface WorldPin {
  x: number;
  y: number;
  label: string;
}

// ── Read-result and input/patch shapes ────────────────────────────────────────

export interface TripListEntry {
  trip: Trip; // status computed at read time via getTripStatus(), not stored
  todayEvents: TripEvent[];
  summaryEvents: TripEvent[];
}

export interface TripDetailPayload {
  trip: Trip;
  days: DayItinerary[];
  unscheduledEvents: TripEvent[];
  docs: Document[];
  collaborators: Collaborator[];
  packingItems: PackingItem[];
  packingLists: TripPackingList[];
  reservations: Reservation[];
  expenses: Expense[];
  notes: TripNote[];
  accessRole: CollaboratorRole;
}

export interface NewTripDraft {
  title: string;
  startDate?: string;
  endDate?: string;
  budgetAmount?: string;
  destinationName?: string;
  destinationCountry?: string;
  destinationCountryCode?: string;
  destinationCenter?: [number, number];
}

export interface CreateTripInput {
  name: string;
  startDate?: string; // ISO date "YYYY-MM-DD"
  endDate?: string;
  coverImageUrl?: string;
  destinationName?: string;
  destinationCountry?: string;
  destinationCountryCode?: string;
  destinationCenter?: [number, number];
  notes?: string;
  budgetCurrency?: string;
  budgetTotal?: number;
  tags?: string[];
  transitMode?: TransitMode | null;
}

export interface UpdateTripPatch {
  name?: string;
  startDate?: string | null;
  endDate?: string | null;
  coverImageUrl?: string | null;
  destinationName?: string | null;
  destinationCountry?: string | null;
  destinationCountryCode?: string | null;
  notes?: string;
  budgetCurrency?: string;
  budgetTotal?: number;
  tags?: string[];
  transitMode?: TransitMode | null;
}

export const TripDateConflictResolution = {
  DeleteEvents: "delete-events",
  KeepAsUnscheduled: "keep-as-unscheduled",
} as const;
export type TripDateConflictResolution = (typeof TripDateConflictResolution)[keyof typeof TripDateConflictResolution];

export interface TripDateChangePreviewEvent {
  id: string;
  name: string;
  displacedDate?: string;
  docCount: number;
}

export interface TripDateChangePreviewReservation {
  id: string;
  provider: string;
  type: ReservationType;
  date: string;
}

export interface TripDateChangeConfirmation {
  removedDates: string[];
  removedDayLabels?: string[];
  events: TripDateChangePreviewEvent[];
  reservations?: TripDateChangePreviewReservation[];
  noteCount: number;
  checklistCount: number;
  eventDocumentCount: number;
  /** Files of the removed reservations, deleted with them; absent when there are none. */
  reservationDocumentCount?: number;
}

export type UpdateTripMetadataResult =
  { status: "saved" } | { status: "confirmation-required"; confirmation: TripDateChangeConfirmation };

export const TripCurrencyChangeMode = {
  Convert: "convert",
  LeaveAsIs: "leave-as-is",
} as const;
export type TripCurrencyChangeMode = (typeof TripCurrencyChangeMode)[keyof typeof TripCurrencyChangeMode];

export type DayItemType = "event" | "note" | "checklist";

export interface DayItemRef {
  type: DayItemType;
  id: string;
}

/** A day's complete timeline order, as stored. */
export interface DayItemOrder {
  dayId: string;
  items: DayItemRef[];
}

/** A day's own fields, without its timeline items. */
export interface DayRecord {
  id: string;
  /** Row version: raised by 1 on every content change, unchanged by reorders and no-op writes. */
  version: number;
  tripId: string;
  dayNumber: number;
  date?: string;
  label: string;
  subtitle?: string;
  weather?: string;
  travelSummary?: string;
}

export interface InviteContributorInput {
  username: string;
  role?: CollaboratorRole;
}

export type InviteContributorErrorCode =
  "invalid-role" | "self-invite" | "no-account" | "already-collaborator" | "invite-conflict";

export type InviteContributorResult =
  | { status: "invited" }
  | { status: "resent" }
  | { status: "error"; message: string; errorCode: InviteContributorErrorCode };

export interface InvitableUser {
  id: string;
  username: string;
}

export interface InvitableUsersResult {
  users: InvitableUser[];
  /** True when any account besides the caller exists, even if none can be invited to this trip. */
  hasOtherUsers: boolean;
}

/** A trip's complete note order as stored: every note id, first to last. */
export interface TripNoteOrder {
  tripId: string;
  noteIds: string[];
}

export interface CreateReservationInput {
  type: ReservationType;
  provider: string;
  startAt?: string; // ISO datetime
  endAt?: string;
  startAddress?: string;
  startLocationName?: string;
  startLocationLat?: number;
  startLocationLng?: number;
  endAddress?: string;
  endLocationName?: string;
  endLocationLat?: number;
  endLocationLng?: number;
  confirmationCode?: string;
  serviceNumber?: string;
  notes?: string;
}

export interface UpdateReservationPatch {
  provider?: string;
  startAt?: string;
  endAt?: string;
  startAddress?: string;
  startLocationName?: string;
  startLocationLat?: number;
  startLocationLng?: number;
  endAddress?: string;
  endLocationName?: string;
  endLocationLat?: number;
  endLocationLng?: number;
  confirmationCode?: string;
  serviceNumber?: string;
  notes?: string;
}

export interface CreateExpenseInput {
  eventId?: string;
  reservationId?: string;
  category: ExpenseCategory;
  amount: number;
  currency: string;
  date: string;
  note?: string;
  convertedAmountTrip?: number | null;
  conversionRateTrip?: number | null;
  convertedCurrencyTrip?: string | null;
  convertedAmountProfile?: number | null;
  conversionRateProfile?: number | null;
  convertedCurrencyProfile?: string | null;
}

export interface AddPackingItemInput {
  name: string;
  isLabel?: boolean;
  afterItemId?: string;
  beforeItemId?: string;
  labelId?: string | null;
  listId?: string | null;
}

export interface UpdatePackingItemInput {
  name?: string;
}

export const RemovePackingSectionMode = {
  MoveItemsToUngrouped: "move-items-to-ungrouped",
  DeleteItems: "delete-items",
} as const;
export type RemovePackingSectionMode = (typeof RemovePackingSectionMode)[keyof typeof RemovePackingSectionMode];

export interface RemovePackingSectionInput {
  mode: RemovePackingSectionMode;
}

export interface PullTemplatesResult {
  added: number;
  skipped: number;
}

// ── Account security ─────────────────────────────────────────────────────────

// Codes for the typed errors thrown during credential verification.
export const AuthErrorCode = {
  Locked: "locked",
  MfaRequired: "mfa_required",
} as const;
export type AuthErrorCode = (typeof AuthErrorCode)[keyof typeof AuthErrorCode];

// Why a security change sent the user back to /sign-in (?notice=...).
export const SignInNotice = {
  PasswordChanged: "password-changed",
  MfaEnabled: "mfa-enabled",
  MfaDisabled: "mfa-disabled",
  SignedOutEverywhere: "signed-out-everywhere",
} as const;
export type SignInNotice = (typeof SignInNotice)[keyof typeof SignInNotice];

export type SignInActionState = { error?: string; mfaRequired?: boolean } | undefined;

// The kind of client a database session belongs to. Only the web app signs in this way today.
export const SessionClient = {
  Web: "web",
  App: "app",
} as const;
export type SessionClient = (typeof SessionClient)[keyof typeof SessionClient];

/** What sign-in answers: signed in, or a second factor is still owed. A browser gets cookies; an app gets tokens. */
export interface SignInResult {
  mfaRequired: boolean;
  /** App sign-in only: the bearer token of the new session. */
  sessionToken?: string;
  /** App sign-in only: the token the app sends again to be recognized as this device. */
  deviceToken?: string;
  /** App password step only, with `mfaRequired`: the ticket the code step takes in its body. */
  mfaTicket?: string;
}

/** The signed-in caller, whichever kind of session carried them. */
export interface SessionUser {
  id?: string;
  /** The session's own row id, the same id `GET /me/sessions` lists; account-security writes lock this row. */
  sessionId?: string;
  sessionVersion?: number;
  mfaEnrollmentRequired?: boolean;
}

export interface MfaStatus {
  enabled: boolean;
  enabledAt?: string;
  recoveryCodesRemaining: number;
}

export interface MfaEnrollmentStart {
  secret: string;
  qrDataUrl: string;
}

export interface SecondFactorInput {
  password: string;
  code: string;
}

/** One signed-in session of the account: a browser or an app. `isCurrent` marks the one making the request. */
export interface SessionSummary {
  id: string;
  label: string;
  client: SessionClient;
  lastUsedAt: string;
  isCurrent: boolean;
}

export interface MfaPolicy {
  instanceRequired: boolean;
  individualRequired: boolean;
  required: boolean;
  enrolled: boolean;
  sessionVersion: number;
}
export type MfaPolicySaveResult =
  | { status: "ok"; required: boolean }
  | { status: "invalid" | "forbidden" | "stale" | "unavailable" | "key-unavailable" | "app-unavailable" | "not-found" };

export interface Actor {
  userId: string;
  /** The session's security version, when the session carries one; account-security writes lock against it. */
  sessionVersion?: number;
  /** The caller's own session row, which account-security writes lock so an individually revoked session is refused. */
  sessionId?: string;
}

/** What an API call answers once it has ended the caller's session; the client navigates to `redirectTo`. */
export interface SessionEnded {
  signedOut: true;
  redirectTo: string;
}

/** What confirming MFA enrollment answers: the one-time recovery codes, and the session ends in the same request. */
export type MfaEnrollmentConfirmed = SessionEnded & { recoveryCodes: string[] };

/** What regenerating recovery codes answers: the new one-time codes; the session stays. */
export interface RecoveryCodesIssued {
  recoveryCodes: string[];
}

/** Validated `Idempotency-Key` replay metadata; `path` is the concrete request path. */
export interface IdempotentRequest {
  key: string;
  method: string;
  path: string;
  /** Replay window in milliseconds; defaults to 30 days. */
  expiryMs?: number;
}

export interface ShareDialogData {
  collaborators: Collaborator[];
  currentCollaboratorId: string | null;
  invitations: Invitation[];
}

/** A published release newer than the running version. */
export interface AvailableUpdate {
  version: string;
  url: string;
}

/** The signed-in user's current app authority. */
export interface AppRoleStatus {
  isAdmin: boolean;
}
