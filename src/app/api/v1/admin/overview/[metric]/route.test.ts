// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  isAppAdmin: vi.fn(),
  limit: vi.fn(),
  readStorageHealth: vi.fn(),
  readUserCounts: vi.fn(),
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
vi.mock("@/lib/overview-readers", () => ({
  readVersion: vi.fn(),
  readDatabaseHealth: vi.fn(),
  readStorageHealth: mocks.readStorageHealth,
  readUploadStorageBytes: vi.fn(),
  readUserCounts: mocks.readUserCounts,
  readTripCount: vi.fn(),
  readDocumentCount: vi.fn(),
  readFailedSignIns: vi.fn(),
  readRecentAdminActions: vi.fn(),
}));

import { GET } from "./route";
import { ApiError } from "@/lib/api/errors";

const checkedAt = "2026-07-01T10:00:00.000Z";

function get(metric: string) {
  return GET(
    new Request(`http://arrivo.test/api/v1/admin/overview/${metric}`, {
      headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin" },
    }),
    { params: Promise.resolve({ metric }) }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ userId: "admin" });
  mocks.isAppAdmin.mockResolvedValue(true);
  mocks.readUserCounts.mockResolvedValue({
    users: { status: "ok", value: 7, checkedAt },
    admins: { status: "ok", value: 2, checkedAt },
    pending: { status: "ok", value: 1, checkedAt },
  });
});

it("returns the metric body to an admin, uncached", async () => {
  const response = await get("users");
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ status: "ok", value: 7, checkedAt });
});

it("answers 200 with an unavailable metric when the reader fails", async () => {
  mocks.readStorageHealth.mockResolvedValue({ status: "unavailable", checkedAt });
  const response = await get("storage");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "unavailable", checkedAt });
});

it("answers 404 not_found for an unknown metric", async () => {
  const response = await get("bogus");
  expect(response.status).toBe(404);
  expect((await response.json()).error.code).toBe("not_found");
});

it("answers a signed-in non-admin 403 forbidden without requiredRole and reads nothing", async () => {
  mocks.isAppAdmin.mockResolvedValue(false);
  const response = await get("users");
  expect(response.status).toBe(403);
  const body = await response.json();
  expect(body.error.code).toBe("forbidden");
  expect(body.error).not.toHaveProperty("requiredRole");
  expect(mocks.readUserCounts).not.toHaveBeenCalled();
});

it("answers a signed-out caller 401 unauthenticated", async () => {
  mocks.user.mockRejectedValue(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  const response = await get("users");
  expect(response.status).toBe(401);
  expect((await response.json()).error.code).toBe("unauthenticated");
  expect(mocks.isAppAdmin).not.toHaveBeenCalled();
});
