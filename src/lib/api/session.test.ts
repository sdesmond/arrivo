import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { endBrowserSession, abandonBrowserSession } = vi.hoisted(() => ({
  endBrowserSession: vi.fn(),
  abandonBrowserSession: vi.fn(),
}));
vi.mock("@/lib/db-session", () => ({ endBrowserSession, abandonBrowserSession }));
import { endApiSession } from "./session";

beforeEach(() => {
  vi.clearAllMocks();
  endBrowserSession.mockResolvedValue(undefined);
  abandonBrowserSession.mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

it("ends the browser's session and says where the client goes next", async () => {
  await expect(endApiSession("/sign-in?notice=signed-out-everywhere")).resolves.toEqual({
    signedOut: true,
    redirectTo: "/sign-in?notice=signed-out-everywhere",
  });
  expect(endBrowserSession).toHaveBeenCalledOnce();
  expect(abandonBrowserSession).not.toHaveBeenCalled();
  expect(console.error).not.toHaveBeenCalled();
});

it("defaults to the plain sign-in page", async () => {
  await expect(endApiSession()).resolves.toEqual({ signedOut: true, redirectTo: "/sign-in" });
});

it("still answers a committed operation and expires the cookies when ending the session fails", async () => {
  endBrowserSession.mockRejectedValue(new TypeError("token-hash-in-message"));
  await expect(endApiSession()).resolves.toEqual({ signedOut: true, redirectTo: "/sign-in" });
  expect(abandonBrowserSession).toHaveBeenCalledOnce();
  // Only the error's name: a failed delete's message carries the session token hash.
  expect(console.error).toHaveBeenCalledExactlyOnceWith("[session] Ending the session failed (TypeError)");
});

it("still answers when the cookies cannot be expired either", async () => {
  endBrowserSession.mockRejectedValue(new Error("db down"));
  abandonBrowserSession.mockRejectedValue("no cookie jar");
  await expect(endApiSession()).resolves.toEqual({ signedOut: true, redirectTo: "/sign-in" });
  expect(console.error).toHaveBeenLastCalledWith("[session] Expiring the session cookies failed (UnknownError)");
});
