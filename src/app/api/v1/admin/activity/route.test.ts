// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: vi.fn(), isAdmin: vi.fn(), read: vi.fn(), database: {} }));
vi.mock("@/db", () => ({ db: mocks.database }));
vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/activity-queries", async (original) => ({
  ...(await original<typeof import("@/lib/activity-queries")>()),
  readActivityPage: mocks.read,
}));
vi.mock("@/lib/api/auth", async (original) => ({
  ...(await original<typeof import("@/lib/api/auth")>()),
  requireApiUser: mocks.user,
}));
vi.mock("@/lib/app-roles", () => ({ isAppAdmin: mocks.isAdmin }));
vi.mock("@/lib/rate-limit", async (original) => ({
  ...(await original<typeof import("@/lib/rate-limit")>()),
  assertWithinRateLimit: vi.fn(),
}));
import { ApiError } from "@/lib/api/errors";
import { encodeActivityCursor } from "@/lib/activity-queries";

const actor = { userId: "admin" };
const context = { params: Promise.resolve({}) };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.user.mockResolvedValue(actor);
  mocks.isAdmin.mockResolvedValue(true);
});

import { GET } from "./route";

function get(query = "") {
  return GET(
    new Request("http://arrivo.test/api/v1/admin/activity" + query, {
      headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin" },
    }),
    context
  );
}

it("passes decoded GET query fields to the store and returns the page", async () => {
  const loadedAt = "2026-10-26T12:00:00.000Z";
  const cursor = encodeActivityCursor(new Date(loadedAt), "22222222-2222-4222-8222-222222222222");
  const page = { events: [], actors: [], loadedAt, nextCursor: cursor };
  const filters = { type: "sign_in", cursor, from: loadedAt };
  mocks.read.mockResolvedValue({ status: "ok", ...page });
  const response = await get(`?${new URLSearchParams(filters)}`);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(page);
  expect(mocks.read).toHaveBeenCalledWith(mocks.database, actor.userId, filters);
});

it.each(["?actorId=invalid", "?from=not-an-instant", "?type=unknown", "?cursor=", "?cursor=broken"])(
  "rejects malformed query %s before calling the store",
  async (query) => {
    const response = await get(query);
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("validation_failed");
    expect(mocks.read).not.toHaveBeenCalled();
  }
);

it("returns a safe denial or unavailable response when the Activity store fails after authorization", async () => {
  mocks.read.mockResolvedValueOnce({ status: "forbidden" }).mockRejectedValueOnce(new Error("private store detail"));
  const denied = await get();
  expect(denied.status).toBe(403);
  expect((await denied.json()).error.code).toBe("forbidden");
  const unavailable = await get();
  expect(unavailable.status).toBe(503);
  expect(await unavailable.json()).toMatchObject({ error: { code: "activity_unavailable" } });
});

it("denies signed-out callers and members without reading a page", async () => {
  mocks.user.mockRejectedValueOnce(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in" }));
  expect((await get()).status).toBe(401);
  mocks.isAdmin.mockResolvedValue(false);
  const response = await get();
  expect(response.status).toBe(403);
  expect((await response.json()).error.code).toBe("forbidden");
  expect(mocks.read).not.toHaveBeenCalled();
});
