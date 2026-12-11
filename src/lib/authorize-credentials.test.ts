// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  selectWhere: vi.fn(),
  readMfaPolicy: vi.fn(),
  lockCurrentSecurityVersion: vi.fn(),
  compare: vi.fn(),
  checkThrottle: vi.fn(),
  reserveAttempt: vi.fn(),
  refundAttempt: vi.fn(),
  clearFailures: vi.fn(),
  verifySecondFactor: vi.fn(),
  isMfaChallengeConsumed: vi.fn(),
  consumeMfaChallenge: vi.fn(),
  verifyMfaTicket: vi.fn(),
  createMfaTicket: vi.fn(() => "signed-ticket"),
  findTrustedDevice: vi.fn(),
  rememberDevice: vi.fn(),
  cookieSet: vi.fn(),
  recordActivity: vi.fn(),
}));

vi.mock("./mfa-policy", () => ({ readMfaPolicy: mocks.readMfaPolicy }));
vi.mock("@/db", () => ({
  db: {
    select: vi.fn(() => ({ from: () => ({ where: mocks.selectWhere }) })),
    transaction: vi.fn(async (run) => run({ select: vi.fn(() => ({ from: () => ({ where: mocks.selectWhere }) })) })),
  },
}));
vi.mock("@/db/schema", () => ({ users: { id: "users.id", username: "users.username" } }));
vi.mock("bcryptjs", () => ({ default: { compare: mocks.compare } }));
vi.mock("./auth-throttle", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./auth-throttle")>()),
  checkThrottle: mocks.checkThrottle,
  reserveAttempt: mocks.reserveAttempt,
  refundAttempt: mocks.refundAttempt,
  clearFailures: mocks.clearFailures,
}));
vi.mock("./activity", () => ({ recordActivity: mocks.recordActivity }));
vi.mock("./session-version", () => ({ lockCurrentSecurityVersion: mocks.lockCurrentSecurityVersion }));
vi.mock("./mfa-challenges", () => ({
  isMfaChallengeConsumed: mocks.isMfaChallengeConsumed,
  consumeMfaChallenge: mocks.consumeMfaChallenge,
}));
vi.mock("./mfa-store", () => ({ verifySecondFactor: mocks.verifySecondFactor }));
vi.mock("./mfa", () => ({ createMfaTicket: mocks.createMfaTicket, verifyMfaTicket: mocks.verifyMfaTicket }));
vi.mock("./trusted-devices", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./trusted-devices")>()),
  findTrustedDevice: mocks.findTrustedDevice,
  rememberDevice: mocks.rememberDevice,
}));

import { inspect } from "node:util";
import { cookies } from "next/headers";
import { AuthErrorCode } from "@/data/types";
import { LockedOutError, MfaRequiredError, authorizeCredentials } from "./authorize-credentials";
import { USERNAME_MAX_LENGTH } from "./username";
import { SIGN_IN_PASSWORD_MAX_LENGTH } from "./validation-limits";

// A live ticket: the code step rechecks the expiry once it holds the account lock.
const liveTicket = (overrides: Record<string, unknown> = {}) => ({
  userId: "user-1",
  keepSignedIn: true,
  sessionVersion: 2,
  challengeId: "challenge-1",
  expiresAt: Date.now() + 60_000,
  ...overrides,
});

const USER = {
  id: "user-1",
  name: "Alice",
  username: "alice",
  passwordHash: "$2a$10$hash",
  sessionVersion: 2,
  mfaEnabledAt: null as Date | null,
  totpSecret: null as string | null,
  totpLastStep: null as number | null,
};

beforeEach(() => {
  mocks.readMfaPolicy.mockResolvedValue({ required: false, enrolled: false, sessionVersion: 2 });
  mocks.lockCurrentSecurityVersion.mockResolvedValue(true);
  mocks.isMfaChallengeConsumed.mockResolvedValue(false);
  mocks.rememberDevice.mockResolvedValue({ token: "device-token", deviceId: "device-9" });
  mocks.reserveAttempt.mockResolvedValue({ locked: false });
  vi.mocked(cookies).mockResolvedValue({ set: mocks.cookieSet, get: vi.fn(), delete: vi.fn() } as never);
});

const SIGNED_IN = {
  id: "user-1",
  name: "Alice",
  sessionVersion: 2,
  deviceId: "device-9",
};

function request(headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/v1/auth/session", { method: "POST", headers });
}

const eventsOfType = (type: string) =>
  mocks.recordActivity.mock.calls.map((call) => call[0]).filter((event) => event.type === type);
const signInEvents = () => eventsOfType("sign_in");
const failures = () => eventsOfType("sign_in_failed");

const targetKeys = (call: unknown[]) => (call[0] as { key: string }[]).map((target) => target.key);

