// @vitest-environment node
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cookies, headers } from "next/headers";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  signOut: vi.fn(),
  readMfaPolicy: vi.fn(),
  selectWhere: vi.fn(),
  insertValues: vi.fn(),
  updateSet: vi.fn(),
  updateWhere: vi.fn(),
  deleteWhere: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: mocks.auth, signOut: mocks.signOut }));
vi.mock("./mfa-policy", () => ({ readMfaPolicy: mocks.readMfaPolicy }));
vi.mock("@/db", () => ({
  db: {
    select: () => ({ from: () => ({ innerJoin: () => ({ where: mocks.selectWhere }) }) }),
    insert: () => ({ values: mocks.insertValues }),
    update: (table: unknown) => ({
      set: (values: unknown) => {
        mocks.updateSet(table, values);
        return { where: mocks.updateWhere };
      },
    }),
    delete: () => ({ where: mocks.deleteWhere }),
  },
}));

import { trustedDevices, userSessions } from "@/db/schema";
import {
  abandonBrowserSession,
  endBrowserSession,
  endDatabaseSession,
  resolveSession,
  resolveSessionUser,
  startAppSession,
  startSession,
} from "./db-session";

const NOW = new Date("2026-03-01T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const at = (offset: number) => new Date(NOW.getTime() + offset);
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "session-1",
    userId: "user-1",
    deviceId: "device-1",
    sessionVersion: 2,
    userSessionVersion: 2,
    keepSignedIn: true,
    mfaEnrollmentRequired: false,
    lastUsedAt: at(-10 * 60 * 1000),
    expiresAt: at(DAY),
    ...overrides,
  };
}

function cookieJar(values: Record<string, string> = {}) {
  const jar = {
    get: vi.fn((name: string) => (name in values ? { name, value: values[name] } : undefined)),
    getAll: vi.fn(() => Object.entries(values).map(([name, value]) => ({ name, value }))),
    set: vi.fn(),
    delete: vi.fn(),
  };
  vi.mocked(cookies).mockResolvedValue(jar as never);
  return jar;
}

const USER = { id: "user-1", name: "Alice", sessionVersion: 2, deviceId: "device-1", keepSignedIn: true };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.selectWhere.mockResolvedValue([row()]);
  mocks.insertValues.mockResolvedValue(undefined);
  mocks.updateWhere.mockResolvedValue(undefined);
  mocks.deleteWhere.mockResolvedValue(undefined);
  mocks.signOut.mockResolvedValue(undefined);
  vi.mocked(headers).mockResolvedValue(new Headers());
  cookieJar();
});

describe("startSession", () => {
  it("stores only the SHA-256 of a 32-byte token and puts the token in an httpOnly cookie", async () => {
    const jar = cookieJar();
    await startSession(USER, "web", new Headers({ "user-agent": "Mozilla/5.0 (Windows) Firefox/131.0" }), NOW);
    const [name, token, options] = jar.set.mock.calls[0];
    expect(name).toBe("arrivo_session");
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(options).toEqual({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: false,
      maxAge: 400 * 24 * 60 * 60,
    });
    const stored = mocks.insertValues.mock.calls[0][0];
    expect(stored).toEqual({
      userId: "user-1",
      deviceId: "device-1",
      client: "web",
      label: "Firefox on Windows",
      tokenHash: sha256(token),
      sessionVersion: 2,
      keepSignedIn: true,
      mfaEnrollmentRequired: false,
      createdAt: NOW,
      lastUsedAt: NOW,
      expiresAt: at(30 * DAY),
    });
    expect(JSON.stringify(stored)).not.toContain(token);
  });

  it("gives an unticked sign-in 12 hours, for the row and the cookie, and records forced enrollment", async () => {
    const jar = cookieJar();
    await startSession({ ...USER, keepSignedIn: false, mfaEnrollmentRequired: true }, "web", new Headers(), NOW);
    expect(mocks.insertValues.mock.calls[0][0]).toMatchObject({
      keepSignedIn: false,
      mfaEnrollmentRequired: true,
      expiresAt: at(12 * HOUR),
    });
    expect(jar.set.mock.calls[0][2]).toMatchObject({ maxAge: 12 * 60 * 60 });
  });

  it("marks the cookie secure behind an HTTPS proxy", async () => {
    const jar = cookieJar();
    await startSession(USER, "web", new Headers({ "x-forwarded-proto": "https" }), NOW);
    expect(jar.set.mock.calls[0][2]).toMatchObject({ secure: true });
  });

  it("expires every Auth.js session cookie the browser holds, plain, __Secure- and chunked", async () => {
    const jar = cookieJar({
      "authjs.session-token": "a",
      "authjs.session-token.1": "b",
      "__Secure-authjs.session-token": "c",
      "__Secure-authjs.session-token.0": "d",
      "authjs.csrf-token": "e",
      arrivo_device: "f",
    });
    await startSession(USER, "web", new Headers(), NOW);
    const expired = jar.set.mock.calls.filter((call) => call[1] === "");
    expect(expired.map((call) => call[0])).toEqual([
      "authjs.session-token",
      "authjs.session-token.1",
      "__Secure-authjs.session-token",
      "__Secure-authjs.session-token.0",
    ]);
    for (const [name, , options] of expired) {
      // A browser ignores a __Secure- Set-Cookie without the Secure attribute.
      expect(options).toMatchObject({ maxAge: 0, path: "/", secure: name.startsWith("__Secure-") });
    }
  });

  it("deletes the session the browser already held before issuing a new one", async () => {
    cookieJar({ arrivo_session: "old-token" });
    await startSession(USER, "web", new Headers(), NOW);
    expect(mocks.deleteWhere).toHaveBeenCalledTimes(1);
    expect(mocks.deleteWhere.mock.invocationCallOrder[0]).toBeLessThan(mocks.insertValues.mock.invocationCallOrder[0]);
  });

  it("sets no cookie when the row cannot be stored", async () => {
    const jar = cookieJar();
    mocks.insertValues.mockRejectedValue(new Error("db down"));
    await expect(startSession(USER, "web", new Headers(), NOW)).rejects.toThrow("db down");
    expect(jar.set).not.toHaveBeenCalled();
  });
});

