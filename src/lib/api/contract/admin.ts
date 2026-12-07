import { z } from "zod";
import {
  ACTIVITY_RETENTION_DAYS,
  ActivityEventType,
  type ActivityPage,
  type ActivityRetentionDays,
  type ActivityRetentionInspection,
} from "@/data/types";
import type {
  AdminDeletionPreview,
  AvailableUpdate,
  PasswordPolicy,
  SessionEnded,
  SetupLinkTargetState,
  UserRole,
} from "@/data/types";
import type { Metric } from "@/lib/overview-metric";
import { defineEndpoint } from "../endpoint";

/** The metrics the admin Overview shows, in display order. */
export const OVERVIEW_METRICS = [
  "version",
  "database",
  "storage",
  "upload-bytes",
  "users",
  "admins",
  "pending",
  "trips",
  "documents",
  "failed-sign-ins",
  "admin-actions",
] as const;
export type OverviewMetricId = (typeof OVERVIEW_METRICS)[number];

/**
 * Measures one Overview metric now. A failed measurement is a 200 with `status: "unavailable"`, never an error, so a
 * client keeps its last value. `metric` is any string: an unknown one is a 404, not a 422.
 */
export const getOverviewMetric = defineEndpoint<Metric<unknown>>()({
  method: "GET",
  path: "/api/v1/admin/overview/:metric",
  params: z.object({ metric: z.string() }),
  body: z.strictObject({}),
});

/** What deleting an account would do, as counts and a keyed fingerprint. Read-only; a missing target is a stale 409. */
export const previewAdminDeletion = defineEndpoint<AdminDeletionPreview>()({
  method: "GET",
  path: "/api/v1/admin/users/:id/deletion",
  params: z.object({ id: z.uuid() }),
  body: z.strictObject({}),
});

/**
 * Deletes the account the admin reviewed. `fingerprint` is the one the preview returned. An admin deleting their own
 * account gets the sign-out body instead of the deleted identity.
 */
export const deleteAdminAccount = defineEndpoint<{ userId: string; username: string } | SessionEnded>()({
  method: "POST",
  path: "/api/v1/admin/users/:id/delete",
  params: z.object({ id: z.uuid() }),
  body: z.strictObject({ fingerprint: z.string().min(1) }),
});

/** Whether a username is free, compared after normalizing (trim, lowercase). A missing `username` is a 422. */
export const checkUsernameAvailability = defineEndpoint<{ available: boolean }>()({
  method: "GET",
  path: "/api/v1/admin/users/availability",
  params: z.object({}),
  body: z.strictObject({ username: z.string().min(1) }),
});

/**
 * Creates a pending account and answers its one-time setup link. Refuses `Idempotency-Key`: the response carries a
 * secret link that must never be stored for replay.
 */
export const addAdminUser = defineEndpoint<{ userId: string; username: string; setupUrl: string; expiresAt: string }>()(
  {
    method: "POST",
    path: "/api/v1/admin/users",
    params: z.object({}),
    body: z.strictObject({ username: z.string() }),
  }
);

/**
 * Issues a one-time password-reset link for a completed account other than the caller's. Refuses `Idempotency-Key`: the
 * response carries a secret link that must never be stored for replay. An unknown, pending or own target is a stale 409.
 */
export const issuePasswordReset = defineEndpoint<{
  userId: string;
  username: string;
  resetUrl: string;
  expiresAt: string;
}>()({
  method: "POST",
  path: "/api/v1/admin/users/:id/password-reset",
  params: z.object({ id: z.uuid() }),
  body: z.strictObject({}),
});

/**
 * Replaces a pending account's setup link and answers the new one once. Refuses `Idempotency-Key`: the response carries
 * a secret link. A completed or unknown target is a stale 409.
 */
export const regenerateSetupLink = defineEndpoint<{
  userId: string;
  username: string;
  setupUrl: string;
  expiresAt: string;
}>()({
  method: "POST",
  path: "/api/v1/admin/users/:id/setup-link",
  params: z.object({ id: z.uuid() }),
  body: z.strictObject({}),
});

