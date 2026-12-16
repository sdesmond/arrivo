// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ resolveSessionUser: vi.fn(), isAppAdmin: vi.fn() }));
vi.mock("@/lib/db-session", () => ({ resolveSessionUser: mocks.resolveSessionUser }));
vi.mock("@/lib/app-roles", () => ({ isAppAdmin: mocks.isAppAdmin }));

import { GET } from "./route";

function get() {
  return GET(
    new Request("http://arrivo.test/api/v1/me/app-role", {
      headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin" },
    }),
    { params: Promise.resolve({}) }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveSessionUser.mockResolvedValue({ id: "current-user" });
});

it.each([true, false])("returns only the caller's current admin flag (%s) without caching", async (isAdmin) => {
  mocks.isAppAdmin.mockResolvedValue(isAdmin);
  const response = await get();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ isAdmin });
  expect(mocks.isAppAdmin).toHaveBeenCalledWith("current-user");
});

it.each([
  ["a signed-out caller", null, 401, "unauthenticated"],
  [
    "a session owing MFA enrollment",
    { id: "current-user", mfaEnrollmentRequired: true },
    403,
    "mfa_enrollment_required",
  ],
] as const)("refuses %s without reading the role", async (_label, session, status, code) => {
  mocks.resolveSessionUser.mockResolvedValue(session);
  const response = await get();
  expect(response.status).toBe(status);
  expect((await response.json()).error.code).toBe(code);
  expect(mocks.isAppAdmin).not.toHaveBeenCalled();
});

it("answers a failed role lookup 500 without a role", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.isAppAdmin.mockRejectedValue(new Error("database unavailable"));
  const response = await get();
  expect(response.status).toBe(500);
  expect(await response.json()).not.toHaveProperty("isAdmin");
});