describe("startAppSession", () => {
  it("stores the supplied label under client app and returns the only copy of the token", async () => {
    const jar = cookieJar();
    const token = await startAppSession(USER, "Pixel 9", NOW);
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(mocks.insertValues.mock.calls[0][0]).toEqual({
      userId: "user-1",
      deviceId: "device-1",
      client: "app",
      label: "Pixel 9",
      tokenHash: sha256(token),
      sessionVersion: 2,
      keepSignedIn: true,
      mfaEnrollmentRequired: false,
      createdAt: NOW,
      lastUsedAt: NOW,
      expiresAt: at(30 * DAY),
    });
    expect(jar.set).not.toHaveBeenCalled();
    expect(mocks.deleteWhere).not.toHaveBeenCalled();
  });

  it("gives an unticked sign-in 12 hours and records forced enrollment", async () => {
    await startAppSession({ ...USER, keepSignedIn: false, mfaEnrollmentRequired: true }, "Pixel 9", NOW);
    expect(mocks.insertValues.mock.calls[0][0]).toMatchObject({
      keepSignedIn: false,
      mfaEnrollmentRequired: true,
      expiresAt: at(12 * HOUR),
    });
  });

  it("returns no token when the row cannot be stored", async () => {
    mocks.insertValues.mockRejectedValue(new Error("db down"));
    await expect(startAppSession(USER, "Pixel 9", NOW)).rejects.toThrow("db down");
  });
});

