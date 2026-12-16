import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import {
  AccountDeletionFailure,
  ActivityEventType,
  TripDeletionAction,
  DEFAULT_PASSWORD_POLICY,
  SignInNotice,
} from "@/data/types";

const mocks = vi.hoisted(() => {
  const selectWhere = vi.fn();
  const returning = vi.fn();
  const set = vi.fn();
  const execute = vi.fn();
  const deleteWhere = vi.fn();
  return {
    transaction: {
      id: "transaction",
      select: () => ({ from: () => ({ where: selectWhere }) }),
      update: () => ({ set: (values: unknown) => (set(values), { where: () => ({ returning }) }) }),
      execute,
      delete: () => ({ where: deleteWhere }),
    },
    deleteWhere,
    verifySecondFactor: vi.fn(),
    lockAppAndUsersForUpdate: vi.fn(),
    selectWhere,
    returning,
    set,
    execute,
    lockCurrentSession: vi.fn(),
    bumpSessionVersion: vi.fn(),
    endApiSession: vi.fn(),
    checkThrottle: vi.fn(),
    reserveAttempt: vi.fn(),
    clearFailures: vi.fn(),
    readPasswordPolicy: vi.fn(),
    recordActivity: vi.fn(),
    hash: vi.fn(),
    compare: vi.fn(),
    deleteOwnAccount: vi.fn(),
    runAccountDeletionEffects: vi.fn(),
    revalidatePath: vi.fn(),
    readMfaPolicy: vi.fn(),
    replaceRecoveryCodes: vi.fn(),
    toDataURL: vi.fn(),
    guardTransactionDeadline: vi.fn(),
  };
});
vi.mock("bcryptjs", () => ({ default: { hash: mocks.hash, compare: mocks.compare } }));
vi.mock("@/lib/auth-throttle", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth-throttle")>()),
  checkThrottle: mocks.checkThrottle,
  reserveAttempt: mocks.reserveAttempt,
  clearFailures: mocks.clearFailures,
}));
vi.mock("@/lib/mfa-policy", () => ({ readMfaPolicy: mocks.readMfaPolicy }));
vi.mock("@/lib/mfa-store", () => ({
  replaceRecoveryCodes: mocks.replaceRecoveryCodes,
  verifySecondFactor: mocks.verifySecondFactor,
}));
vi.mock("@/lib/account-lifecycle-locks", () => ({ lockAppAndUsersForUpdate: mocks.lockAppAndUsersForUpdate }));
vi.mock("qrcode", () => ({ default: { toDataURL: mocks.toDataURL } }));
vi.mock("@/lib/password-policy-store", () => ({ readPasswordPolicy: mocks.readPasswordPolicy }));
vi.mock("@/lib/activity", () => ({ recordActivity: mocks.recordActivity }));
vi.mock("@/lib/account-deletion", () => ({ deleteOwnAccount: mocks.deleteOwnAccount }));
vi.mock("@/lib/account-deletion-effects", () => ({ runAccountDeletionEffects: mocks.runAccountDeletionEffects }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/db", () => ({
  db: {
    select: mocks.transaction.select,
    transaction: (callback: (transaction: unknown) => unknown) => callback(mocks.transaction),
  },
}));
vi.mock("@/lib/session-version", () => ({
  lockCurrentSession: mocks.lockCurrentSession,
  bumpSessionVersion: mocks.bumpSessionVersion,
}));
vi.mock("@/lib/request-deadline", () => ({ guardTransactionDeadline: mocks.guardTransactionDeadline }));
vi.mock("@/lib/api/session", () => ({ endApiSession: mocks.endApiSession }));
vi.mock("@/lib/trusted-devices", () => ({
  DEVICE_COOKIE: "arrivo_device",
}));
import { cookies } from "next/headers";
import { db } from "@/db";
import { errorResponse } from "@/lib/api/errors";
import { RequestDeadlineError } from "@/lib/services/request-deadline-error";
import { changePassword, deleteAccount } from "./account-password";

