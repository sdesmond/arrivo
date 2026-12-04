import { z } from "zod";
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
