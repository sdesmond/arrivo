// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db, set, where, users, userSessions } = vi.hoisted(() => {
  const where = vi.fn().mockResolvedValue([]);
  const set = vi.fn(() => ({ where }));
  return {
    where,
    set,
    db: {
      update: vi.fn(() => ({ set })),
    },
    users: { id: "users.id", sessionVersion: "users.session_version" },
    userSessions: {
      id: "user_sessions.id",
      userId: "user_sessions.user_id",
      sessionVersion: "user_sessions.session_version",
      expiresAt: "user_sessions.expires_at",
    },
  };
});

vi.mock("@/db", () => ({ db }));
vi.mock("@/db/schema", () => ({
  users,
  userSessions,
}));

import { bumpSessionVersion, lockCurrentSecurityVersion, lockCurrentSession } from "./session-version";

describe("session version", () => {
  beforeEach(() => vi.clearAllMocks());

  it("increments the user's session version in the database", async () => {
    await bumpSessionVersion("user-1");
    expect(db.update).toHaveBeenCalledWith(users);
    expect(set).toHaveBeenCalledWith({ sessionVersion: expect.anything() });
    expect(where).toHaveBeenCalled();
  });

  it("increments through the supplied executor without using the singleton", async () => {
    const transactionWhere = vi.fn().mockResolvedValue([]);
    const transactionSet = vi.fn(() => ({ where: transactionWhere }));
    const transaction = { update: vi.fn(() => ({ set: transactionSet })) };
    await bumpSessionVersion("user-1", transaction as never);
    expect(transaction.update).toHaveBeenCalledWith(users);
    expect(transactionSet).toHaveBeenCalledWith({ sessionVersion: expect.anything() });
    expect(transactionWhere).toHaveBeenCalledOnce();
    expect(db.update).not.toHaveBeenCalled();
  });

  it("locks and rejects a session revoked before a credential write", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([{ sessionVersion: 4 }])
      .mockResolvedValueOnce([{ sessionVersion: 4 }]);
    const transaction = { execute } as never;
    await expect(lockCurrentSecurityVersion(transaction, "user-1", 3)).resolves.toBe(false);
    await expect(lockCurrentSecurityVersion(transaction, "user-1", 4)).resolves.toBe(true);
    expect(execute).toHaveBeenCalledTimes(2);
  });
  it("rejects missing versions and deleted users", async () => {
    const execute = vi.fn().mockResolvedValue([]);
    const transaction = { execute } as never;
    await expect(lockCurrentSecurityVersion(transaction, "user-1", undefined)).resolves.toBe(false);
    expect(execute).not.toHaveBeenCalled();
    await expect(lockCurrentSecurityVersion(transaction, "user-1", 1)).resolves.toBe(false);
  });

  describe("lockCurrentSession", () => {
    const actor = { userId: "user-1", sessionVersion: 4, sessionId: "session-1" };
    const run = (execute: ReturnType<typeof vi.fn>, who: Parameters<typeof lockCurrentSession>[1] = actor) =>
      lockCurrentSession({ execute } as never, who);

    it("locks the account first, then the caller's live row, and accepts", async () => {
      const execute = vi
        .fn()
        .mockResolvedValueOnce([{ sessionVersion: 4 }])
        .mockResolvedValueOnce([{ live: 1 }]);
      await expect(run(execute)).resolves.toBe(true);
      expect(execute).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(execute.mock.calls[0][0])).toContain("users.id");
      expect(JSON.stringify(execute.mock.calls[1][0])).toContain("user_sessions.id");
    });

    it.each([
      ["a missing, foreign, expired or revoked row", []],
      ["a duplicate answer", [{ live: 1 }, { live: 1 }]],
    ])("refuses %s", async (_label, rows) => {
      const execute = vi
        .fn()
        .mockResolvedValueOnce([{ sessionVersion: 4 }])
        .mockResolvedValueOnce(rows);
      await expect(run(execute)).resolves.toBe(false);
    });

    it("refuses without touching the row when the account's version moved on", async () => {
      const execute = vi.fn().mockResolvedValueOnce([{ sessionVersion: 5 }]);
      await expect(run(execute)).resolves.toBe(false);
      expect(execute).toHaveBeenCalledTimes(1);
    });

    it.each([
      ["no session id", { userId: "user-1", sessionVersion: 4 }],
      ["no version", { userId: "user-1", sessionId: "session-1" }],
    ])("fails closed with %s, before any query", async (_label, who) => {
      const execute = vi.fn();
      await expect(run(execute, who)).resolves.toBe(false);
      expect(execute).not.toHaveBeenCalled();
    });
  });
});
