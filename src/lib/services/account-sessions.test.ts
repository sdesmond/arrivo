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
    lockCurrentSession: vi.fn(),
    bumpSessionVersion: vi.fn(),
    endApiSession: vi.fn(),
    currentSessionTokenHash: vi.fn(),
    listUserSessions: vi.fn(),
    deleteUserSession: vi.fn(),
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
  lockCurrentSession: mocks.lockCurrentSession,
  bumpSessionVersion: mocks.bumpSessionVersion,
}));
vi.mock("@/lib/request-deadline", () => ({ guardTransactionDeadline: mocks.guardTransactionDeadline }));
vi.mock("@/lib/api/session", () => ({ endApiSession: mocks.endApiSession }));
vi.mock("@/lib/user-sessions", () => ({
  currentSessionTokenHash: mocks.currentSessionTokenHash,
  listUserSessions: mocks.listUserSessions,
  deleteUserSession: mocks.deleteUserSession,
}));
import { cookies } from "next/headers";
import { db } from "@/db";
import { RequestDeadlineError } from "@/lib/services/request-deadline-error";
import { listSessions, removeSession, signOutEverywhere } from "./account-sessions";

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

it("bumps the session version under the lock, then ends this session", async () => {
  const actor = { userId: "user-1", sessionVersion: 2, sessionId: "session-row-1" };
  await expect(signOutEverywhere(actor)).resolves.toEqual(ENDED);
  expect(mocks.lockCurrentSession).toHaveBeenCalledWith(mocks.transaction, actor);
  expect(mocks.bumpSessionVersion).toHaveBeenCalledExactlyOnceWith("user-1", mocks.transaction);
  expect(mocks.endApiSession).toHaveBeenCalledExactlyOnceWith(ENDED.redirectTo);
});

it("answers 401 and changes nothing when the session was revoked after authentication", async () => {
  mocks.lockCurrentSession.mockResolvedValue(false);
  await expect(signOutEverywhere({ userId: "user-1", sessionVersion: 1 })).rejects.toMatchObject({
    status: 401,
    code: "unauthenticated",
  });
  expect(mocks.bumpSessionVersion).not.toHaveBeenCalled();
  expect(mocks.endApiSession).not.toHaveBeenCalled();
});

it("refuses an actor without a session identity", async () => {
  mocks.lockCurrentSession.mockImplementation(async (_transaction, { sessionId }) => sessionId !== undefined);
  await expect(signOutEverywhere({ userId: "user-1" })).rejects.toMatchObject({ status: 401 });
  expect(mocks.lockCurrentSession).toHaveBeenCalledWith(mocks.transaction, { userId: "user-1" });
  expect(mocks.bumpSessionVersion).not.toHaveBeenCalled();
});

describe("listSessions", () => {
  it("lists the actor's sessions marking the one this request signs in with", async () => {
    mocks.currentSessionTokenHash.mockResolvedValue("hash-1");
    mocks.listUserSessions.mockResolvedValue([{ id: "session-1" }]);
    await expect(listSessions({ userId: "user-1", sessionVersion: 2 })).resolves.toEqual([{ id: "session-1" }]);
    expect(mocks.listUserSessions).toHaveBeenCalledExactlyOnceWith("user-1", "hash-1");
  });
});

describe("removeSession", () => {
  const actor = { userId: "user-1", sessionVersion: 2, sessionId: "session-row-1" };
  const SIGNED_OUT = { signedOut: true, redirectTo: "/sign-in" };

  beforeEach(() => mocks.currentSessionTokenHash.mockResolvedValue("hash-1"));

  it("signs out another session under the lock and leaves this one alone", async () => {
    mocks.deleteUserSession.mockResolvedValue({ wasCurrent: false });
    await expect(removeSession(actor, "session-2")).resolves.toBeNull();
    expect(mocks.lockCurrentSession).toHaveBeenCalledWith(mocks.transaction, actor);
    expect(mocks.deleteUserSession).toHaveBeenCalledExactlyOnceWith("user-1", "session-2", "hash-1", mocks.transaction);
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it("ends this session and answers where to go when it removes itself, keeping the device cookie", async () => {
    const jar = { get: vi.fn(), delete: vi.fn(), set: vi.fn() };
    vi.mocked(cookies).mockResolvedValue(jar as never);
    mocks.deleteUserSession.mockResolvedValue({ wasCurrent: true });
    mocks.endApiSession.mockResolvedValue(SIGNED_OUT);
    await expect(removeSession(actor, "session-1")).resolves.toEqual(SIGNED_OUT);
    expect(mocks.endApiSession).toHaveBeenCalledExactlyOnceWith("/sign-in");
    expect(jar.delete).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown or foreign id, since the delete is scoped to the actor", async () => {
    mocks.deleteUserSession.mockResolvedValue(null);
    await expect(removeSession(actor, "someone-elses")).rejects.toMatchObject({ status: 404, code: "not_found" });
    expect(mocks.deleteUserSession).toHaveBeenCalledWith("user-1", "someone-elses", "hash-1", mocks.transaction);
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it("answers 401 and deletes nothing when the session was revoked after authentication", async () => {
    mocks.lockCurrentSession.mockResolvedValue(false);
    await expect(removeSession(actor, "session-1")).rejects.toMatchObject({ status: 401, code: "unauthenticated" });
    expect(mocks.deleteUserSession).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it("keeps the session when the commit fails", async () => {
    mocks.deleteUserSession.mockResolvedValue({ wasCurrent: true });
    const failing = vi.spyOn(db, "transaction").mockImplementationOnce((async (
      callback: (transaction: unknown) => Promise<unknown>
    ) => {
      await callback(mocks.transaction);
      throw new Error("commit failed");
    }) as never);
    await expect(removeSession(actor, "session-1")).rejects.toThrow("commit failed");
    expect(mocks.endApiSession).not.toHaveBeenCalled();
    failing.mockRestore();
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
    ["signOutEverywhere", () => signOutEverywhere(actor)],
    ["removeSession", () => removeSession(actor, "session-1")],
  ])("%s commits only inside the deadline guard", async (_name, run) => {
    mocks.guardTransactionDeadline.mockRejectedValue(new RequestDeadlineError());
    await expect(run()).rejects.toBeInstanceOf(RequestDeadlineError);
    expect(mocks.guardTransactionDeadline).toHaveBeenCalledExactlyOnceWith(mocks.transaction, expect.any(Function));
    expect(mocks.lockCurrentSession).not.toHaveBeenCalled();
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });
});