describe("resolveSession", () => {
  it("returns the account and session version of a live session", async () => {
    await expect(resolveSession("token", NOW)).resolves.toEqual({ id: "user-1", sessionVersion: 2 });
    expect(mocks.readMfaPolicy).not.toHaveBeenCalled();
  });

  it.each([
    ["an unknown token", []],
    ["an expired session", [row({ expiresAt: at(-1) })]],
    ["a session expiring this instant", [row({ expiresAt: NOW })]],
    ["a session from before a version bump", [row({ userSessionVersion: 3 })]],
  ])("refuses %s without writing to it", async (_label, rows) => {
    mocks.selectWhere.mockResolvedValue(rows);
    await expect(resolveSession("token", NOW)).resolves.toBeNull();
    expect(mocks.updateSet).not.toHaveBeenCalled();
  });

  it("fails closed when the session cannot be read", async () => {
    mocks.selectWhere.mockRejectedValue(new Error("db down"));
    await expect(resolveSession("token", NOW)).resolves.toBeNull();
  });

  it("slides a kept session and its browser once an hour has passed since the last write", async () => {
    mocks.selectWhere.mockResolvedValue([row({ lastUsedAt: at(-HOUR) })]);
    await resolveSession("token", NOW);
    expect(mocks.updateSet.mock.calls).toEqual([
      [userSessions, { lastUsedAt: NOW, expiresAt: at(30 * DAY) }],
      [trustedDevices, { lastUsedAt: NOW }],
    ]);
  });

  it("writes nothing within the hour", async () => {
    mocks.selectWhere.mockResolvedValue([row({ lastUsedAt: at(-HOUR + 1) })]);
    await resolveSession("token", NOW);
    expect(mocks.updateSet).not.toHaveBeenCalled();
  });

  it("never slides an unticked session, however long it has been used", async () => {
    const signedIn = at(-11 * HOUR);
    mocks.selectWhere.mockResolvedValue([
      row({ keepSignedIn: false, lastUsedAt: signedIn, expiresAt: new Date(signedIn.getTime() + 12 * HOUR) }),
    ]);
    await expect(resolveSession("token", NOW)).resolves.toMatchObject({ id: "user-1" });
    expect(mocks.updateSet).not.toHaveBeenCalled();
    await expect(resolveSession("token", at(HOUR))).resolves.toBeNull();
  });

  it("stays signed in when only the sliding write fails", async () => {
    mocks.selectWhere.mockResolvedValue([row({ lastUsedAt: at(-2 * HOUR) })]);
    mocks.updateWhere.mockRejectedValue(new Error("db down"));
    await expect(resolveSession("token", NOW)).resolves.toMatchObject({ id: "user-1" });
  });

  describe("a session that owed MFA enrollment at sign-in", () => {
    beforeEach(() => mocks.selectWhere.mockResolvedValue([row({ mfaEnrollmentRequired: true })]));

    it.each([true, false])("follows the current policy (required: %s)", async (required) => {
      mocks.readMfaPolicy.mockResolvedValue({ required, enrolled: false, sessionVersion: 2 });
      await expect(resolveSession("token", NOW)).resolves.toEqual({
        id: "user-1",
        sessionVersion: 2,
        mfaEnrollmentRequired: required,
      });
    });

    it.each([
      ["has since enrolled", { required: true, enrolled: true, sessionVersion: 2 }],
      ["has a newer version", { required: true, enrolled: false, sessionVersion: 3 }],
    ])("ends when the account %s", async (_label, policy) => {
      mocks.readMfaPolicy.mockResolvedValue(policy);
      await expect(resolveSession("token", NOW)).resolves.toBeNull();
    });

    it("fails closed when the policy cannot be read", async () => {
      mocks.readMfaPolicy.mockRejectedValue(new Error("unavailable"));
      await expect(resolveSession("token", NOW)).resolves.toBeNull();
    });
  });
});

describe("resolveSessionUser", () => {
  beforeEach(() => {
    mocks.auth.mockResolvedValue({ user: { id: "jwt-user" } });
    mocks.selectWhere.mockResolvedValue([row({ expiresAt: new Date(Date.now() + DAY), lastUsedAt: new Date() })]);
  });

  it("prefers the database cookie over an Auth.js session", async () => {
    cookieJar({ arrivo_session: "token" });
    await expect(resolveSessionUser()).resolves.toMatchObject({ id: "user-1" });
    expect(mocks.auth).not.toHaveBeenCalled();
  });

  it("does not fall back to Auth.js when the database cookie is dead", async () => {
    cookieJar({ arrivo_session: "token" });
    mocks.selectWhere.mockResolvedValue([]);
    await expect(resolveSessionUser()).resolves.toBeNull();
    expect(mocks.auth).not.toHaveBeenCalled();
  });

  it.each([[{}], [{ arrivo_session: "" }]] as Record<string, string>[][])(
    "reads the Auth.js session with no database cookie %j",
    async (values) => {
      cookieJar(values);
      await expect(resolveSessionUser()).resolves.toEqual({ id: "jwt-user" });
    }
  );

  it("resolves a bearer token without reading cookies or Auth.js", async () => {
    vi.mocked(headers).mockResolvedValue(new Headers({ authorization: "Bearer app-token" }));
    const jar = cookieJar();
    await expect(resolveSessionUser()).resolves.toMatchObject({ id: "user-1" });
    expect(mocks.selectWhere).toHaveBeenCalledTimes(1);
    expect(jar.get).not.toHaveBeenCalled();
    expect(mocks.auth).not.toHaveBeenCalled();
  });

  it("does not fall back to a cookie or Auth.js when the bearer token is dead", async () => {
    vi.mocked(headers).mockResolvedValue(new Headers({ authorization: "Bearer app-token" }));
    cookieJar({ arrivo_session: "token" });
    mocks.selectWhere.mockResolvedValue([]);
    await expect(resolveSessionUser()).resolves.toBeNull();
    expect(mocks.auth).not.toHaveBeenCalled();
  });

  it("ignores an Authorization header that is not a bearer token", async () => {
    vi.mocked(headers).mockResolvedValue(new Headers({ authorization: "Basic abc" }));
    cookieJar({ arrivo_session: "token" });
    await expect(resolveSessionUser()).resolves.toMatchObject({ id: "user-1" });
  });

  it("is signed out with neither", async () => {
    mocks.auth.mockResolvedValue(null);
    await expect(resolveSessionUser()).resolves.toBeNull();
  });
});

