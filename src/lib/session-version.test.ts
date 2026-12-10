// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db, set, where, users } = vi.hoisted(() => {
  const where = vi.fn().mockResolvedValue([]);
  const set = vi.fn(() => ({ where }));
  return {
    where,
    set,
    db: {
      update: vi.fn(() => ({ set })),
    },
    users: { id: "users.id", sessionVersion: "users.session_version" },
  };
});

vi.mock("@/db", () => ({ db }));
vi.mock("@/db/schema", () => ({
  users,
}));

import { bumpSessionVersion, lockCurrentSecurityVersion } from "./session-version";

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
});
