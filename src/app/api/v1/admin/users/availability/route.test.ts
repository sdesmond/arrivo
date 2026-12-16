// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: vi.fn(), isAppAdmin: vi.fn(), listAppUsers: vi.fn() }));
vi.mock("@/lib/api/auth", async (original) => {
  const actual = await original<typeof import("@/lib/api/auth")>();
  return { ...actual, requireApiUser: mocks.user };
});
vi.mock("@/lib/app-roles", () => ({ isAppAdmin: mocks.isAppAdmin }));
vi.mock("@/lib/rate-limit", async (original) => ({
  ...(await original<typeof import("@/lib/rate-limit")>()),
  assertWithinRateLimit: vi.fn(),
}));
vi.mock("@/lib/app-users", () => ({ listAppUsers: mocks.listAppUsers }));

import { GET } from "./route";
import { ApiError } from "@/lib/api/errors";

const context = { params: Promise.resolve({}) };

function get(query = "") {
  return GET(
    new Request(`http://arrivo.test/api/v1/admin/users/availability${query}`, {
      headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin" },
    }),
    context
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ userId: "admin", sessionVersion: 1 });
  mocks.isAppAdmin.mockResolvedValue(true);
  mocks.listAppUsers.mockResolvedValue([{ username: "alex.q" }]);
});

it("compares the normalized name", async () => {
  const taken = await get(`?${new URLSearchParams({ username: " Alex.Q " })}`);
  expect(taken.status).toBe(200);
  expect(taken.headers.get("cache-control")).toBe("no-store");
  expect(await taken.json()).toEqual({ available: false });
  const free = await get("?username=sam");
  expect(await free.json()).toEqual({ available: true });
});

it("answers a missing or empty username 422", async () => {
  for (const query of ["", "?username="]) {
    const response = await get(query);
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("validation_failed");
  }
});

it("answers a non-admin 403 forbidden without requiredRole", async () => {
  mocks.isAppAdmin.mockResolvedValue(false);
  const response = await get("?username=sam");
  expect(response.status).toBe(403);
  const body = await response.json();
  expect(body.error.code).toBe("forbidden");
  expect(body.error).not.toHaveProperty("requiredRole");
  expect(mocks.listAppUsers).not.toHaveBeenCalled();
});

it("answers a signed-out caller 401", async () => {
  mocks.user.mockRejectedValue(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  expect((await get("?username=sam")).status).toBe(401);
});
