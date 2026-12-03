// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const updateWhere = vi.fn().mockResolvedValue([]);
  const updateSet = vi.fn<(values: Record<string, string>) => { where: typeof updateWhere }>(() => ({
    where: updateWhere,
  }));
  const deleteWhere = vi.fn().mockResolvedValue([]);
  const selectWhere = vi.fn();
  const transaction = {
    update: vi.fn(() => ({ set: updateSet })),
    delete: vi.fn(() => ({ where: deleteWhere })),
    select: vi.fn(() => ({ from: () => ({ where: selectWhere }) })),
    execute: vi.fn().mockResolvedValue([]),
  };
  return {
    updateWhere,
    updateSet,
    deleteWhere,
    transaction,
    selectWhere,
    requireUser: vi.fn(),
    readMfaPolicy: vi.fn(),
    lockApp: vi.fn(),
    signOut: vi.fn(),
    compare: vi.fn(),
    checkThrottle: vi.fn(),
    recordFailure: vi.fn(),
    clearFailures: vi.fn(),
    verifySecondFactor: vi.fn(),
    replaceRecoveryCodes: vi.fn(),
    lockCurrentSecurityVersion: vi.fn(),
  };
});

vi.mock("@/db", () => ({
  db: {
    select: vi.fn(() => ({ from: () => ({ where: mocks.selectWhere }) })),
    update: vi.fn(() => ({ set: mocks.updateSet })),
    transaction: vi.fn(async (callback: (tx: typeof mocks.transaction) => Promise<unknown>) =>
      callback(mocks.transaction)
    ),
  },
}));
vi.mock("@/db/schema", () => ({
  users: { id: "users.id", sessionVersion: "users.session_version" },
  mfaRecoveryCodes: { userId: "c.user_id" },
  credentialAuthorizations: {},
  trustedDevices: {},
}));
vi.mock("@/lib/auth-helpers", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/mfa-policy", () => ({ readMfaPolicy: mocks.readMfaPolicy }));
vi.mock("@/lib/account-lifecycle-locks", () => ({ lockAppAndUsersForUpdate: mocks.lockApp }));
vi.mock("@/auth", () => ({ signOut: mocks.signOut }));
vi.mock("bcryptjs", () => ({ default: { compare: mocks.compare } }));
vi.mock("@/lib/auth-throttle", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth-throttle")>()),
  checkThrottle: mocks.checkThrottle,
  recordFailure: mocks.recordFailure,
  clearFailures: mocks.clearFailures,
}));
vi.mock("@/lib/mfa-store", () => ({
  verifySecondFactor: mocks.verifySecondFactor,
  replaceRecoveryCodes: mocks.replaceRecoveryCodes,
}));
vi.mock("@/lib/session-version", () => ({
  lockCurrentSecurityVersion: mocks.lockCurrentSecurityVersion,
}));

import { SignInNotice } from "@/data/types";
import { disableMfa, regenerateRecoveryCodes } from "./security-actions";

const CODES = Array.from({ length: 10 }, (_value, index) => `aaaaa-bbbb${index}`);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.readMfaPolicy.mockResolvedValue({ required: false });
  mocks.lockApp.mockResolvedValue({ appLocked: true, lockedUserIds: new Set(["user-1"]) });
  mocks.requireUser.mockResolvedValue({ id: "user-1", name: "Alice", sessionVersion: 2 });
  mocks.lockCurrentSecurityVersion.mockResolvedValue(true);
  mocks.checkThrottle.mockResolvedValue({ locked: false });
  mocks.replaceRecoveryCodes.mockResolvedValue(CODES);
  mocks.compare.mockResolvedValue(true);
  mocks.verifySecondFactor.mockResolvedValue(true);
});

describe("password + code checks", () => {
  const ENROLLED = { passwordHash: "hash", totpSecret: "enc", totpLastStep: 5, mfaEnabledAt: new Date() };

  it.each([regenerateRecoveryCodes, disableMfa])(
    "rejects a revoked session before accepting old proofs",
    async (action) => {
      mocks.lockCurrentSecurityVersion.mockResolvedValue(false);
      await expect(action({ password: "pw", code: "123456" })).resolves.toEqual({
        error: "Session expired. Sign in again.",
      });
      expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
    }
  );

  it("regenerates recovery codes after a correct password and code", async () => {
    mocks.selectWhere.mockResolvedValue([ENROLLED]);
    await expect(regenerateRecoveryCodes({ password: "pw", code: "123456" })).resolves.toEqual({
      recoveryCodes: CODES,
    });
    expect(mocks.replaceRecoveryCodes).toHaveBeenCalledWith(mocks.transaction, "user-1");
    expect(mocks.verifySecondFactor).toHaveBeenCalledWith(
      { id: "user-1", totpSecret: "enc", totpLastStep: 5 },
      "123456",
      expect.any(Number),
      mocks.transaction
    );
    expect(mocks.clearFailures).toHaveBeenCalled();
  });

  it("rejects a wrong password without spending the code", async () => {
    mocks.selectWhere.mockResolvedValue([ENROLLED]);
    mocks.compare.mockResolvedValue(false);
    await expect(regenerateRecoveryCodes({ password: "bad", code: "123456" })).resolves.toEqual({
      error: "Password or code is incorrect.",
    });
    expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
    expect(mocks.recordFailure).toHaveBeenCalled();
  });

  it("rejects a wrong code", async () => {
    mocks.selectWhere.mockResolvedValue([ENROLLED]);
    mocks.verifySecondFactor.mockResolvedValue(false);
    await expect(disableMfa({ password: "pw", code: "000000" })).resolves.toEqual({
      error: "Password or code is incorrect.",
    });
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it("refuses when two-factor is off", async () => {
    mocks.selectWhere.mockResolvedValue([{ ...ENROLLED, mfaEnabledAt: null }]);
    await expect(disableMfa({ password: "pw", code: "123456" })).resolves.toEqual({
      error: "Two-factor authentication is not on.",
    });
  });

  it("refuses while locked", async () => {
    mocks.checkThrottle.mockResolvedValue({ locked: true, retryAfterSeconds: 60 });
    await expect(regenerateRecoveryCodes({ password: "pw", code: "123456" })).resolves.toEqual({
      error: "Too many attempts. Try again in 1 minute.",
    });
  });

  it("turns two-factor off, deletes recovery codes and signs out everywhere", async () => {
    mocks.selectWhere.mockResolvedValue([ENROLLED]);
    await disableMfa({ password: "pw", code: "123456" });

    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ totpSecret: null, totpPendingSecret: null, totpLastStep: null, mfaEnabledAt: null })
    );
    expect(mocks.transaction.delete).toHaveBeenCalled();
    expect(mocks.signOut).toHaveBeenCalledWith({ redirectTo: `/sign-in?notice=${SignInNotice.MfaDisabled}` });
  });
});

it("refuses disabling required MFA before consuming a second factor", async () => {
  mocks.readMfaPolicy.mockResolvedValue({ required: true });
  await expect(disableMfa({ password: "pw", code: "123456" })).resolves.toEqual({
    error: "Two-factor authentication is required for your account.",
  });
  expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
});

it("refuses MFA disable when authoritative requirement cannot be read", async () => {
  mocks.readMfaPolicy.mockRejectedValue(new Error("missing singleton"));
  await expect(disableMfa({ password: "pw", code: "123456" })).resolves.toEqual({
    error: "Two-factor policy is unavailable.",
  });
  expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
});