/** Whether the account still needs setup. `missing` is a 200 state, never a 404. Read-only; issues nothing. */
export const getSetupLinkTarget = defineEndpoint<SetupLinkTargetState>()({
  method: "GET",
  path: "/api/v1/admin/users/:id/setup-link",
  params: z.object({ id: z.uuid() }),
  body: z.strictObject({}),
});

/**
 * Sets a user's role. `role` is any string so an unknown one is a 422 from the store, not a shape error. A repeat of a
 * committed change answers `changed: false`. Demoting the only finished admin or promoting an unfinished account is a 409.
 */
export const changeUserRole = defineEndpoint<{ userId: string; role: UserRole; changed: boolean }>()({
  method: "PUT",
  path: "/api/v1/admin/users/:id/role",
  params: z.object({ id: z.uuid() }),
  body: z.strictObject({ role: z.string() }),
});

/** Sets one user's two-factor requirement. `expected` is the value the client last saw; a mismatch is a stale 409. */
export const saveUserMfaRequirement = defineEndpoint<{ required: boolean }>()({
  method: "PUT",
  path: "/api/v1/admin/users/:id/mfa-requirement",
  params: z.object({ id: z.uuid() }),
  body: z.strictObject({ required: z.boolean(), expected: z.boolean() }),
});

/** The saved password rules, for a client refreshing after a stale save. */
export const getPasswordPolicy = defineEndpoint<PasswordPolicy>()({
  method: "GET",
  path: "/api/v1/admin/security/password-policy",
  params: z.object({}),
  body: z.strictObject({}),
});

/**
 * Saves the password rules. `policy` is the proposed rules and `expected` the saved rules the client last saw; both are
 * validated by the store so a break comes back as a 422 keyed by field. A stale `expected` is a 409 with `stale: true`.
 */
export const savePasswordPolicy = defineEndpoint<PasswordPolicy>()({
  method: "PUT",
  path: "/api/v1/admin/security/password-policy",
  params: z.object({}),
  body: z.strictObject({ policy: z.unknown(), expected: z.unknown() }),
});

/** Sets the instance-wide two-factor requirement. `expected` is the value the client last saw; a mismatch is a stale 409. */
export const saveMfaPolicy = defineEndpoint<{ required: boolean }>()({
  method: "PUT",
  path: "/api/v1/admin/security/mfa-policy",
  params: z.object({}),
  body: z.strictObject({ required: z.boolean(), expected: z.boolean() }),
});

const activityInstant = z.iso
  .datetime({ offset: true })
  .refine((value) => !/\.\d{4}/.test(value), "Use at most three fractional second digits.");

export const getActivity = defineEndpoint<ActivityPage>()({
  method: "GET",
  path: "/api/v1/admin/activity",
  params: z.object({}),
  body: z.strictObject({
    actorId: z.guid().optional(),
    type: z.enum(ActivityEventType).optional(),
    from: activityInstant.optional(),
    to: activityInstant.optional(),
    cursor: z.string().min(1).optional(),
  }),
});

export const getActivityRetention = defineEndpoint<ActivityRetentionInspection>()({
  method: "GET",
  path: "/api/v1/admin/activity/retention",
  params: z.object({}),
  body: z.strictObject({}),
});

export const putActivityRetention = defineEndpoint<{ days: ActivityRetentionDays }>()({
  method: "PUT",
  path: "/api/v1/admin/activity/retention",
  params: z.object({}),
  body: z.strictObject({
    days: z.literal(ACTIVITY_RETENTION_DAYS),
    expectedDays: z.literal(ACTIVITY_RETENTION_DAYS),
  }),
});

/** The newer release, if one is known; `update` is null when there is none. */
export const getUpdateStatus = defineEndpoint<{ update: AvailableUpdate | null }>()({
  method: "GET",
  path: "/api/v1/admin/update-status",
  params: z.object({}),
  body: z.strictObject({}),
});
