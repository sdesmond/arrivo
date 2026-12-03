import { beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityEventType, DEFAULT_PASSWORD_POLICY, SignInNotice } from "@/data/types";

const mocks = vi.hoisted(() => {
  const selectWhere = vi.fn();
  const returning = vi.fn();
  const set = vi.fn();
  const execute = vi.fn();
  return {
    transaction: {
      id: "transaction",
      select: () => ({ from: () => ({ where: selectWhere }) }),
      update: () => ({ set: (values: unknown) => (set(values), { where: () => ({ returning }) }) }),
      execute,
    },
    selectWhere,
    returning,
    set,
    execute,
    lockCurrentSecurityVersion: vi.fn(),
    bumpSessionVersion: vi.fn(),
    endApiSession: vi.fn(),
    forgetTrustedDevice: vi.fn(),
    checkThrottle: vi.fn(),
    recordFailure: vi.fn(),
    clearFailures: vi.fn(),
    readPasswordPolicy: vi.fn(),
    recordActivity: vi.fn(),
    hash: vi.fn(),
    compare: vi.fn(),
  };
});
vi.mock("bcryptjs", () => ({ default: { hash: mocks.hash, compare: mocks.compare } }));
vi.mock("@/lib/auth-throttle", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth-throttle")>()),
  checkThrottle: mocks.checkThrottle,
  recordFailure: mocks.recordFailure,
  clearFailures: mocks.clearFailures,
}));
vi.mock("@/lib/password-policy-store", () => ({ readPasswordPolicy: mocks.readPasswordPolicy }));
vi.mock("@/lib/activity", () => ({ recordActivity: mocks.recordActivity }));
vi.mock("@/db", () => ({
  db: { transaction: (callback: (transaction: unknown) => unknown) => callback(mocks.transaction) },
}));
vi.mock("@/lib/session-version", () => ({
  lockCurrentSecurityVersion: mocks.lockCurrentSecurityVersion,
  bumpSessionVersion: mocks.bumpSessionVersion,
}));
vi.mock("@/lib/api/session", () => ({ endApiSession: mocks.endApiSession }));
vi.mock("@/lib/trusted-devices", () => ({
  DEVICE_COOKIE: "arrivo_device",
  forgetTrustedDevice: mocks.forgetTrustedDevice,
}));
import { cookies } from "next/headers";
import { db } from "@/db";
import { changePassword, removeTrustedDevice, signOutEverywhere } from "./account-security";

const ENDED = { signedOut: true, redirectTo: `/sign-in?notice=${SignInNotice.SignedOutEverywhere}` };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.lockCurrentSecurityVersion.mockResolvedValue(true);
  mocks.endApiSession.mockResolvedValue(ENDED);
});

it("bumps the session version under the lock, then ends this session", async () => {
  await expect(signOutEverywhere({ userId: "user-1", sessionVersion: 2 })).resolves.toEqual(ENDED);
  expect(mocks.lockCurrentSecurityVersion).toHaveBeenCalledWith(mocks.transaction, "user-1", 2);
  expect(mocks.bumpSessionVersion).toHaveBeenCalledExactlyOnceWith("user-1", mocks.transaction);
  expect(mocks.endApiSession).toHaveBeenCalledExactlyOnceWith(ENDED.redirectTo);
});

it("answers 401 and changes nothing when the session was revoked after authentication", async () => {
  mocks.lockCurrentSecurityVersion.mockResolvedValue(false);
  await expect(signOutEverywhere({ userId: "user-1", sessionVersion: 1 })).rejects.toMatchObject({
    status: 401,
    code: "unauthenticated",
  });
  expect(mocks.bumpSessionVersion).not.toHaveBeenCalled();
  expect(mocks.endApiSession).not.toHaveBeenCalled();
});

it("refuses an actor without a session version", async () => {
  mocks.lockCurrentSecurityVersion.mockImplementation(async (_t, _u, version) => version !== undefined);
  await expect(signOutEverywhere({ userId: "user-1" })).rejects.toMatchObject({ status: 401 });
  expect(mocks.lockCurrentSecurityVersion).toHaveBeenCalledWith(mocks.transaction, "user-1", undefined);
  expect(mocks.bumpSessionVersion).not.toHaveBeenCalled();
});