describe("authorizeCredentials — password step", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.checkThrottle.mockResolvedValue({ locked: false });
    mocks.selectWhere.mockResolvedValue([USER]);
    mocks.compare.mockResolvedValue(true);
    mocks.findTrustedDevice.mockResolvedValue(null);
  });

  it("returns the user with their session version on a correct password", async () => {
    await expect(
      authorizeCredentials({ username: "alice", password: "pw" }, request({ "x-forwarded-for": "1.2.3.4" }))
    ).resolves.toEqual({ ...SIGNED_IN, keepSignedIn: false });
    expect(targetKeys(mocks.checkThrottle.mock.calls[0])).toEqual(["username:alice", "ip:1.2.3.4"]);
    // Both keys are counted before bcrypt runs, so parallel guesses can't all pass the check first.
    expect(targetKeys(mocks.reserveAttempt.mock.calls[0])).toEqual(["username:alice", "ip:1.2.3.4"]);
    expect(mocks.reserveAttempt.mock.invocationCallOrder[0]).toBeLessThan(mocks.compare.mock.invocationCallOrder[0]);
    // A success clears the account key and gives back the IP attempt, so it never spends the IP budget.
    expect(targetKeys(mocks.clearFailures.mock.calls[0])).toEqual(["username:alice"]);
    expect(targetKeys(mocks.refundAttempt.mock.calls[0])).toEqual(["ip:1.2.3.4"]);
  });

  it("refuses an attempt that finds the budget spent when it reserves, without running bcrypt", async () => {
    mocks.reserveAttempt.mockResolvedValue({ locked: true, retryAfterSeconds: 900 });
    const attempt = authorizeCredentials({ username: "alice", password: "pw" }, request());
    await expect(attempt).rejects.toMatchObject({ code: AuthErrorCode.Locked, retryAfterSeconds: 900 });
    expect(mocks.compare).not.toHaveBeenCalled();
    expect(mocks.clearFailures).not.toHaveBeenCalled();
    expect(failures()).toEqual([expect.objectContaining({ target: { id: "user-1", username: "alice" } })]);
  });

  it("needs only the request headers, with Keep me signed in as a boolean, so a service can call it", async () => {
    await expect(
      authorizeCredentials({ username: "alice", password: "pw", keepSignedIn: true }, { headers: new Headers() })
    ).resolves.toEqual({ ...SIGNED_IN, keepSignedIn: true });
  });

  it("looks the account up by lowercased username and throttles that normalized key", async () => {
    await authorizeCredentials({ username: " Alice ", password: "pw" }, request());
    const condition = inspect(mocks.selectWhere.mock.calls[0][0], { depth: 8 });
    expect(condition).toContain("lower(");
    expect(condition).toContain("'alice'");
    expect(condition).not.toContain("Alice");
    expect(targetKeys(mocks.checkThrottle.mock.calls[0])).toEqual(["username:alice"]);
  });

  it("returns null without checking anything when fields are missing", async () => {
    await expect(authorizeCredentials({ username: "alice" }, request())).resolves.toBeNull();
    expect(mocks.checkThrottle).not.toHaveBeenCalled();
  });

  it("rejects an oversize username or password before the throttle, database or bcrypt", async () => {
    const longUsername = "a".repeat(USERNAME_MAX_LENGTH + 1);
    const longPassword = "p".repeat(SIGN_IN_PASSWORD_MAX_LENGTH + 1);
    await expect(authorizeCredentials({ username: longUsername, password: "pw" }, request())).resolves.toBeNull();
    await expect(authorizeCredentials({ username: "alice", password: longPassword }, request())).resolves.toBeNull();
    expect(mocks.checkThrottle).not.toHaveBeenCalled();
    expect(mocks.selectWhere).not.toHaveBeenCalled();
    expect(mocks.compare).not.toHaveBeenCalled();
    expect(failures()).toHaveLength(2);
  });

  it("accepts a username at the limit once surrounding whitespace is trimmed, and a password at its cap", async () => {
    mocks.selectWhere.mockResolvedValue([]);
    await authorizeCredentials(
      { username: " " + "a".repeat(USERNAME_MAX_LENGTH) + " ", password: "p".repeat(SIGN_IN_PASSWORD_MAX_LENGTH) },
      request()
    );
    expect(mocks.checkThrottle).toHaveBeenCalled();
  });

  it("measures the password cap in characters, so emoji the password rules allow still sign in", async () => {
    mocks.selectWhere.mockResolvedValue([]);
    await authorizeCredentials({ username: "alice", password: "😀".repeat(SIGN_IN_PASSWORD_MAX_LENGTH) }, request());
    expect(mocks.checkThrottle).toHaveBeenCalledTimes(1);

    await expect(
      authorizeCredentials({ username: "alice", password: "😀".repeat(SIGN_IN_PASSWORD_MAX_LENGTH + 1) }, request())
    ).resolves.toBeNull();
    expect(mocks.checkThrottle).toHaveBeenCalledTimes(1);
  });

  it("keeps the attempt it counted on a wrong password", async () => {
    mocks.compare.mockResolvedValue(false);
    await expect(
      authorizeCredentials({ username: "alice", password: "bad" }, request({ "x-forwarded-for": "1.2.3.4" }))
    ).resolves.toBeNull();
    expect(targetKeys(mocks.reserveAttempt.mock.calls[0])).toEqual(["username:alice", "ip:1.2.3.4"]);
    expect(mocks.refundAttempt).not.toHaveBeenCalled();
    expect(mocks.clearFailures).not.toHaveBeenCalled();
  });

  it("still runs bcrypt and records a failure for an unknown username", async () => {
    mocks.selectWhere.mockResolvedValue([]);
    await expect(authorizeCredentials({ username: "nobody", password: "pw" }, request())).resolves.toBeNull();
    expect(mocks.compare).toHaveBeenCalledWith("pw", expect.stringMatching(/^\$2[aby]\$/));
    expect(mocks.reserveAttempt).toHaveBeenCalled();
    expect(mocks.refundAttempt).not.toHaveBeenCalled();
  });

  it("treats an account without a password as a failure", async () => {
    mocks.selectWhere.mockResolvedValue([{ ...USER, passwordHash: null }]);
    await expect(authorizeCredentials({ username: "alice", password: "pw" }, request())).resolves.toBeNull();
    expect(mocks.reserveAttempt).toHaveBeenCalled();
    expect(mocks.refundAttempt).not.toHaveBeenCalled();
  });

  it("throws LockedOutError before checking the password while locked", async () => {
    mocks.checkThrottle.mockResolvedValue({ locked: true, retryAfterSeconds: 600 });
    const attempt = authorizeCredentials({ username: "alice", password: "pw" }, request());
    await expect(attempt).rejects.toBeInstanceOf(LockedOutError);
    await expect(attempt).rejects.toMatchObject({ code: AuthErrorCode.Locked, retryAfterSeconds: 600 });
    expect(mocks.compare).not.toHaveBeenCalled();
  });

  it("records one sign_in event for the actor after the browser cookie is set", async () => {
    await authorizeCredentials({ username: "alice", password: "pw" }, request());
    expect(mocks.recordActivity).toHaveBeenCalledTimes(1);
    expect(mocks.recordActivity).toHaveBeenCalledWith({
      type: "sign_in",
      actor: { id: "user-1", username: "alice" },
    });
    expect(mocks.cookieSet.mock.invocationCallOrder[0]).toBeLessThan(mocks.recordActivity.mock.invocationCallOrder[0]);
  });

  it("never records a sign_in for a wrong password, an unknown user or a lockout", async () => {
    mocks.compare.mockResolvedValue(false);
    await authorizeCredentials({ username: "alice", password: "bad" }, request());
    mocks.selectWhere.mockResolvedValue([]);
    await authorizeCredentials({ username: "nobody", password: "pw" }, request());
    mocks.checkThrottle.mockResolvedValue({ locked: true, retryAfterSeconds: 60 });
    await authorizeCredentials({ username: "alice", password: "pw" }, request()).catch(() => undefined);
    expect(signInEvents()).toHaveLength(0);
  });

  it("asks for a second factor, carrying the ticket off the URL-visible code", async () => {
    mocks.selectWhere.mockResolvedValue([{ ...USER, mfaEnabledAt: new Date(), totpSecret: "enc" }]);
    const attempt = authorizeCredentials({ username: "alice", password: "pw" }, request());
    await expect(attempt).rejects.toBeInstanceOf(MfaRequiredError);
    await expect(attempt).rejects.toMatchObject({ code: AuthErrorCode.MfaRequired, ticket: "signed-ticket" });
    expect(mocks.createMfaTicket).toHaveBeenCalledWith("user-1", { keepSignedIn: false, sessionVersion: 2 });
    expect(mocks.rememberDevice).not.toHaveBeenCalled();
    expect(mocks.recordActivity).not.toHaveBeenCalled();
  });
});