const ENDED = { signedOut: true, redirectTo: `/sign-in?notice=${SignInNotice.SignedOutEverywhere}` };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.guardTransactionDeadline.mockImplementation((_transaction, work) => work());
  mocks.lockCurrentSession.mockResolvedValue(true);
  mocks.endApiSession.mockResolvedValue(ENDED);
  vi.stubEnv("DATA_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  mocks.readMfaPolicy.mockResolvedValue({ required: false });
  mocks.checkThrottle.mockResolvedValue({ locked: false });
  mocks.reserveAttempt.mockResolvedValue({ locked: false });
  mocks.replaceRecoveryCodes.mockResolvedValue(["aaaaa-bbbbb"]);
  mocks.toDataURL.mockResolvedValue("data:image/png;base64,QR");
  mocks.compare.mockResolvedValue(true);
  mocks.verifySecondFactor.mockResolvedValue(true);
  mocks.lockAppAndUsersForUpdate.mockResolvedValue({ appLocked: true, lockedUserIds: new Set(["user-1"]) });
});

describe("changePassword", () => {
  const actor = { userId: "user-1", sessionVersion: 2, sessionId: "session-row-1" };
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
    expect(mocks.reserveAttempt).not.toHaveBeenCalled();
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
    expect(mocks.reserveAttempt).not.toHaveBeenCalled();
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
    expect(mocks.reserveAttempt).toHaveBeenCalledExactlyOnceWith(
      [expect.objectContaining({ key: "pwchange:user-1" })],
      undefined,
      mocks.transaction
    );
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
    expect(mocks.reserveAttempt).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("answers 401 without recording a failure or writing when the session was revoked after authentication", async () => {
    mocks.lockCurrentSession.mockResolvedValue(false);
    await expect(changePassword(actor, input)).rejects.toMatchObject({ status: 401, code: "unauthenticated" });
    expect(mocks.lockCurrentSession).toHaveBeenCalledWith(mocks.transaction, actor);
    expect(mocks.reserveAttempt).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it("hashes outside the transaction with the shared cost and the password exactly as typed", async () => {
    const callOrder: string[] = [];
    mocks.hash.mockImplementation(async () => (callOrder.push("hash"), "new-hash"));
    mocks.lockCurrentSession.mockImplementation(async () => (callOrder.push("lock"), true));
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

describe("deleteAccount", () => {
  const actor = { userId: "user-1", sessionVersion: 3, sessionId: "session-row-1" };
  const body = {
    password: "correct-password",
    choices: [
      { tripId: "trip-1", action: TripDeletionAction.Transfer, newOwnerUserId: "user-2" },
      { tripId: "trip-2", action: TripDeletionAction.Delete },
    ],
  };
  const account = { id: actor.userId, username: "member" };

  beforeEach(() => {
    mocks.selectWhere.mockResolvedValue([{ passwordHash: "hash", sessionVersion: actor.sessionVersion }]);
    mocks.deleteOwnAccount.mockResolvedValue({ ok: true, summary: { account } });
  });

  it("forwards exact choices, then runs effects and ends the session after deletion returns", async () => {
    await expect(deleteAccount(actor, body)).resolves.toEqual(ENDED);
    expect(mocks.compare).toHaveBeenCalledWith(body.password, "hash");
    expect(mocks.clearFailures).toHaveBeenCalledWith([expect.objectContaining({ key: "delete:user-1" })]);
    expect(mocks.deleteOwnAccount).toHaveBeenCalledExactlyOnceWith(
      db,
      actor.userId,
      body.choices,
      actor.sessionVersion,
      expect.any(Function)
    );
    expect(mocks.runAccountDeletionEffects).toHaveBeenCalledExactlyOnceWith(
      { account },
      { type: ActivityEventType.AccountDeleted, actor: account }
    );
    expect(mocks.revalidatePath).toHaveBeenCalledExactlyOnceWith("/trips");
    expect(mocks.compare).toHaveBeenCalledBefore(mocks.deleteOwnAccount);
    expect(mocks.deleteOwnAccount).toHaveBeenCalledBefore(mocks.runAccountDeletionEffects);
    expect(mocks.runAccountDeletionEffects).toHaveBeenCalledBefore(mocks.revalidatePath);
    expect(mocks.revalidatePath).toHaveBeenCalledBefore(mocks.endApiSession);
    expect(mocks.endApiSession).toHaveBeenCalledExactlyOnceWith("/sign-in");
    expect(mocks.recordActivity).not.toHaveBeenCalled();
  });

  it("guards the caller's own session row on the deletion transaction, and a refused guard is a 401", async () => {
    mocks.deleteOwnAccount.mockImplementation(async (_database, _userId, _choices, _version, guard) =>
      (await guard(mocks.transaction))
        ? { ok: true, summary: { account } }
        : { ok: false, reason: AccountDeletionFailure.Unauthorized }
    );
    await expect(deleteAccount(actor, body)).resolves.toEqual(ENDED);
    expect(mocks.lockCurrentSession).toHaveBeenCalledExactlyOnceWith(mocks.transaction, actor);

    mocks.lockCurrentSession.mockResolvedValue(false);
    mocks.runAccountDeletionEffects.mockClear();
    await expect(deleteAccount(actor, body)).rejects.toMatchObject({ status: 401, code: "unauthenticated" });
    expect(mocks.runAccountDeletionEffects).not.toHaveBeenCalled();
  });

  it("checks lockout before reading the password hash or running bcrypt", async () => {
    mocks.checkThrottle.mockResolvedValue({ locked: true, retryAfterSeconds: 42 });
    await expect(deleteAccount(actor, body)).rejects.toMatchObject({ retryAfterSeconds: 42 });
    expect(mocks.checkThrottle).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ key: "delete:user-1" })]);
    expect(mocks.selectWhere).not.toHaveBeenCalled();
    expect(mocks.compare).not.toHaveBeenCalled();
    expect(mocks.deleteOwnAccount).not.toHaveBeenCalled();
    expect(mocks.runAccountDeletionEffects).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it.each([false, null])("records a wrong or absent password hash (%s) without deleting", async (hashMatches) => {
    if (hashMatches === null)
      mocks.selectWhere.mockResolvedValue([{ passwordHash: null, sessionVersion: actor.sessionVersion }]);
    mocks.compare.mockResolvedValue(false);
    await expect(deleteAccount(actor, body)).rejects.toMatchObject({
      status: 422,
      fields: { password: ["Current password is incorrect."] },
    });
    expect(mocks.reserveAttempt).toHaveBeenCalledExactlyOnceWith(
      [expect.objectContaining({ key: "delete:user-1" })],
      undefined,
      undefined
    );
    expect(mocks.deleteOwnAccount).not.toHaveBeenCalled();
    expect(mocks.runAccountDeletionEffects).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it.each([
    { reason: "account disappeared", rows: [] },
    { reason: "session version changed", rows: [{ passwordHash: "replacement-hash", sessionVersion: 4 }] },
  ])("refuses a session revoked before the password lookup ($reason)", async ({ rows }) => {
    mocks.selectWhere.mockResolvedValue(rows);
    await expect(deleteAccount(actor, body)).rejects.toMatchObject({ status: 401, code: "unauthenticated" });
    expect(mocks.compare).not.toHaveBeenCalled();
    expect(mocks.reserveAttempt).not.toHaveBeenCalled();
    expect(mocks.clearFailures).not.toHaveBeenCalled();
    expect(mocks.deleteOwnAccount).not.toHaveBeenCalled();
    expect(mocks.runAccountDeletionEffects).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it.each([
    [AccountDeletionFailure.Unauthorized, { status: 401, code: "unauthenticated" }],
    [AccountDeletionFailure.Stale, { status: 409, code: "conflict", stale: true }],
    [
      AccountDeletionFailure.Retry,
      { status: 409, code: "conflict", message: "Your account couldn't be deleted just now. Try again." },
    ],
    [
      AccountDeletionFailure.LastAdmin,
      {
        status: 409,
        code: "conflict",
        message: "You're the only admin with a finished account. Make another account an admin before deleting yours.",
      },
    ],
  ])("leaves the session and effects alone on transaction refusal %s", async (reason, error) => {
    mocks.deleteOwnAccount.mockResolvedValue({ ok: false, reason });
    const { status, ...expectedError } = error;
    const failure = await deleteAccount(actor, body).catch(errorResponse);
    expect(failure).toBeInstanceOf(Response);
    if (!(failure instanceof Response)) throw new Error("Expected a refusal.");
    expect(failure.status).toBe(status);
    expect((await failure.json()).error).toMatchObject(expectedError);
    expect(mocks.runAccountDeletionEffects).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });
});

describe("request deadline", () => {
  const actor = { userId: "user-1", sessionVersion: 2, sessionId: "session-row-1" };

  beforeEach(() => {
    mocks.readPasswordPolicy.mockResolvedValue(DEFAULT_PASSWORD_POLICY);
    mocks.hash.mockResolvedValue("hashed");
    vi.mocked(cookies).mockResolvedValue({ get: vi.fn(), delete: vi.fn(), set: vi.fn() } as never);
  });

  it.each([
    [
      "changePassword",
      () => changePassword(actor, { currentPassword: "old-password", newPassword: "N3w-passw0rd-long" }),
    ],
  ])("%s commits only inside the deadline guard", async (_name, run) => {
    mocks.guardTransactionDeadline.mockRejectedValue(new RequestDeadlineError());
    await expect(run()).rejects.toBeInstanceOf(RequestDeadlineError);
    expect(mocks.guardTransactionDeadline).toHaveBeenCalledExactlyOnceWith(mocks.transaction, expect.any(Function));
    expect(mocks.lockCurrentSession).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });
});

describe("reserve-then-settle throttling", () => {
  const actor = { userId: "user-1", sessionVersion: 2, sessionId: "session-row-1" };
  const LOCKED = { locked: true, retryAfterSeconds: 600 };

  beforeEach(() => {
    mocks.readPasswordPolicy.mockResolvedValue(DEFAULT_PASSWORD_POLICY);
    mocks.hash.mockResolvedValue("hashed");
    mocks.selectWhere.mockResolvedValue([
      { passwordHash: "stored", mfaEnabledAt: new Date(), totpPendingSecret: null, sessionVersion: 2 },
    ]);
  });

  it.each([
    [
      "changePassword",
      "pwchange",
      () => changePassword(actor, { currentPassword: "old-password", newPassword: "N3w-passw0rd-long" }),
    ],
    ["deleteAccount", "delete", () => deleteAccount(actor, { password: "pw", choices: [] })],
  ])(
    "%s refuses with locked_out and verifies nothing when the reservation finds the budget spent",
    async (_name, kind, run) => {
      mocks.reserveAttempt.mockResolvedValue(LOCKED);
      await expect(run()).rejects.toMatchObject({
        retryAfterSeconds: 600,
        message: "Too many attempts. Try again in 10 minutes.",
      });
      expect(mocks.reserveAttempt).toHaveBeenCalledExactlyOnceWith(
        [expect.objectContaining({ key: `${kind}:user-1` })],
        undefined,
        kind === "delete" ? undefined : mocks.transaction
      );
      expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
      expect(mocks.compare).not.toHaveBeenCalled();
      expect(mocks.endApiSession).not.toHaveBeenCalled();
    }
  );

  it.each([
    [
      "changePassword",
      () => changePassword(actor, { currentPassword: "old-password", newPassword: "N3w-passw0rd-long" }),
    ],
    ["deleteAccount", () => deleteAccount(actor, { password: "pw", choices: [] })],
  ])("%s still succeeds when clearing the budget fails after the commit", async (_name, run) => {
    mocks.clearFailures.mockRejectedValue(new Error("db down"));
    mocks.returning.mockResolvedValue([{ username: "alice" }]);
    mocks.execute.mockResolvedValue([]);
    mocks.deleteOwnAccount.mockResolvedValue({ ok: true, summary: { account: { id: "user-1", username: "alice" } } });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(run()).resolves.toEqual(ENDED);
    expect(mocks.clearFailures).toHaveBeenCalledOnce();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("failure budget"), expect.any(Error));
    expect(mocks.endApiSession).toHaveBeenCalledOnce();
  });
});
