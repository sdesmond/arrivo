import "server-only";
import { ApiError } from "@/lib/api/errors";
import type { Metric } from "@/lib/overview-metric";
import {
  readDatabaseHealth,
  readDocumentCount,
  readFailedSignIns,
  readRecentAdminActions,
  readStorageHealth,
  readTripCount,
  readUploadStorageBytes,
  readUserCounts,
  readVersion,
} from "@/lib/overview-readers";

/** Measures one Overview metric by id. Nothing is persisted or cached; an unknown id is a 404. */
export async function readOverviewMetric(metric: string): Promise<Metric<unknown>> {
  switch (metric) {
    case "version":
      return readVersion();
    case "database":
      return readDatabaseHealth();
    case "storage":
      return readStorageHealth();
    case "upload-bytes":
      return readUploadStorageBytes();
    case "users":
      return (await readUserCounts()).users;
    case "admins":
      return (await readUserCounts()).admins;
    case "pending":
      return (await readUserCounts()).pending;
    case "trips":
      return readTripCount();
    case "documents":
      return readDocumentCount();
    case "failed-sign-ins":
      return readFailedSignIns();
    case "admin-actions":
      return readRecentAdminActions();
    default:
      throw new ApiError({ status: 404, code: "not_found", message: "Unknown metric." });
  }
}
