// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
const { after, drainPendingFileDeletions, purgeExpiredIdempotencyKeys, purgeExpiredRouteCache } = vi.hoisted(() => ({
  after: vi.fn(),
  drainPendingFileDeletions: vi.fn(),
  purgeExpiredIdempotencyKeys: vi.fn(),
  purgeExpiredRouteCache: vi.fn(),
}));
vi.mock("next/server", () => ({ after }));
vi.mock("@/lib/file-cleanup", () => ({ drainPendingFileDeletions }));
vi.mock("@/lib/idempotency-retention", () => ({ purgeExpiredIdempotencyKeys }));
vi.mock("@/lib/route-cache-retention", () => ({ purgeExpiredRouteCache }));
vi.mock("@/db", () => ({ db: {} }));
import {
  ACTIVITY_MAINTENANCE_LOCK,
  ACTIVITY_MAINTENANCE_INTERVAL_HOURS,
  cleanupActivity,
  resetActivityMaintenanceThrottle,
  scheduleActivityMaintenance,
} from "./activity-maintenance";
const INTERVAL_MS = ACTIVITY_MAINTENANCE_INTERVAL_HOURS * 60 * 60 * 1000;
const execute = vi.fn();
const database = { transaction: vi.fn(async (run) => run({ execute })) } as unknown as Parameters<
  typeof cleanupActivity
>[0];
describe("activity maintenance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetActivityMaintenanceThrottle();
    vi.unstubAllEnvs();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  it("bounds statements and skips a contended independent lock", async () => {
    execute
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ locked: false }]);
    await cleanupActivity(database);
    expect(execute).toHaveBeenCalledTimes(3);
    const lockQuery = new PgDialect().sqlToQuery(execute.mock.calls[2][0]);
    expect(lockQuery.sql).toContain("hashtextextended(current_schema() || ':' || $1, 0)");
    expect(lockQuery.params).toEqual([ACTIVITY_MAINTENANCE_LOCK]);
  });
  it("runs one bounded deletion pass after obtaining its lock", async () => {
    execute
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ locked: true }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    await cleanupActivity(database);
    expect(execute).toHaveBeenCalledTimes(5);
  });
  it("also deletes expired consumed sign-in challenges, a bounded batch, by the pass's own clock", async () => {
    execute
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ locked: true }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    const now = new Date("2026-12-10T12:00:00.000Z");
    await cleanupActivity(database, now);
    const query = new PgDialect().sqlToQuery(execute.mock.calls[4][0]);
    expect(query.sql).toContain("delete from consumed_mfa_challenges");
    expect(query.sql).toContain("expires_at < $1::timestamptz");
    expect(query.sql).toContain("limit 500 for update skip locked");
    expect(query.params).toEqual([now.toISOString()]);
  });
  it("skips the challenge cleanup when another pass holds the lock", async () => {
    execute
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ locked: false }]);
    await cleanupActivity(database);
    expect(execute).toHaveBeenCalledTimes(3);
  });
  it("catches cleanup failures", async () => {
    execute.mockRejectedValueOnce(new Error("private"));
    await expect(cleanupActivity(database)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith("[activity-maintenance] cleanup failed (Error)");
  });
  it("schedules a pass and catches scheduler failures", async () => {
    scheduleActivityMaintenance(0);
    expect(after).toHaveBeenCalledOnce();
    await after.mock.calls[0][0]();
    // The same pass retries file deletions left over from a crash or a storage failure.
    expect(drainPendingFileDeletions).toHaveBeenCalledOnce();
    // And it deletes replay records past their retention.
    expect(purgeExpiredIdempotencyKeys).toHaveBeenCalledOnce();
    // And it deletes route rows past the reuse window, after the replay sweep.
    expect(purgeExpiredRouteCache).toHaveBeenCalledOnce();
    expect(purgeExpiredRouteCache.mock.invocationCallOrder[0]).toBeGreaterThan(
      purgeExpiredIdempotencyKeys.mock.invocationCallOrder[0]
    );
    expect(drainPendingFileDeletions.mock.invocationCallOrder[0]).toBeGreaterThan(
      purgeExpiredRouteCache.mock.invocationCallOrder[0]
    );
    after.mockImplementationOnce(() => {
      throw new Error("private");
    });
    expect(() => scheduleActivityMaintenance(INTERVAL_MS)).not.toThrow();
  });
  it("schedules at most one pass per interval", () => {
    scheduleActivityMaintenance(1_000);
    scheduleActivityMaintenance(1_000 + INTERVAL_MS - 1);
    expect(after).toHaveBeenCalledOnce();
    scheduleActivityMaintenance(1_000 + INTERVAL_MS);
    expect(after).toHaveBeenCalledTimes(2);
  });
  it("retries on the next render when scheduling failed", () => {
    after.mockImplementationOnce(() => {
      throw new Error("private");
    });
    scheduleActivityMaintenance(0);
    scheduleActivityMaintenance(1);
    expect(after).toHaveBeenCalledTimes(2);
  });
  it("runs every render when the interval is set to zero", () => {
    vi.stubEnv("ACTIVITY_MAINTENANCE_INTERVAL_HOURS", "0");
    scheduleActivityMaintenance(0);
    scheduleActivityMaintenance(0);
    expect(after).toHaveBeenCalledTimes(2);
  });
  it("defaults to twelve hours", () => {
    expect(ACTIVITY_MAINTENANCE_INTERVAL_HOURS).toBe(12);
  });
  it("accepts a fractional-hour override", () => {
    vi.stubEnv("ACTIVITY_MAINTENANCE_INTERVAL_HOURS", "0.5");
    scheduleActivityMaintenance(0);
    scheduleActivityMaintenance(30 * 60 * 1000 - 1);
    expect(after).toHaveBeenCalledOnce();
    scheduleActivityMaintenance(30 * 60 * 1000);
    expect(after).toHaveBeenCalledTimes(2);
  });
  it("ignores an invalid interval override", () => {
    vi.stubEnv("ACTIVITY_MAINTENANCE_INTERVAL_HOURS", "soon");
    scheduleActivityMaintenance(0);
    scheduleActivityMaintenance(1);
    expect(after).toHaveBeenCalledOnce();
  });
  it("contains non-Error failures without logging their values", async () => {
    execute.mockRejectedValueOnce("private");
    await cleanupActivity(database);
    expect(console.error).toHaveBeenCalledWith("[activity-maintenance] cleanup failed (UnknownError)");
  });
});