describe("authorizeCredentials — remembering the browser and session length", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.checkThrottle.mockResolvedValue({ locked: false });
    mocks.selectWhere.mockResolvedValue([USER]);
    mocks.compare.mockResolvedValue(true);
    mocks.findTrustedDevice.mockResolvedValue(null);
    mocks.rememberDevice.mockResolvedValue({ token: "device-token", deviceId: "device-9" });
    vi.mocked(cookies).mockResolvedValue({ set: mocks.cookieSet, get: vi.fn(), delete: vi.fn() } as never);
  });

  it("remembers every browser it signs in, keeping an existing token and labeling it from the user agent", async () => {
    await authorizeCredentials(
      { username: "alice", password: "pw" },
      request({ cookie: "arrivo_device=old-token", "user-agent": "Firefox/131" })
    );
    expect(mocks.rememberDevice).toHaveBeenCalledWith({
      userId: "user-1",
      sessionVersion: 2,
      existingToken: "old-token",
      userAgent: "Firefox/131",
      rememberMfa: false,
    });
    expect(mocks.cookieSet).toHaveBeenCalledWith(
      "arrivo_device",
      "device-token",
      expect.objectContaining({ httpOnly: true, sameSite: "lax", secure: false, path: "/" })
    );
  });

  it("marks the browser cookie secure behind an HTTPS proxy", async () => {
    await authorizeCredentials({ username: "alice", password: "pw" }, request({ "x-forwarded-proto": "https" }));
    expect(mocks.cookieSet).toHaveBeenCalledWith(
      "arrivo_device",
      "device-token",
      expect.objectContaining({ secure: true })
    );
  });

  it("passes Keep me signed in through to the session", async () => {
    await expect(
      authorizeCredentials({ username: "alice", password: "pw", keepSignedIn: "true" }, request())
    ).resolves.toMatchObject({ keepSignedIn: true, sessionVersion: 2 });
  });

  it("carries Keep me signed in through the two-factor ticket", async () => {
    mocks.selectWhere.mockResolvedValue([{ ...USER, mfaEnabledAt: new Date(), totpSecret: "enc" }]);
    await expect(
      authorizeCredentials({ username: "alice", password: "pw", keepSignedIn: "true" }, request())
    ).rejects.toBeInstanceOf(MfaRequiredError);
    expect(mocks.createMfaTicket).toHaveBeenCalledWith("user-1", { keepSignedIn: true, sessionVersion: 2 });
  });
});

