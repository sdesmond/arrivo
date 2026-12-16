// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  isAppAdmin: vi.fn(),
  limit: vi.fn(),
  save: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("@/lib/api/auth", async (original) => {
  const actual = await original<typeof import("@/lib/api/auth")>();
  return { ...actual, requireApiUser: mocks.user };
});
vi.mock("@/lib/app-roles", () => ({ isAppAdmin: mocks.isAppAdmin }));
vi.mock("@/lib/rate-limit", async (original) => ({
  ...(await original<typeof import("@/lib/rate-limit")>()),
  assertWithinRateLimit: mocks.limit,
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/mfa-policy", () => ({ saveMfaPolicy: mocks.save }));

import { PUT } from "./route";
import { ApiError } from "@/lib/api/errors";

const targetId = "0b0f6e0e-3a5d-4c1c-9f6e-0a1b2c3d4e5f";

function put(body: unknown, id = targetId) {
  return PUT(
    new Request(`http://arrivo.test/api/v1/admin/users/${id}/mfa-requirement`, {
      method: "PUT",
      headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin", "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ userId: "admin", sessionVersion: 1 });
  mocks.isAppAdmin.mockResolvedValue(true);
  mocks.save.mockResolvedValue({ status: "ok", required: true });
});

it("sets the user's requirement through the policy store with the target id", async () => {
  const response = await put({ required: true, expected: false });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ required: true });
  expect(mocks.save).toHaveBeenCalledWith(expect.anything(), { id: "admin", sessionVersion: 1 }, true, false, targetId);
});

it("answers a stale expected 409 conflict with stale: true", async () => {
  mocks.save.mockResolvedValue({ status: "stale" });
  const response = await put({ required: true, expected: true });
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatchObject({ code: "conflict", stale: true });
});

it("answers a non-admin 403 forbidden without requiredRole and saves nothing", async () => {
  mocks.isAppAdmin.mockResolvedValue(false);
  const response = await put({ required: true, expected: false });
  expect(response.status).toBe(403);
  expect((await response.json()).error).not.toHaveProperty("requiredRole");
  expect(mocks.save).not.toHaveBeenCalled();
});

it("answers a signed-out caller 401 unauthenticated", async () => {
  mocks.user.mockRejectedValue(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  expect((await put({ required: true, expected: false })).status).toBe(401);
});

it.each([
  [{ required: "yes", expected: false }],
  [{ required: true }],
  [{ required: true, expected: false, extra: 1 }],
])("answers the bad body %j 422", async (body) => {
  expect((await put(body)).status).toBe(422);
  expect(mocks.save).not.toHaveBeenCalled();
});