describe("removeTrustedDevice", () => {
  const actor = { userId: "user-1", sessionVersion: 2 };
  const SIGNED_OUT = { signedOut: true, redirectTo: "/sign-in" };

  function mockCookieJar(token?: string) {
    const jar = { get: vi.fn(() => (token ? { value: token } : undefined)), delete: vi.fn(), set: vi.fn() };
    vi.mocked(cookies).mockResolvedValue(jar as never);
    return jar;
  }

  it("removes another browser under the lock and leaves this session alone", async () => {
    const jar = mockCookieJar("this-token");
    mocks.forgetTrustedDevice.mockResolvedValue({ wasCurrent: false });
    await expect(removeTrustedDevice(actor, "device-2")).resolves.toBeNull();
    expect(mocks.lockCurrentSecurityVersion).toHaveBeenCalledWith(mocks.transaction, "user-1", 2);
    expect(mocks.forgetTrustedDevice).toHaveBeenCalledExactlyOnceWith(
      "user-1",
      "device-2",
      "this-token",
      mocks.transaction
    );
    expect(jar.delete).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it("expires the device cookie and ends the session when this browser removes itself", async () => {
    const jar = mockCookieJar("this-token");
    mocks.forgetTrustedDevice.mockResolvedValue({ wasCurrent: true });
    mocks.endApiSession.mockResolvedValue(SIGNED_OUT);
    await expect(removeTrustedDevice(actor, "device-1")).resolves.toEqual(SIGNED_OUT);
    expect(jar.delete).toHaveBeenCalledExactlyOnceWith("arrivo_device");
    expect(mocks.endApiSession).toHaveBeenCalledExactlyOnceWith("/sign-in");
  });

  it("answers null for an unknown or foreign id, since the delete is scoped to the actor", async () => {
    mockCookieJar();
    mocks.forgetTrustedDevice.mockResolvedValue({ wasCurrent: false });
    await expect(removeTrustedDevice(actor, "someone-elses")).resolves.toBeNull();
    expect(mocks.forgetTrustedDevice).toHaveBeenCalledWith("user-1", "someone-elses", undefined, mocks.transaction);
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it("answers 401 and deletes nothing when the session was revoked after authentication", async () => {
    const jar = mockCookieJar("this-token");
    mocks.lockCurrentSecurityVersion.mockResolvedValue(false);
    await expect(removeTrustedDevice(actor, "device-1")).rejects.toMatchObject({
      status: 401,
      code: "unauthenticated",
    });
    expect(mocks.forgetTrustedDevice).not.toHaveBeenCalled();
    expect(jar.delete).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it("keeps the cookie and session when the commit fails", async () => {
    const jar = mockCookieJar("this-token");
    mocks.forgetTrustedDevice.mockResolvedValue({ wasCurrent: true });
    const failing = vi.spyOn(db, "transaction").mockImplementationOnce((async (
      callback: (transaction: unknown) => Promise<unknown>
    ) => {
      await callback(mocks.transaction);
      throw new Error("commit failed");
    }) as never);
    await expect(removeTrustedDevice(actor, "device-1")).rejects.toThrow("commit failed");
    expect(jar.delete).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
    failing.mockRestore();
  });
});

describe("changePassword", () => {
  const actor = { userId: "user-1", sessionVersion: 2 };
  const input = { currentPassword: "old-password", newPassword: "new-password" };
  const PASSWORD_ENDED = { signedOut: true, redirectTo: `/sign-in?notice=${SignInNotice.PasswordChanged}` };

  beforeEach(() => {
    mocks.checkThrottle.mockResolvedValue({ locked: false });
    mocks.readPasswordPolicy.mockResolvedValue(DEFAULT_PASSWORD_POLICY);
    mocks.hash.mockResolvedValue("new-hash");
    mocks.compare.mockResolvedValue(true);
    mocks.selectWhere.mockResolvedValue([{ passwordHash: "old-hash" }]);
    mocks.returning.mockResolvedValue([{ username: "alice" }]);
    mocks.execute.mockResolvedValue([]);
    mocks.endApiSession.mockResolvedValue(PASSWORD_ENDED);
  });

  it("answers 429 locked_out with the retry delay and touches nothing while the throttle is locked", async () => {
    mocks.checkThrottle.mockResolvedValue({ locked: true, retryAfterSeconds: 900 });
    await expect(changePassword(actor, input)).rejects.toMatchObject({
      retryAfterSeconds: 900,
      message: "Too many attempts. Try again in 15 minutes.",
    });
    expect(mocks.checkThrottle).toHaveBeenCalledWith([expect.objectContaining({ key: "pwchange:user-1" })]);
    expect(mocks.readPasswordPolicy).not.toHaveBeenCalled();
    expect(mocks.hash).not.toHaveBeenCalled();
    expect(mocks.compare).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("answers 503 password_policy_unavailable and hashes and writes nothing when the rules cannot be read", async () => {
    mocks.readPasswordPolicy.mockRejectedValue(new Error("db down"));
    await expect(changePassword(actor, input)).rejects.toMatchObject({
      status: 503,
      code: "password_policy_unavailable",
      message: expect.stringMatching(/unavailable/i),
    });
    expect(mocks.hash).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.recordFailure).not.toHaveBeenCalled();
  });

  it("answers 422 on newPassword with the current rules, without hashing or recording a failure", async () => {
    await expect(changePassword(actor, { ...input, newPassword: "x".repeat(7) })).rejects.toMatchObject({
      status: 422,
      code: "validation_failed",
      message: "Password must be 8 to 20 characters.",
      fields: { newPassword: ["Password must be 8 to 20 characters."] },
      policy: DEFAULT_PASSWORD_POLICY,
    });
    expect(mocks.hash).not.toHaveBeenCalled();
    expect(mocks.recordFailure).not.toHaveBeenCalled();
  });

  it("refuses a password past bcrypt's byte capacity and never hashes it", async () => {
    await expect(changePassword(actor, { ...input, newPassword: "😀".repeat(19) })).rejects.toMatchObject({
      status: 422,
      message: expect.stringMatching(/72 bytes/),
      fields: { newPassword: [expect.stringMatching(/72 bytes/)] },
    });
    expect(mocks.hash).not.toHaveBeenCalled();
  });

  it("validates against the rules read for this request", async () => {
    const strict = { ...DEFAULT_PASSWORD_POLICY, minNumbers: 2 };
    mocks.readPasswordPolicy.mockResolvedValue(strict);
    await expect(changePassword(actor, { ...input, newPassword: "no-numbers-here" })).rejects.toMatchObject({
      policy: strict,
    });
    await expect(changePassword(actor, { ...input, newPassword: "has-two-nums-12" })).resolves.toEqual(PASSWORD_ENDED);
    expect(mocks.readPasswordPolicy).toHaveBeenCalledTimes(2);
  });

  it("answers 422 on currentPassword and records a failure when the current password is wrong", async () => {
    mocks.compare.mockResolvedValue(false);
    await expect(changePassword(actor, input)).rejects.toMatchObject({
      status: 422,
      code: "validation_failed",
      message: "Current password is incorrect.",
      fields: { currentPassword: ["Current password is incorrect."] },
    });
    expect(mocks.recordFailure).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ key: "pwchange:user-1" })]);
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.recordActivity).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it("answers 422 on currentPassword without recording a failure when the account has no password", async () => {
    mocks.selectWhere.mockResolvedValue([{ passwordHash: null }]);
    await expect(changePassword(actor, input)).rejects.toMatchObject({
      status: 422,
      fields: { currentPassword: ["No password set on this account."] },
    });
    expect(mocks.compare).not.toHaveBeenCalled();
    expect(mocks.recordFailure).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("answers 401 without recording a failure or writing when the session was revoked after authentication", async () => {
    mocks.lockCurrentSecurityVersion.mockResolvedValue(false);
    await expect(changePassword(actor, input)).rejects.toMatchObject({ status: 401, code: "unauthenticated" });
    expect(mocks.lockCurrentSecurityVersion).toHaveBeenCalledWith(mocks.transaction, "user-1", 2);
    expect(mocks.recordFailure).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it("hashes outside the transaction with the shared cost and the password exactly as typed", async () => {
    const callOrder: string[] = [];
    mocks.hash.mockImplementation(async () => (callOrder.push("hash"), "new-hash"));
    mocks.lockCurrentSecurityVersion.mockImplementation(async () => (callOrder.push("lock"), true));
    await changePassword(actor, { ...input, newPassword: "  padded pass  " });
    expect(mocks.hash).toHaveBeenCalledWith("  padded pass  ", 10);
    expect(callOrder).toEqual(["hash", "lock"]);
  });

  it("updates the hash and revokes sessions, devices and reset links, then records activity before ending the session", async () => {
    await expect(changePassword(actor, input)).resolves.toEqual(PASSWORD_ENDED);
    expect(mocks.set).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ passwordHash: "new-hash", totpPendingSecret: null })
    );
    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(mocks.clearFailures).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ key: "pwchange:user-1" })]);
    expect(mocks.recordActivity).toHaveBeenCalledExactlyOnceWith({
      type: ActivityEventType.PasswordChanged,
      actor: { id: "user-1", username: "alice" },
    });
    expect(JSON.stringify(mocks.recordActivity.mock.calls)).not.toMatch(/hash|new-password/i);
    expect(mocks.endApiSession).toHaveBeenCalledExactlyOnceWith(PASSWORD_ENDED.redirectTo);
    expect(mocks.execute.mock.invocationCallOrder[1]).toBeLessThan(mocks.recordActivity.mock.invocationCallOrder[0]);
    expect(mocks.recordActivity.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.endApiSession.mock.invocationCallOrder[0]
    );
  });

  it("records no logout event for the implied sign-out", async () => {
    await changePassword(actor, input);
    expect(mocks.recordActivity.mock.calls.map(([event]) => event.type)).toEqual(["password_changed"]);
  });

  it("changes nothing and ends no session when the transaction fails", async () => {
    mocks.execute.mockRejectedValueOnce(new Error("db down"));
    await expect(changePassword(actor, input)).rejects.toThrow("db down");
    expect(mocks.clearFailures).not.toHaveBeenCalled();
    expect(mocks.recordActivity).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it("fails and ends no session when the update returns no row to name", async () => {
    mocks.returning.mockResolvedValue([]);
    await expect(changePassword(actor, input)).rejects.toThrow(/disappeared/);
    expect(mocks.recordActivity).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });
});