describe("authorizeCredentials — trusted devices", () => {
  const DEVICE = {
    id: "device-1",
    userId: "user-1",
    tokenHash: "hash",
    label: "Chrome on macOS",
    sessionVersion: 2,
    mfaRememberedUntil: null as Date | null,
    createdAt: new Date(),
    lastUsedAt: new Date(),
  };
  const withDeviceCookie = () => request({ cookie: "arrivo_device=device-token", "x-forwarded-for": "1.2.3.4" });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.checkThrottle.mockResolvedValue({ locked: false });
    mocks.selectWhere.mockResolvedValue([USER]);
    mocks.compare.mockResolvedValue(true);
    mocks.findTrustedDevice.mockResolvedValue(DEVICE);
  });

  it("limits a known browser by its own key, so lockouts from elsewhere don't apply", async () => {
    await authorizeCredentials({ username: "alice", password: "pw" }, withDeviceCookie());
    expect(mocks.findTrustedDevice).toHaveBeenCalledWith("device-token", USER);
    expect(targetKeys(mocks.checkThrottle.mock.calls[0])).toEqual(["device:device-1"]);
    expect(targetKeys(mocks.clearFailures.mock.calls[0])).toEqual(["device:device-1"]);
    expect(mocks.refundAttempt).not.toHaveBeenCalled();
  });

  it("counts wrong passwords from a known browser against that browser only", async () => {
    mocks.compare.mockResolvedValue(false);
    await authorizeCredentials({ username: "alice", password: "bad" }, withDeviceCookie());
    expect(targetKeys(mocks.reserveAttempt.mock.calls[0])).toEqual(["device:device-1"]);
  });

  it("falls back to the username and IP keys when the cookie isn't a trusted device for this user", async () => {
    mocks.findTrustedDevice.mockResolvedValue(null);
    await authorizeCredentials({ username: "alice", password: "pw" }, withDeviceCookie());
    expect(targetKeys(mocks.checkThrottle.mock.calls[0])).toEqual(["username:alice", "ip:1.2.3.4"]);
  });

  // A password or two-factor change deletes the device rows but leaves arrivo_device in the browser.
  it("asks a browser holding a dead device cookie for the code, on the username and IP keys", async () => {
    mocks.findTrustedDevice.mockResolvedValue(null);
    mocks.selectWhere.mockResolvedValue([{ ...USER, mfaEnabledAt: new Date() }]);
    await expect(
      authorizeCredentials(
        { username: "alice", password: "pw" },
        request({ cookie: "arrivo_device=dead-token", "x-forwarded-for": "1.2.3.4" })
      )
    ).rejects.toBeInstanceOf(MfaRequiredError);
    expect(mocks.findTrustedDevice).toHaveBeenCalledWith("dead-token", expect.objectContaining({ id: "user-1" }));
    expect(targetKeys(mocks.checkThrottle.mock.calls[0])).toEqual(["username:alice", "ip:1.2.3.4"]);
    expect(mocks.rememberDevice).not.toHaveBeenCalled();
  });

  it("replaces a dead device cookie with the new device's token", async () => {
    mocks.findTrustedDevice.mockResolvedValue(null);
    await authorizeCredentials({ username: "alice", password: "pw" }, request({ cookie: "arrivo_device=dead-token" }));
    expect(mocks.rememberDevice).toHaveBeenCalledWith(expect.objectContaining({ existingToken: "dead-token" }));
    expect(mocks.cookieSet).toHaveBeenCalledWith("arrivo_device", "device-token", expect.any(Object));
  });

  it("skips the code on a browser remembered for two-factor", async () => {
    mocks.readMfaPolicy.mockResolvedValue({ required: true, enrolled: true, sessionVersion: 2 });
    mocks.selectWhere.mockResolvedValue([{ ...USER, mfaEnabledAt: new Date(), totpSecret: "enc" }]);
    mocks.findTrustedDevice.mockResolvedValue({ ...DEVICE, mfaRememberedUntil: new Date(Date.now() + 60_000) });
    await expect(
      authorizeCredentials({ username: "alice", password: "pw" }, withDeviceCookie())
    ).resolves.toMatchObject({ id: "user-1" });
  });

  it("asks for the code again once the remember window has passed", async () => {
    mocks.selectWhere.mockResolvedValue([{ ...USER, mfaEnabledAt: new Date(), totpSecret: "enc" }]);
    mocks.findTrustedDevice.mockResolvedValue({ ...DEVICE, mfaRememberedUntil: new Date(Date.now() - 60_000) });
    await expect(
      authorizeCredentials({ username: "alice", password: "pw" }, withDeviceCookie())
    ).rejects.toBeInstanceOf(MfaRequiredError);
  });
});

