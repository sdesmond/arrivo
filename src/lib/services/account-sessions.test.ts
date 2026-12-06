import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { DEFAULT_PASSWORD_POLICY, SignInNotice } from "@/data/types";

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
    lockCurrentSecurityVersion: vi.fn(),
    bumpSessionVersion: vi.fn(),
    endApiSession: vi.fn(),
    forgetTrustedDevice: vi.fn(),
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
vi.mock("@/db", () => ({
  db: {
    select: mocks.transaction.select,
    transaction: (callback: (transaction: unknown) => unknown) => callback(mocks.transaction),
  },
}));
vi.mock("@/lib/session-version", () => ({
  lockCurrentSecurityVersion: mocks.lockCurrentSecurityVersion,
  bumpSessionVersion: mocks.bumpSessionVersion,
}));
vi.mock("@/lib/request-deadline", () => ({ guardTransactionDeadline: mocks.guardTransactionDeadline }));
vi.mock("@/lib/api/session", () => ({ endApiSession: mocks.endApiSession }));
vi.mock("@/lib/trusted-devices", () => ({
  DEVICE_COOKIE: "arrivo_device",
  forgetTrustedDevice: mocks.forgetTrustedDevice,
}));
import { cookies } from "next/headers";
import { db } from "@/db";
import { RequestDeadlineError } from "@/lib/services/request-deadline-error";
import { removeTrustedDevice, signOutEverywhere } from "./account-sessions";

const ENDED = { signedOut: true, redirectTo: `/sign-in?notice=${SignInNotice.SignedOutEverywhere}` };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.guardTransactionDeadline.mockImplementation((_transaction, work) => work());
  mocks.lockCurrentSecurityVersion.mockResolvedValue(true);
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

describe("request deadline", () => {
  const actor = { userId: "user-1", sessionVersion: 2 };

  beforeEach(() => {
    mocks.readPasswordPolicy.mockResolvedValue(DEFAULT_PASSWORD_POLICY);
    mocks.hash.mockResolvedValue("hashed");
    vi.mocked(cookies).mockResolvedValue({ get: vi.fn(), delete: vi.fn(), set: vi.fn() } as never);
  });

  it.each([
    ["signOutEverywhere", () => signOutEverywhere(actor)],
    ["removeTrustedDevice", () => removeTrustedDevice(actor, "device-1")],
  ])("%s commits only inside the deadline guard", async (_name, run) => {
    mocks.guardTransactionDeadline.mockRejectedValue(new RequestDeadlineError());
    await expect(run()).rejects.toBeInstanceOf(RequestDeadlineError);
    expect(mocks.guardTransactionDeadline).toHaveBeenCalledExactlyOnceWith(mocks.transaction, expect.any(Function));
    expect(mocks.lockCurrentSecurityVersion).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });
});
