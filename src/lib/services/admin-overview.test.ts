// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const readers = vi.hoisted(() => ({
  readVersion: vi.fn(),
  readDatabaseHealth: vi.fn(),
  readStorageHealth: vi.fn(),
  readUploadStorageBytes: vi.fn(),
  readUserCounts: vi.fn(),
  readTripCount: vi.fn(),
  readDocumentCount: vi.fn(),
  readFailedSignIns: vi.fn(),
  readRecentAdminActions: vi.fn(),
}));
vi.mock("@/lib/overview-readers", () => readers);

import { readOverviewMetric } from "./admin-overview";
import { OVERVIEW_METRICS } from "@/lib/api/contract/admin";
import { ApiError } from "@/lib/api/errors";

const checkedAt = "2026-07-01T10:00:00.000Z";
const ok = (value: unknown) => ({ status: "ok", value, checkedAt });

beforeEach(() => {
  vi.clearAllMocks();
  readers.readUserCounts.mockResolvedValue({
    users: ok(7),
    admins: ok(2),
    pending: ok(1),
  });
});

describe("readOverviewMetric", () => {
  it.each([
    ["version", "readVersion"],
    ["database", "readDatabaseHealth"],
    ["storage", "readStorageHealth"],
    ["upload-bytes", "readUploadStorageBytes"],
    ["trips", "readTripCount"],
    ["documents", "readDocumentCount"],
    ["failed-sign-ins", "readFailedSignIns"],
    ["admin-actions", "readRecentAdminActions"],
  ] as const)("maps %s to %s unchanged", async (metric, reader) => {
    readers[reader].mockResolvedValue(ok("value"));
    await expect(readOverviewMetric(metric)).resolves.toEqual(ok("value"));
    expect(readers[reader]).toHaveBeenCalledOnce();
  });

  it.each([
    ["users", 7],
    ["admins", 2],
    ["pending", 1],
  ] as const)("reads %s from the user counts", async (metric, value) => {
    await expect(readOverviewMetric(metric)).resolves.toEqual(ok(value));
  });

  it("passes an unavailable reader result through as a 200 body, not an error", async () => {
    readers.readStorageHealth.mockResolvedValue({ status: "unavailable", checkedAt });
    await expect(readOverviewMetric("storage")).resolves.toEqual({ status: "unavailable", checkedAt });
  });

  it("rejects an unknown metric with a 404 not_found ApiError", async () => {
    const failure = await readOverviewMetric("bogus").catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ status: 404, code: "not_found" });
  });

  it("knows every metric id of the contract", async () => {
    for (const metric of OVERVIEW_METRICS) {
      await expect(readOverviewMetric(metric)).resolves.toBeDefined();
    }
  });
});