describe("authorizeCredentials — two-factor step", () => {
  const MFA_USER = { ...USER, mfaEnabledAt: new Date(), totpSecret: "enc", totpLastStep: 10 };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.checkThrottle.mockResolvedValue({ locked: false });
    mocks.verifyMfaTicket.mockReturnValue(liveTicket());
    mocks.selectWhere.mockResolvedValue([MFA_USER]);
    mocks.readMfaPolicy.mockResolvedValue({ required: true, enrolled: true, sessionVersion: 2 });
    mocks.verifySecondFactor.mockResolvedValue(true);
  });

  it("refuses second-factor sign-in before consuming a code when policy is unavailable", async () => {
    mocks.readMfaPolicy.mockRejectedValue(new Error("policy unavailable"));
    await expect(authorizeCredentials({ mfaTicket: "ticket", code: "123456" }, request())).rejects.toThrow(
      "policy unavailable"
    );
    expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
  });

  it("signs in with a valid ticket and code", async () => {
    await expect(authorizeCredentials({ mfaTicket: "t", code: "123456" }, request())).resolves.toEqual({
      ...SIGNED_IN,
      keepSignedIn: true,
    });
    expect(mocks.rememberDevice).toHaveBeenCalledWith(expect.objectContaining({ rememberMfa: false }));
    expect(mocks.verifySecondFactor).toHaveBeenCalledWith(
      { id: "user-1", totpSecret: "enc", totpLastStep: 10 },
      "123456",
      expect.any(Number),
      expect.any(Object)
    );
    expect(targetKeys(mocks.clearFailures.mock.calls[0])).toEqual(["mfa:user-1"]);
  });

  it("counts the code on the account's transaction before verifying it", async () => {
    await authorizeCredentials({ mfaTicket: "t", code: "123456" }, request());
    const [targets, , executor] = mocks.reserveAttempt.mock.calls[0];
    expect(targetKeys([targets])).toEqual(["mfa:user-1"]);
    expect(executor).toEqual(expect.any(Object));
    expect(mocks.reserveAttempt.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.verifySecondFactor.mock.invocationCallOrder[0]
    );
  });

  it("refuses a code that finds the budget spent when it reserves, without verifying or spending it", async () => {
    mocks.reserveAttempt.mockResolvedValue({ locked: true, retryAfterSeconds: 120 });
    await expect(authorizeCredentials({ mfaTicket: "t", code: "123456" }, request())).rejects.toMatchObject({
      code: AuthErrorCode.Locked,
      retryAfterSeconds: 120,
    });
    expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
    expect(mocks.clearFailures).not.toHaveBeenCalled();
    expect(failures()).toEqual([expect.objectContaining({ target: { id: "user-1", username: "alice" } })]);
  });

  it("counts nothing when the proof was revoked or two-factor is off, since no code was checked", async () => {
    mocks.lockCurrentSecurityVersion.mockResolvedValue(false);
    await authorizeCredentials({ mfaTicket: "t", code: "123456" }, request());
    mocks.lockCurrentSecurityVersion.mockResolvedValue(true);
    mocks.selectWhere.mockResolvedValue([{ ...MFA_USER, mfaEnabledAt: null }]);
    await authorizeCredentials({ mfaTicket: "t", code: "123456" }, request());
    expect(mocks.reserveAttempt).not.toHaveBeenCalled();
  });

  it("rejects a password proof from before a security version change", async () => {
    mocks.lockCurrentSecurityVersion.mockResolvedValue(false);
    await expect(authorizeCredentials({ mfaTicket: "t", code: "123456" }, request())).resolves.toBeNull();
    expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
    expect(mocks.rememberDevice).not.toHaveBeenCalled();
  });

  it("rejects a proof revoked while waiting for the account lock without spending its code", async () => {
    mocks.lockCurrentSecurityVersion.mockResolvedValue(false);
    await expect(authorizeCredentials({ mfaTicket: "t", code: "123456" }, request())).resolves.toBeNull();
    expect(mocks.lockCurrentSecurityVersion).toHaveBeenCalledWith(expect.any(Object), "user-1", 2);
    expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
  });

  describe("single-use challenge", () => {
    it("records the challenge as consumed, in the transaction, once the factor is accepted", async () => {
      const ticket = liveTicket();
      mocks.verifyMfaTicket.mockReturnValue(ticket);
      await authorizeCredentials({ mfaTicket: "t", code: "123456" }, request());
      expect(mocks.consumeMfaChallenge).toHaveBeenCalledExactlyOnceWith(
        expect.any(Object),
        "challenge-1",
        ticket.expiresAt
      );
      expect(mocks.verifySecondFactor.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.consumeMfaChallenge.mock.invocationCallOrder[0]
      );
    });

    it("checks consumption under the account lock and before spending budget or the factor", async () => {
      await authorizeCredentials({ mfaTicket: "t", code: "123456" }, request());
      const [, userId] = mocks.lockCurrentSecurityVersion.mock.calls[0];
      expect(userId).toBe("user-1");
      expect(mocks.lockCurrentSecurityVersion.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.isMfaChallengeConsumed.mock.invocationCallOrder[0]
      );
      expect(mocks.isMfaChallengeConsumed.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.reserveAttempt.mock.invocationCallOrder[0]
      );
      expect(mocks.isMfaChallengeConsumed).toHaveBeenCalledWith(expect.any(Object), "challenge-1");
    });

    it("refuses a completed challenge with a valid factor: no second session, no budget, no factor spent", async () => {
      mocks.isMfaChallengeConsumed.mockResolvedValue(true);
      await expect(authorizeCredentials({ mfaTicket: "t", code: "123456" }, request())).resolves.toBeNull();
      expect(mocks.reserveAttempt).not.toHaveBeenCalled();
      expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
      expect(mocks.consumeMfaChallenge).not.toHaveBeenCalled();
      expect(mocks.rememberDevice).not.toHaveBeenCalled();
      expect(mocks.clearFailures).not.toHaveBeenCalled();
      expect(failures()).toEqual([expect.objectContaining({ target: { id: "user-1", username: "alice" } })]);
    });

    it("refuses a ticket that expired while waiting for the account lock", async () => {
      mocks.verifyMfaTicket.mockReturnValue(liveTicket({ expiresAt: Date.now() - 1 }));
      await expect(authorizeCredentials({ mfaTicket: "t", code: "123456" }, request())).resolves.toBeNull();
      expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
      expect(mocks.consumeMfaChallenge).not.toHaveBeenCalled();
      expect(mocks.rememberDevice).not.toHaveBeenCalled();
    });

    it("leaves the challenge usable after a refused factor", async () => {
      mocks.verifySecondFactor.mockResolvedValueOnce(false);
      await expect(authorizeCredentials({ mfaTicket: "t", code: "000000" }, request())).resolves.toBeNull();
      expect(mocks.consumeMfaChallenge).not.toHaveBeenCalled();
      await expect(authorizeCredentials({ mfaTicket: "t", code: "123456" }, request())).resolves.toMatchObject({
        id: "user-1",
      });
      expect(mocks.consumeMfaChallenge).toHaveBeenCalledOnce();
    });

    it("rolls the sign-in back, issuing nothing, when recording consumption fails", async () => {
      mocks.consumeMfaChallenge.mockRejectedValueOnce(new Error("duplicate key"));
      await expect(authorizeCredentials({ mfaTicket: "t", code: "123456" }, request())).rejects.toThrow(
        "duplicate key"
      );
      expect(mocks.rememberDevice).not.toHaveBeenCalled();
    });

    it("rejects a ticket issued without a challenge id before touching the database", async () => {
      mocks.verifyMfaTicket.mockReturnValue(null);
      await expect(authorizeCredentials({ mfaTicket: "legacy", code: "123456" }, request())).resolves.toBeNull();
      expect(mocks.lockCurrentSecurityVersion).not.toHaveBeenCalled();
      expect(mocks.isMfaChallengeConsumed).not.toHaveBeenCalled();
    });
  });

  it("records one sign_in event once the code is accepted", async () => {
    await authorizeCredentials({ mfaTicket: "t", code: "123456" }, request());
    expect(mocks.recordActivity).toHaveBeenCalledTimes(1);
    expect(mocks.recordActivity).toHaveBeenCalledWith({
      type: "sign_in",
      actor: { id: "user-1", username: "alice" },
    });
  });

  it("records nothing for a wrong code", async () => {
    mocks.verifySecondFactor.mockResolvedValue(false);
    await authorizeCredentials({ mfaTicket: "t", code: "000000" }, request());
    expect(signInEvents()).toHaveLength(0);
  });

  it("skips the code on this browser for 30 days when asked", async () => {
    await authorizeCredentials({ mfaTicket: "t", code: "123456", remember: "true" }, request());
    expect(mocks.rememberDevice).toHaveBeenCalledWith(expect.objectContaining({ rememberMfa: true }));
  });

  it("rejects a forged or expired ticket", async () => {
    mocks.verifyMfaTicket.mockReturnValue(null);
    await expect(authorizeCredentials({ mfaTicket: "t", code: "123456" }, request())).resolves.toBeNull();
    expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
  });

  it("rejects a missing code", async () => {
    await expect(authorizeCredentials({ mfaTicket: "t" }, request())).resolves.toBeNull();
  });

  it("keeps the attempt it counted on a wrong code", async () => {
    mocks.verifySecondFactor.mockResolvedValue(false);
    await expect(authorizeCredentials({ mfaTicket: "t", code: "000000" }, request())).resolves.toBeNull();
    expect(targetKeys(mocks.reserveAttempt.mock.calls[0])).toEqual(["mfa:user-1"]);
    expect(mocks.clearFailures).not.toHaveBeenCalled();
  });

  it("throws LockedOutError while code attempts are locked", async () => {
    mocks.checkThrottle.mockResolvedValue({ locked: true, retryAfterSeconds: 60 });
    await expect(authorizeCredentials({ mfaTicket: "t", code: "123456" }, request())).rejects.toMatchObject({
      retryAfterSeconds: 60,
    });
  });

  it("rejects when two-factor was turned off after the password step", async () => {
    mocks.selectWhere.mockResolvedValue([{ ...MFA_USER, mfaEnabledAt: null }]);
    await expect(authorizeCredentials({ mfaTicket: "t", code: "123456" }, request())).resolves.toBeNull();
  });

  it("rejects when the user no longer exists", async () => {
    mocks.selectWhere.mockResolvedValue([]);
    await expect(authorizeCredentials({ mfaTicket: "t", code: "123456" }, request())).resolves.toBeNull();
  });
});

