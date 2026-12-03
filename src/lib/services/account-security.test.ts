import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { Secret, TOTP } from "otpauth";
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
    readMfaPolicy: vi.fn(),
    replaceRecoveryCodes: vi.fn(),
    toDataURL: vi.fn(),
  };
});
vi.mock("bcryptjs", () => ({ default: { hash: mocks.hash, compare: mocks.compare } }));
vi.mock("@/lib/auth-throttle", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth-throttle")>()),
  checkThrottle: mocks.checkThrottle,
  recordFailure: mocks.recordFailure,
  clearFailures: mocks.clearFailures,
}));
vi.mock("@/lib/mfa-policy", () => ({ readMfaPolicy: mocks.readMfaPolicy }));
vi.mock("@/lib/mfa-store", () => ({ replaceRecoveryCodes: mocks.replaceRecoveryCodes }));
vi.mock("qrcode", () => ({ default: { toDataURL: mocks.toDataURL } }));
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
import { decryptField, encryptField, isEncryptedField } from "@/lib/field-encryption";
import {
  changePassword,
  confirmMfaEnrollment,
  removeTrustedDevice,
  signOutEverywhere,
  startMfaEnrollment,
} from "./account-security";

const ENDED = { signedOut: true, redirectTo: `/sign-in?notice=${SignInNotice.SignedOutEverywhere}` };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.lockCurrentSecurityVersion.mockResolvedValue(true);
  mocks.endApiSession.mockResolvedValue(ENDED);
  vi.stubEnv("DATA_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  mocks.readMfaPolicy.mockResolvedValue({ required: false });
  mocks.checkThrottle.mockResolvedValue({ locked: false });
  mocks.replaceRecoveryCodes.mockResolvedValue(["aaaaa-bbbbb"]);
  mocks.toDataURL.mockResolvedValue("data:image/png;base64,QR");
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

const MFA_NEEDS_KEY =
  "Two-factor authentication needs DATA_ENCRYPTION_KEY set on the server. Ask whoever runs this Arrivo install.";
const MFA_ENDED = { signedOut: true, redirectTo: `/sign-in?notice=${SignInNotice.MfaEnabled}` };

describe("startMfaEnrollment", () => {
  const actor = { userId: "user-1", sessionVersion: 2 };

  it("stores an encrypted pending secret under the version lock and returns it with a QR code", async () => {
    mocks.selectWhere.mockResolvedValue([{ mfaEnabledAt: null, username: "alice" }]);
    const result = await startMfaEnrollment(actor);
    expect(mocks.lockCurrentSecurityVersion).toHaveBeenCalledWith(mocks.transaction, "user-1", 2);
    expect(result.qrDataUrl).toBe("data:image/png;base64,QR");
    expect(result.secret).toMatch(/^[A-Z2-7]{32}$/);
    const stored = mocks.set.mock.calls[0][0].totpPendingSecret;
    expect(isEncryptedField(stored)).toBe(true);
    expect(decryptField(stored)).toBe(result.secret);
    expect(mocks.toDataURL.mock.calls[0][0]).toContain("otpauth://totp/Arrivo:alice");
  });

  it("answers 409 and reads nothing without an encryption key", async () => {
    vi.stubEnv("DATA_ENCRYPTION_KEY", "");
    await expect(startMfaEnrollment(actor)).rejects.toMatchObject({ message: MFA_NEEDS_KEY });
    expect(mocks.selectWhere).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("answers 409 when two-factor is already on", async () => {
    mocks.selectWhere.mockResolvedValue([{ mfaEnabledAt: new Date(), username: "alice" }]);
    await expect(startMfaEnrollment(actor)).rejects.toMatchObject({
      message: "Two-factor authentication is already on.",
    });
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("answers 503 when the policy cannot be read", async () => {
    mocks.readMfaPolicy.mockRejectedValue(new Error("missing state"));
    await expect(startMfaEnrollment(actor)).rejects.toMatchObject({ status: 503, code: "mfa_policy_unavailable" });
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("answers 401 when the version lock fails", async () => {
    mocks.lockCurrentSecurityVersion.mockResolvedValue(false);
    await expect(startMfaEnrollment(actor)).rejects.toMatchObject({ status: 401, code: "unauthenticated" });
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("answers 401 when the user row is gone", async () => {
    mocks.selectWhere.mockResolvedValue([]);
    await expect(startMfaEnrollment(actor)).rejects.toMatchObject({ status: 401 });
    expect(mocks.set).not.toHaveBeenCalled();
  });
});

describe("confirmMfaEnrollment", () => {
  const actor = { userId: "user-1", sessionVersion: 2 };
  const secret = new Secret({ size: 20 }).base32;
  const codeFor = () => new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 }).generate();

  beforeEach(() => {
    mocks.selectWhere.mockResolvedValue([{ mfaEnabledAt: null, totpPendingSecret: encryptField(secret) }]);
  });

  it("promotes the secret, voids links and devices, issues codes, then ends the session with them", async () => {
    mocks.endApiSession.mockImplementation(async (redirectTo: string) => ({ signedOut: true, redirectTo }));
    await expect(confirmMfaEnrollment(actor, codeFor())).resolves.toEqual({
      ...MFA_ENDED,
      recoveryCodes: ["aaaaa-bbbbb"],
    });
    const written = mocks.set.mock.calls[0][0];
    expect(decryptField(written.totpSecret)).toBe(secret);
    expect(written.totpPendingSecret).toBeNull();
    expect(written.mfaEnabledAt).toBeInstanceOf(Date);
    expect(written.totpLastStep).toEqual(expect.any(Number));
    expect(written.sessionVersion).toBeDefined();
    expect(mocks.execute).toHaveBeenCalledTimes(2);
    const statements = mocks.execute.mock.calls.map(([statement]) =>
      (statement.queryChunks as unknown[])
        .filter(
          (chunk): chunk is { value: string[] } => typeof chunk === "object" && chunk !== null && "value" in chunk
        )
        .map((chunk) => chunk.value.join(""))
        .join(" ")
    );
    expect(statements[0]).toMatch(/update[\s\S]*invalidated_at[\s\S]*in \('reset', 'recovery'\)/);
    expect(statements[1]).toMatch(/delete from/);
    expect(mocks.replaceRecoveryCodes).toHaveBeenCalledWith(mocks.transaction, "user-1");
    expect(mocks.clearFailures).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ key: "mfa:user-1" })]);
    expect(mocks.endApiSession).toHaveBeenCalledExactlyOnceWith(MFA_ENDED.redirectTo);
  });

  it("answers 422 on `code` and counts the failure for a wrong code", async () => {
    await expect(confirmMfaEnrollment(actor, "000000")).rejects.toMatchObject({
      status: 422,
      code: "validation_failed",
      fields: { code: [expect.stringContaining("didn't work")] },
    });
    expect(mocks.recordFailure).toHaveBeenCalledWith([expect.objectContaining({ key: "mfa:user-1" })]);
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it("answers 429 and reads nothing while locked", async () => {
    mocks.checkThrottle.mockResolvedValue({ locked: true, retryAfterSeconds: 120 });
    await expect(confirmMfaEnrollment(actor, "123456")).rejects.toMatchObject({
      name: "LockedOutError",
      retryAfterSeconds: 120,
    });
    expect(mocks.selectWhere).not.toHaveBeenCalled();
  });

  it("answers 409 without a pending secret and records no failure", async () => {
    mocks.selectWhere.mockResolvedValue([{ mfaEnabledAt: null, totpPendingSecret: null }]);
    await expect(confirmMfaEnrollment(actor, "123456")).rejects.toMatchObject({
      message: "Start two-factor setup again.",
    });
    expect(mocks.recordFailure).not.toHaveBeenCalled();
  });

  it("answers 401 when the user row is gone", async () => {
    mocks.selectWhere.mockResolvedValue([]);
    await expect(confirmMfaEnrollment(actor, "123456")).rejects.toMatchObject({ status: 401 });
    expect(mocks.recordFailure).not.toHaveBeenCalled();
  });

  it("answers 409 when two-factor is already on", async () => {
    mocks.selectWhere.mockResolvedValue([{ mfaEnabledAt: new Date(), totpPendingSecret: null }]);
    await expect(confirmMfaEnrollment(actor, "123456")).rejects.toMatchObject({
      message: "Two-factor authentication is already on.",
    });
  });

  it("answers 409 without an encryption key and touches no throttle", async () => {
    vi.stubEnv("DATA_ENCRYPTION_KEY", "");
    await expect(confirmMfaEnrollment(actor, "123456")).rejects.toMatchObject({ message: MFA_NEEDS_KEY });
    expect(mocks.checkThrottle).not.toHaveBeenCalled();
  });

  it("answers 503 when the policy cannot be read", async () => {
    mocks.readMfaPolicy.mockRejectedValue(new Error("missing state"));
    await expect(confirmMfaEnrollment(actor, "123456")).rejects.toMatchObject({ code: "mfa_policy_unavailable" });
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("answers 401 for a revoked session without recording a failure", async () => {
    mocks.lockCurrentSecurityVersion.mockResolvedValue(false);
    await expect(confirmMfaEnrollment(actor, "123456")).rejects.toMatchObject({ status: 401 });
    expect(mocks.recordFailure).not.toHaveBeenCalled();
    expect(mocks.selectWhere).not.toHaveBeenCalled();
  });
});
