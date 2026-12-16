// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  isAppAdmin: vi.fn(),
  limit: vi.fn(),
  previewAccountDeletionAsAdmin: vi.fn(),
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
vi.mock("@/lib/account-deletion-admin", () => ({
  previewAccountDeletionAsAdmin: mocks.previewAccountDeletionAsAdmin,
  deleteAccountAsAdmin: vi.fn(),
}));
vi.mock("@/lib/account-deletion-effects", () => ({ runAccountDeletionEffects: vi.fn() }));
vi.mock("@/lib/api/session", () => ({ endApiSession: vi.fn() }));

import { GET } from "./route";
import { AdminDeletionFailure } from "@/data/types";
import { ApiError } from "@/lib/api/errors";

const targetId = "0b0f6e0e-3a5d-4c1c-9f6e-0a1b2c3d4e5f";
const preview = {
  userId: targetId,
  username: "sam",
  setupComplete: true,
  transferredTripCount: 1,
  deletedTripCount: 0,
  fingerprint: "fp-1",
};

function get(id = targetId) {
  return GET(
    new Request(`http://arrivo.test/api/v1/admin/users/${id}/deletion`, {
      headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin" },
    }),
    { params: Promise.resolve({ id }) }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ userId: "admin", sessionVersion: 1 });
  mocks.isAppAdmin.mockResolvedValue(true);
  mocks.previewAccountDeletionAsAdmin.mockResolvedValue({ ok: true, preview });
});

it("returns the preview to an admin, uncached, and writes nothing", async () => {
  const response = await get();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual(preview);
  expect(mocks.revalidatePath).not.toHaveBeenCalled();
});

it("answers a missing target 409 conflict with stale: true", async () => {
  mocks.previewAccountDeletionAsAdmin.mockResolvedValue({ ok: false, reason: AdminDeletionFailure.Changed });
  const response = await get();
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatchObject({ code: "conflict", stale: true });
});

it("answers the last admin 409 conflict without stale", async () => {
  mocks.previewAccountDeletionAsAdmin.mockResolvedValue({ ok: false, reason: AdminDeletionFailure.LastAdmin });
  const response = await get();
  expect(response.status).toBe(409);
  const body = await response.json();
  expect(body.error.code).toBe("conflict");
  expect(body.error).not.toHaveProperty("stale");
});

it("answers a store that lost admin access 403 forbidden without requiredRole", async () => {
  mocks.previewAccountDeletionAsAdmin.mockResolvedValue({ ok: false, reason: AdminDeletionFailure.Forbidden });
  const response = await get();
  expect(response.status).toBe(403);
  const body = await response.json();
  expect(body.error.code).toBe("forbidden");
  expect(body.error).not.toHaveProperty("requiredRole");
});

it.each([
  [AdminDeletionFailure.AppUnavailable, "app_unavailable"],
  [AdminDeletionFailure.Retry, "retry_later"],
])("maps %s to 503 %s", async (reason, code) => {
  mocks.previewAccountDeletionAsAdmin.mockResolvedValue({ ok: false, reason });
  const response = await get();
  expect(response.status).toBe(503);
  expect((await response.json()).error.code).toBe(code);
});

it("answers a non-admin 403 forbidden and reads nothing", async () => {
  mocks.isAppAdmin.mockResolvedValue(false);
  const response = await get();
  expect(response.status).toBe(403);
  const body = await response.json();
  expect(body.error.code).toBe("forbidden");
  expect(body.error).not.toHaveProperty("requiredRole");
  expect(mocks.previewAccountDeletionAsAdmin).not.toHaveBeenCalled();
});

it("answers a signed-out caller 401 unauthenticated", async () => {
  mocks.user.mockRejectedValue(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  const response = await get();
  expect(response.status).toBe(401);
  expect(mocks.isAppAdmin).not.toHaveBeenCalled();
});

it("answers a malformed id 422 validation_failed", async () => {
  const response = await get("not-a-uuid");
  expect(response.status).toBe(422);
  expect((await response.json()).error.code).toBe("validation_failed");
  expect(mocks.previewAccountDeletionAsAdmin).not.toHaveBeenCalled();
});