describe("authorizeCredentials — rejection events", () => {
  const MFA_USER = { ...USER, mfaEnabledAt: new Date(), totpSecret: "enc", totpLastStep: 10 };
  const KNOWN = { actor: null, type: "sign_in_failed", target: { id: "user-1", username: "alice" } };
  const UNAVAILABLE = { actor: null, type: "sign_in_failed" };
  const unknownAccount = (username: string) => ({
    actor: null,
    type: "sign_in_failed",
    target: { id: null, username },
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.checkThrottle.mockResolvedValue({ locked: false });
    mocks.selectWhere.mockResolvedValue([USER]);
    mocks.compare.mockResolvedValue(false);
    mocks.findTrustedDevice.mockResolvedValue(null);
    mocks.verifyMfaTicket.mockReturnValue(liveTicket({ keepSignedIn: false }));
    mocks.verifySecondFactor.mockResolvedValue(false);
  });

  it("records one rejection with the canonical username for a wrong password, never an actor", async () => {
    await authorizeCredentials({ username: "  ALICE ", password: "bad" }, request());
    expect(failures()).toEqual([KNOWN]);
    expect(mocks.recordActivity).toHaveBeenCalledTimes(1);
  });

  it("records a known target for an account without a password", async () => {
    mocks.selectWhere.mockResolvedValue([{ ...USER, passwordHash: null }]);
    await authorizeCredentials({ username: "alice", password: "pw" }, request());
    expect(failures()).toEqual([KNOWN]);
  });

  it("records the supplied, normalized username as an unknown account", async () => {
    mocks.selectWhere.mockResolvedValue([]);
    await authorizeCredentials({ username: " Nobody ", password: "pw" }, request());
    expect(failures()).toEqual([unknownAccount("nobody")]);
  });

  it.each(["x", "a".repeat(500), "bad name!", "<script>alert(1)</script>"])(
    "keeps no identity for unsafe or malformed input %#",
    async (username) => {
      mocks.selectWhere.mockResolvedValue([]);
      await authorizeCredentials({ username, password: "pw" }, request());
      expect(failures()).toEqual([UNAVAILABLE]);
    }
  );

  it("records the rejection before throwing LockedOutError, and never stores the password or IP", async () => {
    mocks.checkThrottle.mockResolvedValue({ locked: true, retryAfterSeconds: 600 });
    await expect(
      authorizeCredentials({ username: "alice", password: "hunter2" }, request({ "x-forwarded-for": "9.9.9.9" }))
    ).rejects.toBeInstanceOf(LockedOutError);
    expect(failures()).toEqual([KNOWN]);
    expect(mocks.compare).not.toHaveBeenCalled();
    expect(JSON.stringify(mocks.recordActivity.mock.calls)).not.toMatch(/hunter2|9\.9\.9\.9|hash/);
  });

  it("records a locked unknown account by its supplied username", async () => {
    mocks.selectWhere.mockResolvedValue([]);
    mocks.checkThrottle.mockResolvedValue({ locked: true, retryAfterSeconds: 60 });
    await authorizeCredentials({ username: "ghost", password: "pw" }, request()).catch(() => undefined);
    expect(failures()).toEqual([unknownAccount("ghost")]);
  });

  it("records one rejection for missing fields, looking the username up when one was given", async () => {
    await expect(authorizeCredentials({ username: "alice" }, request())).resolves.toBeNull();
    expect(failures()).toEqual([KNOWN]);
  });

  it("treats a missing-field username that matches nothing as unknown", async () => {
    mocks.selectWhere.mockResolvedValue([]);
    await authorizeCredentials({ username: "ghost" }, request());
    expect(failures()).toEqual([unknownAccount("ghost")]);
  });

  it("records an unavailable identity when nothing usable was supplied", async () => {
    await authorizeCredentials({}, request());
    await authorizeCredentials({ username: 42, password: "pw" }, request());
    expect(failures()).toEqual([UNAVAILABLE, UNAVAILABLE]);
    expect(mocks.selectWhere).not.toHaveBeenCalled();
  });

  it("leaves the outcome unchanged when the identity lookup fails", async () => {
    mocks.selectWhere.mockRejectedValue(new Error("db down"));
    await expect(authorizeCredentials({ username: "alice" }, request())).resolves.toBeNull();
    expect(failures()).toEqual([UNAVAILABLE]);
  });

  it("attributes nothing for an invalid or expired ticket", async () => {
    mocks.verifyMfaTicket.mockReturnValue(null);
    await expect(authorizeCredentials({ mfaTicket: "forged", code: "123456" }, request())).resolves.toBeNull();
    expect(failures()).toEqual([UNAVAILABLE]);
    expect(mocks.selectWhere).not.toHaveBeenCalled();
  });

  it("records a known target from the current row for a missing code under a valid ticket", async () => {
    await expect(authorizeCredentials({ mfaTicket: "t" }, request())).resolves.toBeNull();
    expect(failures()).toEqual([KNOWN]);
    expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
  });

  it("records an unavailable identity for a missing code when the account is gone", async () => {
    mocks.selectWhere.mockResolvedValue([]);
    await authorizeCredentials({ mfaTicket: "t" }, request());
    expect(failures()).toEqual([UNAVAILABLE]);
  });

  it("records a known target for a rejected code", async () => {
    mocks.selectWhere.mockResolvedValue([MFA_USER]);
    mocks.readMfaPolicy.mockResolvedValue({ required: true, enrolled: true, sessionVersion: 2 });
    await authorizeCredentials({ mfaTicket: "t", code: "000000" }, request());
    expect(failures()).toEqual([KNOWN]);
    expect(signInEvents()).toHaveLength(0);
  });

  it("records a known target when two-factor was turned off, and unavailable when the account is gone", async () => {
    mocks.selectWhere.mockResolvedValue([{ ...MFA_USER, mfaEnabledAt: null }]);
    await authorizeCredentials({ mfaTicket: "t", code: "123456" }, request());
    mocks.selectWhere.mockResolvedValue([]);
    await authorizeCredentials({ mfaTicket: "t", code: "123456" }, request());
    expect(failures()).toEqual([KNOWN, UNAVAILABLE]);
  });

  it("records the rejection before throwing when code attempts are locked", async () => {
    mocks.checkThrottle.mockResolvedValue({ locked: true, retryAfterSeconds: 60 });
    await expect(authorizeCredentials({ mfaTicket: "t", code: "123456" }, request())).rejects.toBeInstanceOf(
      LockedOutError
    );
    expect(failures()).toEqual([KNOWN]);
  });

  it("does not record a failure when the password is right and a code is requested", async () => {
    mocks.compare.mockResolvedValue(true);
    mocks.selectWhere.mockResolvedValue([MFA_USER]);
    mocks.readMfaPolicy.mockResolvedValue({ required: true, enrolled: true, sessionVersion: 2 });
    await expect(authorizeCredentials({ username: "alice", password: "pw" }, request())).rejects.toBeInstanceOf(
      MfaRequiredError
    );
    expect(mocks.recordActivity).not.toHaveBeenCalled();
  });

  it("does not record a failure on success", async () => {
    mocks.compare.mockResolvedValue(true);
    await authorizeCredentials({ username: "alice", password: "pw" }, request());
    expect(failures()).toHaveLength(0);
    expect(signInEvents()).toHaveLength(1);
  });
});

