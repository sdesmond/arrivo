// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
vi.mock("@/db", () => ({ db: {} }));
import {
  ROUTE_CACHE_SWEEP_BATCH,
  ROUTE_CACHE_SWEEP_MAX_BATCHES,
  ROUTE_CACHE_TTL_MS,
  purgeExpiredRoutes,
  type RouteCacheRetentionDatabase,
} from "./route-cache-retention";

const dialect = new PgDialect();
const execute = vi.fn();
const transaction = vi.fn(async (run) => run({ execute }));
const database = { transaction } as unknown as RouteCacheRetentionDatabase;
const now = new Date("2026-11-16T12:00:00.000Z");

/** Each delete statement returns the next batch size; every other statement returns no rows. */
function deleteBatches(...sizes: number[]) {
  execute.mockImplementation(async (query: SQL) =>
    dialect.sqlToQuery(query).sql.includes("delete from")
      ? Array.from({ length: sizes.length > 0 ? sizes.shift()! : ROUTE_CACHE_SWEEP_BATCH }, () => ({ deleted: 1 }))
      : []
  );
}

function statements() {
  return execute.mock.calls.map(([query]) => dialect.sqlToQuery(query as SQL));
}

describe("route cache retention", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    execute.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("reuses a cached route for 24 hours", () => {
    expect(ROUTE_CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000);
  });

  it("deletes only routes past their reuse window and skips rows a writer holds", async () => {
    deleteBatches(2);
    await purgeExpiredRoutes(database, now);
    expect(transaction).toHaveBeenCalledOnce();
    const [timeout, removal] = statements();
    expect(timeout.sql).toContain("statement_timeout");
    expect(removal.sql).toContain("fetched_at <");
    expect(removal.sql).toContain("for update skip locked");
    expect(removal.params).toContain(new Date(now.getTime() - ROUTE_CACHE_TTL_MS).toISOString());
    expect(removal.params).toContain(ROUTE_CACHE_SWEEP_BATCH);
  });

  it("keeps deleting while batches come back full", async () => {
    deleteBatches(ROUTE_CACHE_SWEEP_BATCH, ROUTE_CACHE_SWEEP_BATCH, 3);
    await purgeExpiredRoutes(database, now);
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it("stops after its batch cap so one pass stays bounded", async () => {
    deleteBatches();
    await purgeExpiredRoutes(database, now);
    expect(transaction).toHaveBeenCalledTimes(ROUTE_CACHE_SWEEP_MAX_BATCHES);
  });

  it("contains failures without logging their values", async () => {
    execute.mockRejectedValueOnce(new Error("private"));
    await expect(purgeExpiredRoutes(database, now)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith("[route-cache-retention] sweep failed (Error)");
    execute.mockRejectedValueOnce("private");
    await purgeExpiredRoutes(database, now);
    expect(console.error).toHaveBeenLastCalledWith("[route-cache-retention] sweep failed (UnknownError)");
  });

  it("defaults to the app database and the current time", async () => {
    // The mocked default client has no transaction method, so the call fails inside the guarded pass.
    await expect(purgeExpiredRoutes()).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith("[route-cache-retention] sweep failed (TypeError)");
  });
});
