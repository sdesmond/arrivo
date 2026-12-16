// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { cookies, headers } from "next/headers";

const { db, schema } = vi.hoisted(() => ({
  db: { select: vi.fn(), delete: vi.fn() },
  schema: {
    userSessions: {
      id: "us.id",
      userId: "us.user_id",
      label: "us.label",
      client: "us.client",
      tokenHash: "us.token_hash",
      sessionVersion: "us.session_version",
      lastUsedAt: "us.last_used_at",
      expiresAt: "us.expires_at",
    },
    users: { id: "users.id", sessionVersion: "users.session_version" },
  },
}));

vi.mock("@/db", () => ({ db }));
vi.mock("@/db/schema", () => schema);
vi.mock("./db-session", () => ({ hashSessionToken: (token: string) => `hash:${token}` }));

import { currentSessionTokenHash, deleteUserSession, listUserSessions } from "./user-sessions";

const NOW = new Date("2026-10-21T12:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(headers).mockResolvedValue(new Headers() as never);
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never);
});

describe("currentSessionTokenHash", () => {
  it("hashes the bearer token", async () => {
    vi.mocked(headers).mockResolvedValue(new Headers({ authorization: "Bearer app-token" }) as never);
    await expect(currentSessionTokenHash()).resolves.toBe("hash:app-token");
  });

  it("hashes the session cookie without a bearer token", async () => {
    vi.mocked(cookies).mockResolvedValue({ get: () => ({ value: "cookie-token" }) } as never);
    await expect(currentSessionTokenHash()).resolves.toBe("hash:cookie-token");
  });

  it("is undefined without either", async () => {
    await expect(currentSessionTokenHash()).resolves.toBeUndefined();
  });
});

describe("listUserSessions", () => {
  const rows = [
    { id: "s1", label: "Chrome on macOS", client: "web", tokenHash: "hash-1", lastUsedAt: NOW },
    {
      id: "s2",
      label: "Arrivo iPhone",
      client: "app",
      tokenHash: "hash-2",
      lastUsedAt: new Date("2026-10-01T08:00:00Z"),
    },
  ];

  function mockRows() {
    const where = vi.fn<(condition: unknown) => unknown>(() => ({ orderBy: vi.fn().mockResolvedValue(rows) }));
    db.select.mockReturnValueOnce({ from: () => ({ innerJoin: () => ({ where }) }) });
    return where;
  }

  it("lists browsers and apps, marking only the session with the current token hash", async () => {
    const where = mockRows();
    await expect(listUserSessions("user-1", "hash-2", NOW)).resolves.toEqual([
      { id: "s1", label: "Chrome on macOS", client: "web", lastUsedAt: NOW.toISOString(), isCurrent: false },
      { id: "s2", label: "Arrivo iPhone", client: "app", lastUsedAt: "2026-10-01T08:00:00.000Z", isCurrent: true },
    ]);
    const query = new PgDialect().sqlToQuery(where.mock.calls[0][0] as never);
    expect(query.params).toEqual(["us.user_id", "user-1", "us.expires_at", NOW]);
  });

  it("marks nothing current without a token hash", async () => {
    mockRows();
    const sessions = await listUserSessions("user-1", undefined, NOW);
    expect(sessions.every((session) => !session.isCurrent)).toBe(true);
  });
});

describe("deleteUserSession", () => {
  function mockDelete(returned: unknown[]) {
    const where = vi.fn<(condition: unknown) => unknown>(() => ({ returning: vi.fn().mockResolvedValue(returned) }));
    return { where, executor: { delete: vi.fn(() => ({ where })) } };
  }

  it("scopes the delete to the owner and says whether it was the current session", async () => {
    const { where, executor } = mockDelete([{ tokenHash: "hash-1" }]);
    await expect(deleteUserSession("user-1", "s1", "hash-1", executor as never)).resolves.toEqual({ wasCurrent: true });
    expect(executor.delete).toHaveBeenCalledWith(schema.userSessions);
    const query = new PgDialect().sqlToQuery(where.mock.calls[0][0] as never);
    expect(query.sql).toContain(" and ");
    expect(query.params).toEqual(["us.id", "s1", "us.user_id", "user-1"]);
  });

  it("is not current for another token or without one", async () => {
    const other = mockDelete([{ tokenHash: "hash-2" }]);
    await expect(deleteUserSession("user-1", "s2", "hash-1", other.executor as never)).resolves.toEqual({
      wasCurrent: false,
    });
    const none = mockDelete([{ tokenHash: "hash-2" }]);
    await expect(deleteUserSession("user-1", "s2", undefined, none.executor as never)).resolves.toEqual({
      wasCurrent: false,
    });
  });

  it("answers null when nothing matched", async () => {
    const { executor } = mockDelete([]);
    await expect(deleteUserSession("user-1", "missing", "hash-1", executor as never)).resolves.toBeNull();
  });

  it("defaults to the shared client", async () => {
    const where = vi.fn(() => ({ returning: vi.fn().mockResolvedValue([]) }));
    db.delete.mockReturnValue({ where });
    await expect(deleteUserSession("user-1", "s1", undefined)).resolves.toBeNull();
    expect(db.delete).toHaveBeenCalledWith(schema.userSessions);
  });
});