describe("mandatory enrollment at sign-in", () => {
  beforeEach(() => {
    mocks.selectWhere.mockResolvedValue([USER]);
    mocks.compare.mockResolvedValue(true);
    mocks.checkThrottle.mockResolvedValue({ locked: false });
    mocks.findTrustedDevice.mockResolvedValue(null);
  });
  it("issues server-owned restriction ignoring forged credential", async () => {
    mocks.readMfaPolicy.mockResolvedValue({ required: true, enrolled: false, sessionVersion: 2 });
    await expect(
      authorizeCredentials({ username: "alice", password: "pw", mfaEnrollmentRequired: false }, request())
    ).resolves.toMatchObject({ mfaEnrollmentRequired: true });
  });
  it("refuses changed version and unavailable policy", async () => {
    mocks.readMfaPolicy.mockResolvedValue({ required: false, enrolled: false, sessionVersion: 3 });
    await expect(authorizeCredentials({ username: "alice", password: "pw" }, request())).resolves.toBeNull();
    mocks.readMfaPolicy.mockRejectedValue(new Error("unavailable"));
    await expect(authorizeCredentials({ username: "alice", password: "pw" }, request())).rejects.toThrow("unavailable");
  });
});

describe("authorizeCredentials � app sign-in", () => {
  const APP = { label: "Pixel 9", deviceToken: "app-device-token" };
  const MFA_USER = { ...USER, mfaEnabledAt: new Date(), totpSecret: "enc", totpLastStep: 10 };
  // The app header carries no cookies, but a stray one must not be read as the app's device.
  const stray = () => request({ cookie: "arrivo_device=cookie-token", "user-agent": "Firefox/131" });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.checkThrottle.mockResolvedValue({ locked: false });
    mocks.selectWhere.mockResolvedValue([USER]);
    mocks.compare.mockResolvedValue(true);
    mocks.findTrustedDevice.mockResolvedValue(null);
    mocks.reserveAttempt.mockResolvedValue({ locked: false });
    mocks.readMfaPolicy.mockResolvedValue({ required: false, enrolled: false, sessionVersion: 2 });
    mocks.rememberDevice.mockResolvedValue({ token: "app-device-token", deviceId: "device-9" });
    vi.mocked(cookies).mockResolvedValue({ set: mocks.cookieSet, get: vi.fn(), delete: vi.fn() } as never);
  });

  it("takes the device token and label from the app, sets no cookie, and returns the token", async () => {
    await expect(authorizeCredentials({ username: "alice", password: "pw" }, stray(), APP)).resolves.toEqual({
      ...SIGNED_IN,
      keepSignedIn: false,
      deviceToken: "app-device-token",
    });
    expect(mocks.rememberDevice).toHaveBeenCalledWith({
      userId: "user-1",
      sessionVersion: 2,
      existingToken: "app-device-token",
      userAgent: "Firefox/131",
      label: "Pixel 9",
      rememberMfa: false,
    });
    expect(mocks.findTrustedDevice).toHaveBeenCalledWith("app-device-token", USER);
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });

  it("gives a new device a token when the app has none", async () => {
    mocks.rememberDevice.mockResolvedValue({ token: "fresh-token", deviceId: "device-10" });
    const result = await authorizeCredentials({ username: "alice", password: "pw" }, stray(), { label: "Pixel 9" });
    expect(result).toMatchObject({ deviceId: "device-10", deviceToken: "fresh-token" });
    expect(mocks.rememberDevice).toHaveBeenCalledWith(expect.objectContaining({ existingToken: undefined }));
  });

  it("never offers a deviceToken to a browser sign-in", async () => {
    const result = await authorizeCredentials({ username: "alice", password: "pw" }, stray());
    expect(result).not.toHaveProperty("deviceToken");
  });

  it("does not take an app's device or label from the credentials a form post can supply", async () => {
    await authorizeCredentials(
      { username: "alice", password: "pw", client: "app", label: "Forged", deviceToken: "forged" },
      stray()
    );
    expect(mocks.rememberDevice).toHaveBeenCalledWith(
      expect.objectContaining({ existingToken: "cookie-token", userAgent: "Firefox/131" })
    );
    expect(mocks.rememberDevice.mock.calls[0][0]).not.toHaveProperty("label");
    expect(mocks.cookieSet).toHaveBeenCalled();
  });

  it("limits a known app device by its own key and skips the code once it is remembered", async () => {
    mocks.selectWhere.mockResolvedValue([MFA_USER]);
    mocks.readMfaPolicy.mockResolvedValue({ required: true, enrolled: true, sessionVersion: 2 });
    mocks.findTrustedDevice.mockResolvedValue({
      id: "device-1",
      userId: "user-1",
      tokenHash: "hash",
      label: "Pixel 9",
      sessionVersion: 2,
      mfaRememberedUntil: new Date(Date.now() + 60_000),
      createdAt: new Date(),
      lastUsedAt: new Date(),
    });
    await expect(authorizeCredentials({ username: "alice", password: "pw" }, stray(), APP)).resolves.toMatchObject({
      deviceToken: "app-device-token",
    });
    expect(targetKeys(mocks.checkThrottle.mock.calls[0])).toEqual(["device:device-1"]);
  });

  it("asks an unremembered app for the code and hands the ticket up", async () => {
    mocks.selectWhere.mockResolvedValue([MFA_USER]);
    mocks.createMfaTicket.mockReturnValue("signed-ticket");
    await expect(authorizeCredentials({ username: "alice", password: "pw" }, stray(), APP)).rejects.toMatchObject({
      code: AuthErrorCode.MfaRequired,
      ticket: "signed-ticket",
    });
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });

  it("finishes the code step with the app's device, label and no cookie", async () => {
    mocks.verifyMfaTicket.mockReturnValue(liveTicket());
    mocks.selectWhere.mockResolvedValue([MFA_USER]);
    mocks.readMfaPolicy.mockResolvedValue({ required: true, enrolled: true, sessionVersion: 2 });
    mocks.verifySecondFactor.mockResolvedValue(true);
    await expect(
      authorizeCredentials({ mfaTicket: "t", code: "123456", remember: true }, stray(), APP)
    ).resolves.toEqual({ ...SIGNED_IN, keepSignedIn: true, deviceToken: "app-device-token" });
    expect(mocks.rememberDevice).toHaveBeenCalledWith(
      expect.objectContaining({ existingToken: "app-device-token", label: "Pixel 9", rememberMfa: true })
    );
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });
});

it("keeps typed lockout and MFA error payloads", async () => {
  const { LockedOutError, MfaRequiredError } = await import("./authorize-credentials");
  expect(new LockedOutError(30)).toBeInstanceOf(Error);
  expect(new LockedOutError(30)).toMatchObject({
    name: "LockedOutError",
    code: AuthErrorCode.Locked,
    retryAfterSeconds: 30,
  });
  expect(new MfaRequiredError("ticket")).toBeInstanceOf(Error);
  expect(new MfaRequiredError("ticket")).toMatchObject({
    name: "MfaRequiredError",
    code: AuthErrorCode.MfaRequired,
    ticket: "ticket",
  });
});
