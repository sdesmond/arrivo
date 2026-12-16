import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { signOutAndLeave } from "./sign-out";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const fetchMock = vi.fn<typeof fetch>();
const assign = vi.fn();
const failure = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("location", { assign });
});
afterEach(() => vi.unstubAllGlobals());

describe("signOutAndLeave", () => {
  it("deletes the session and leaves with a full navigation to where the server says", async () => {
    fetchMock.mockResolvedValue(Response.json({ signedOut: true, redirectTo: "/sign-in?notice=x" }));
    await expect(signOutAndLeave()).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "/api/v1/auth/session",
      expect.objectContaining({
        method: "DELETE",
        body: "{}",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Arrivo-Client": "web" },
      })
    );
    expect(assign).toHaveBeenCalledExactlyOnceWith("/sign-in?notice=x");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    ["an unexpected body", () => Response.json({})],
    ["an off-site path", () => Response.json({ signedOut: true, redirectTo: "//evil.example" })],
    ["a body that is not JSON", () => new Response("<html>")],
    ["an ended session", () => failure(401, "unauthenticated", "Sign in to continue.")],
    ["a bare 401", () => new Response("denied", { status: 401 })],
  ])("goes to sign-in on %s", async (_label, response) => {
    fetchMock.mockResolvedValue(response());
    await expect(signOutAndLeave()).resolves.toBe(true);
    expect(assign).toHaveBeenCalledExactlyOnceWith("/sign-in");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    ["a server failure", () => Promise.resolve(failure(500, "server_error", "Something broke.")), "Something broke."],
    ["a refused origin", () => Promise.resolve(failure(403, "forbidden", "Not allowed.")), "Not allowed."],
    ["a network failure", () => Promise.reject(new TypeError("offline")), "Could not reach the server. Try again."],
  ])("stays and shows the error on %s", async (_label, response, message) => {
    fetchMock.mockImplementation(response);
    await expect(signOutAndLeave()).resolves.toBe(false);
    expect(assign).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(message);
  });
});
