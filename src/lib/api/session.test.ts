import { beforeEach, expect, it, vi } from "vitest";

const { signOut, endDatabaseSession } = vi.hoisted(() => ({ signOut: vi.fn(), endDatabaseSession: vi.fn() }));
vi.mock("@/auth", () => ({ signOut }));
vi.mock("@/lib/db-session", () => ({ endDatabaseSession }));
import { endApiSession } from "./session";

beforeEach(() => {
  vi.clearAllMocks();
  endDatabaseSession.mockResolvedValue(undefined);
});

it("ends the session without a redirect and says where the client goes next", async () => {
  signOut.mockResolvedValue({ redirect: "/sign-in" });
  await expect(endApiSession("/sign-in?notice=signed-out-everywhere")).resolves.toEqual({
    signedOut: true,
    redirectTo: "/sign-in?notice=signed-out-everywhere",
  });
  expect(signOut).toHaveBeenCalledExactlyOnceWith({ redirect: false });
  expect(endDatabaseSession).toHaveBeenCalledTimes(1);
});

it("still answers a committed operation when the database session cannot be ended", async () => {
  endDatabaseSession.mockRejectedValueOnce(new Error("db down"));
  await expect(endApiSession()).resolves.toEqual({ signedOut: true, redirectTo: "/sign-in" });
  expect(signOut).toHaveBeenCalledExactlyOnceWith({ redirect: false });
});

it("defaults to the plain sign-in page", async () => {
  signOut.mockResolvedValue({ redirect: "/sign-in" });
  await expect(endApiSession()).resolves.toEqual({ signedOut: true, redirectTo: "/sign-in" });
});

it("does not report success when ending the session fails", async () => {
  signOut.mockRejectedValue(new Error("boom"));
  await expect(endApiSession()).rejects.toThrow("boom");
});
