import { z } from "zod";
import type { AdminDeletionPreview, SessionEnded } from "@/data/types";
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