describe("endDatabaseSession", () => {
  it("deletes the row and expires the cookie", async () => {
    const jar = cookieJar({ arrivo_session: "token" });
    vi.mocked(headers).mockResolvedValue(new Headers({ "x-forwarded-proto": "https" }));
    await endDatabaseSession();
    expect(mocks.deleteWhere).toHaveBeenCalledTimes(1);
    expect(jar.set).toHaveBeenCalledWith("arrivo_session", "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: true,
      maxAge: 0,
    });
  });

  it("does nothing without a database cookie", async () => {
    const jar = cookieJar();
    await endDatabaseSession();
    expect(mocks.deleteWhere).not.toHaveBeenCalled();
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("deletes a bearer session's row and touches no cookie", async () => {
    vi.mocked(headers).mockResolvedValue(new Headers({ authorization: "Bearer app-token" }));
    const jar = cookieJar({ arrivo_session: "token" });
    await endDatabaseSession();
    expect(mocks.deleteWhere).toHaveBeenCalledTimes(1);
    expect(jar.get).not.toHaveBeenCalled();
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("reports failure when a bearer session's row cannot be deleted", async () => {
    vi.mocked(headers).mockResolvedValue(new Headers({ authorization: "Bearer app-token" }));
    mocks.deleteWhere.mockRejectedValue(new Error("db down"));
    await expect(endDatabaseSession()).rejects.toThrow("db down");
  });

  it("keeps the cookie and reports failure when the row cannot be deleted", async () => {
    const jar = cookieJar({ arrivo_session: "token" });
    mocks.deleteWhere.mockRejectedValue(new Error("db down"));
    await expect(endDatabaseSession()).rejects.toThrow("db down");
    expect(jar.set).not.toHaveBeenCalled();
  });
});

describe("endBrowserSession", () => {
  it("deletes the row, expires the cookie, then ends any Auth.js session without redirecting", async () => {
    const jar = cookieJar({ arrivo_session: "token" });
    await endBrowserSession();
    expect(jar.set).toHaveBeenCalledWith("arrivo_session", "", expect.objectContaining({ maxAge: 0 }));
    expect(mocks.signOut).toHaveBeenCalledExactlyOnceWith({ redirect: false });
    expect(mocks.deleteWhere.mock.invocationCallOrder[0]).toBeLessThan(jar.set.mock.invocationCallOrder[0]);
    expect(jar.set.mock.invocationCallOrder[0]).toBeLessThan(mocks.signOut.mock.invocationCallOrder[0]);
  });

  it("ends a bearer session without Auth.js or cookies", async () => {
    vi.mocked(headers).mockResolvedValue(new Headers({ authorization: "Bearer app-token" }));
    const jar = cookieJar();
    await endBrowserSession();
    expect(mocks.deleteWhere).toHaveBeenCalledTimes(1);
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("ends an Auth.js-only session", async () => {
    await endBrowserSession();
    expect(mocks.deleteWhere).not.toHaveBeenCalled();
    expect(mocks.signOut).toHaveBeenCalledExactlyOnceWith({ redirect: false });
  });

  it("leaves the browser signed in when the row cannot be deleted", async () => {
    const jar = cookieJar({ arrivo_session: "token" });
    mocks.deleteWhere.mockRejectedValue(new Error("db down"));
    await expect(endBrowserSession()).rejects.toThrow("db down");
    expect(jar.set).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it("reports an Auth.js sign-out failure", async () => {
    mocks.signOut.mockRejectedValue(new Error("auth down"));
    await expect(endBrowserSession()).rejects.toThrow("auth down");
  });
});

describe("abandonBrowserSession", () => {
  it("expires the database and every Auth.js session cookie without touching the database or Auth.js", async () => {
    const jar = cookieJar({
      arrivo_session: "token",
      "authjs.session-token": "a",
      "__Secure-authjs.session-token.0": "b",
      "authjs.csrf-token": "c",
      arrivo_device: "d",
    });
    vi.mocked(headers).mockResolvedValue(new Headers({ "x-forwarded-proto": "https" }));
    await abandonBrowserSession();
    expect(jar.set.mock.calls.map(([name, value]) => [name, value])).toEqual([
      ["arrivo_session", ""],
      ["authjs.session-token", ""],
      ["__Secure-authjs.session-token.0", ""],
    ]);
    expect(jar.set.mock.calls.map((call) => [call[2].maxAge, call[2].secure])).toEqual([
      [0, true],
      [0, false],
      [0, true],
    ]);
    expect(mocks.deleteWhere).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it("sets no cookie for a bearer request", async () => {
    vi.mocked(headers).mockResolvedValue(new Headers({ authorization: "Bearer app-token" }));
    const jar = cookieJar({ arrivo_session: "token" });
    await abandonBrowserSession();
    expect(jar.set).not.toHaveBeenCalled();
  });
});
