import { z } from "zod";
import type { AdminDeletionPreview, PasswordPolicy, SessionEnded } from "@/data/types";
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
