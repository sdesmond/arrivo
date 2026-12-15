import "server-only";
import { z } from "zod";
import {
  ACTIVITY_RETENTION_DAYS,
  ActivityEventType,
  type ActivityActorOption,
  type ActivityEventSummary,
  type ActivityPage,
  type ActivityRetentionDays,
  type ActivityRetentionInspection,
  type AdminDeletionPreview,
  type AvailableUpdate,
  type SessionEnded,
  type SetupLinkTargetState,
  type UserRole,
} from "@/data/types";
import type { Metric } from "@/lib/overview-metric";
import { defineResponse, type ResponseSchema } from "./define-response";
import { sessionEndedResponse } from "./auth";

const activityEvent = defineResponse<ActivityEventSummary>()("ActivityEventSummary", {
  id: z.uuid(),
  type: z.enum(ActivityEventType),
  actorUsername: z.string().nullable(),
  targetUsername: z.string().optional(),
  targetKnown: z.boolean().optional(),
  occurredAt: z.iso.datetime(),
  startedAt: z.iso.datetime().optional(),
  ongoing: z.boolean().optional(),
  tripId: z.uuid().optional(),
});

const activityActor = defineResponse<ActivityActorOption>()("ActivityActorOption", {
  id: z.uuid(),
  username: z.string(),
});

/** What `GET /api/v1/admin/activity` sends. `nextCursor` and `invalidRange` are absent unless they apply. */
export const activityPageResponse = defineResponse<ActivityPage>()("ActivityPage", {
  events: z.array(activityEvent.schema as z.ZodType<ActivityEventSummary>),
  nextCursor: z.string().optional(),
  actors: z.array(activityActor.schema as z.ZodType<ActivityActorOption>),
  loadedAt: z.iso.datetime(),
  invalidRange: z.boolean().optional(),
});

const retentionDays = z.literal(ACTIVITY_RETENTION_DAYS) as z.ZodType<ActivityRetentionDays>;

/** What `GET /api/v1/admin/activity/retention` sends. */
export const activityRetentionResponse = defineResponse<ActivityRetentionInspection>()("ActivityRetention", {
  days: retentionDays,
  expired: z.boolean(),
  checkedAt: z.iso.datetime(),
});

/** What `PUT /api/v1/admin/activity/retention` sends. */
export const activityRetentionSavedResponse = defineResponse<{ days: ActivityRetentionDays }>()(
  "ActivityRetentionSaved",
  { days: retentionDays }
);

/**
 * What `GET /api/v1/admin/overview/:metric` sends: the measurement, or `unavailable` when it failed. The value is a
 * string (version, health), a count or byte total, or the recent admin actions, depending on the metric.
 */
export const overviewMetricResponse: ResponseSchema<Metric<unknown>> = {
  name: "OverviewMetric",
  schema: z.union([
    z.strictObject({
      status: z.literal("ok"),
      value: z.union([z.string(), z.number(), z.array(activityEvent.schema)]),
      checkedAt: z.iso.datetime(),
    }),
    z.strictObject({ status: z.literal("unavailable"), checkedAt: z.iso.datetime() }),
  ]),
};

/** What `GET /api/v1/admin/update-status` sends: the newer release, or `null`. */
export const updateStatusResponse = defineResponse<{ update: AvailableUpdate | null }>()("UpdateStatus", {
  update: z.strictObject({ version: z.string(), url: z.string() }).nullable(),
});

/** What the two MFA requirement saves send: the value now in force. */
export const mfaRequiredResponse = defineResponse<{ required: boolean }>()("MfaRequired", {
  required: z.boolean(),
});

/** What `GET /api/v1/admin/users/:id/deletion` sends: counts and an opaque fingerprint only. */
export const adminDeletionPreviewResponse = defineResponse<AdminDeletionPreview>()("AdminDeletionPreview", {
  userId: z.uuid(),
  username: z.string(),
  setupComplete: z.boolean(),
  transferredTripCount: z.number().int().min(0),
  deletedTripCount: z.number().int().min(0),
  fingerprint: z.string(),
});

/** What `POST /api/v1/admin/users/:id/delete` sends: the deleted account, or the session end when it was the admin's own. */
export const adminAccountDeletedResponse: ResponseSchema<{ userId: string; username: string } | SessionEnded> = {
  name: "AdminAccountDeleted",
  schema: z.union([z.strictObject({ userId: z.uuid(), username: z.string() }), sessionEndedResponse.schema]),
};

/** What `GET /api/v1/admin/users/availability` sends. */
export const usernameAvailabilityResponse = defineResponse<{ available: boolean }>()("UsernameAvailability", {
  available: z.boolean(),
});

/** What creating an account and regenerating a setup link send. `setupUrl` is a one-time secret. */
export const adminSetupLinkResponse = defineResponse<{
  userId: string;
  username: string;
  setupUrl: string;
  expiresAt: string;
}>()("AdminSetupLink", {
  userId: z.uuid(),
  username: z.string(),
  setupUrl: z.string(),
  expiresAt: z.iso.datetime(),
});

/** What `POST /api/v1/admin/users/:id/password-reset` sends. `resetUrl` is a one-time secret. */
export const adminPasswordResetResponse = defineResponse<{
  userId: string;
  username: string;
  resetUrl: string;
  expiresAt: string;
}>()("AdminPasswordReset", {
  userId: z.uuid(),
  username: z.string(),
  resetUrl: z.string(),
  expiresAt: z.iso.datetime(),
});

/** What `GET /api/v1/admin/users/:id/setup-link` sends. `setupExpiresAt` is present only for an unfinished account. */
export const setupLinkTargetResponse = defineResponse<SetupLinkTargetState>()("SetupLinkTarget", {
  userId: z.uuid(),
  state: z.enum(["unfinished", "completed", "missing"]),
  setupExpiresAt: z.iso.datetime().optional(),
});

/** What `PUT /api/v1/admin/users/:id/role` sends. */
export const roleChangedResponse = defineResponse<{ userId: string; role: UserRole; changed: boolean }>()(
  "RoleChanged",
  { userId: z.uuid(), role: z.enum(["admin", "member"]), changed: z.boolean() }
);
