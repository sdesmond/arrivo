import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignInNotice } from "@/data/types";

const mocks = vi.hoisted(() => ({
  transaction: { id: "transaction" },
  lockCurrentSecurityVersion: vi.fn(),
  bumpSessionVersion: vi.fn(),
  endApiSession: vi.fn(),
  forgetTrustedDevice: vi.fn(),
}));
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
import { removeTrustedDevice, signOutEverywhere } from "./account-security";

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
