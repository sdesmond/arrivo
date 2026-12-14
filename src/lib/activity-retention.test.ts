// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readActivityRetention, saveActivityRetention, isRetentionDays } from "./activity-retention";
import { runWithRequestDeadline } from "./request-deadline";
import { RequestDeadlineError } from "./services/request-deadline-error";

const execute = vi.fn();
const transaction = { execute };
const database = { execute, transaction: vi.fn(async (run) => run(transaction)) } as unknown as Parameters<
  typeof saveActivityRetention
>[0];
const actor = { id: "admin", username: "alice", sessionVersion: 1 };

describe("activity retention", () => {
  beforeEach(() => vi.clearAllMocks());
  it("accepts only the four numeric policies", () => {
    for (const days of [30, 90, 180, 365]) expect(isRetentionDays(days)).toBe(true);
    for (const days of [0, 31, Infinity, "90", null]) expect(isRetentionDays(days)).toBe(false);
  });
  it("rejects invalid input before opening a transaction", async () => {
    expect(await saveActivityRetention(database, actor, 31, 90)).toEqual({ status: "invalid" });
    expect(database.transaction).not.toHaveBeenCalled();
  });
  it("rejects an expired request before taking locks or mutating policy", async () => {
    await expect(runWithRequestDeadline(0, () => saveActivityRetention(database, actor, 30, 90))).rejects.toThrow(
      RequestDeadlineError
    );
    expect(database.transaction).toHaveBeenCalledOnce();
    expect(execute).not.toHaveBeenCalled();
  });
  function locked(days = 90, role = "admin", passwordHash: string | null = "hash") {
    execute
      .mockResolvedValueOnce([{ id: true }])
      .mockResolvedValueOnce([{ id: actor.id }])
      .mockResolvedValueOnce([{ ...actor, role, passwordHash, days }]);
  }
  it("locks app then account before rechecking authority and saving", async () => {
    locked();
    execute.mockResolvedValueOnce([]);
    expect(await saveActivityRetention(database, actor, 30, 90)).toEqual({
      status: "ok",
      days: 30,
      changed: true,
      actor: { id: actor.id, username: actor.username },
    });
    expect(execute).toHaveBeenCalledTimes(4);
  });
  it("refuses stale policy without mutation", async () => {
    locked(180);
    expect(await saveActivityRetention(database, actor, 30, 90)).toEqual({ status: "stale" });
    expect(execute).toHaveBeenCalledTimes(3);
  });
  it.each([
    ["member", "hash"],
    ["admin", null],
  ])("refuses lost or incomplete authority", async (role, passwordHash) => {
    locked(90, role!, passwordHash);
    expect(await saveActivityRetention(database, actor, 30, 90)).toEqual({ status: "forbidden" });
  });
  it.each([
    ["a missing version", undefined],
    ["a version that was bumped", 2],
    ["a version that was reset", 0],
  ])("refuses an actor with %s under the lock and writes nothing", async (_label, sessionVersion) => {
    locked();
    expect(await saveActivityRetention(database, { id: actor.id, sessionVersion }, 30, 90)).toEqual({
      status: "forbidden",
    });
    expect(execute).toHaveBeenCalledTimes(3);
  });
  it("caps each statement at the time left before the first lock", async () => {
    execute.mockResolvedValueOnce([]);
    locked();
    execute.mockResolvedValueOnce([]);
    await runWithRequestDeadline(60_000, () => saveActivityRetention(database, actor, 30, 90));
    expect(JSON.stringify(execute.mock.calls[0][0])).toContain("statement_timeout");
  });
  it("refuses missing app and missing actor", async () => {
    execute.mockResolvedValueOnce([]);
    expect(await saveActivityRetention(database, actor, 30, 90)).toEqual({ status: "app-unavailable" });
    execute.mockResolvedValueOnce([{ id: true }]).mockResolvedValueOnce([]);
    expect(await saveActivityRetention(database, actor, 30, 90)).toEqual({ status: "forbidden" });
  });
  it("returns committed actor without writing a no-op", async () => {
    locked();
    expect(await saveActivityRetention(database, actor, 90, 90)).toEqual({
      status: "ok",
      days: 90,
      changed: false,
      actor: { id: actor.id, username: actor.username },
    });
    expect(execute).toHaveBeenCalledTimes(3);
  });
  it("propagates rollback failures without claiming success", async () => {
    locked();
    execute.mockRejectedValueOnce(new Error("rollback"));
    await expect(saveActivityRetention(database, actor, 30, 90)).rejects.toThrow("rollback");
  });
  it("reads policy, inspection and timestamp from one authorized snapshot", async () => {
    execute.mockResolvedValueOnce([{ days: 90, expired: true, checkedAt: new Date("2026-10-26T12:00:00Z") }]);
    expect(await readActivityRetention(database, actor.id)).toEqual({
      status: "ok",
      days: 90,
      expired: true,
      checkedAt: "2026-10-26T12:00:00.000Z",
    });
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it("returns forbidden for an unauthorized snapshot", async () => {
    execute.mockResolvedValueOnce([]);
    expect(await readActivityRetention(database, actor.id)).toEqual({ status: "forbidden" });
  });
});
