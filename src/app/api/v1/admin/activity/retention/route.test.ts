// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: vi.fn(), isAdmin: vi.fn(), read: vi.fn(), save: vi.fn() }));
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

const actor = { userId: "admin" };
const context = { params: Promise.resolve({}) };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.user.mockResolvedValue(actor);
  mocks.isAdmin.mockResolvedValue(true);
});

vi.mock("@/lib/services/admin-activity", () => ({
  readActivityRetentionAsAdmin: mocks.read,
  saveActivityRetentionAsAdmin: mocks.save,
}));
import { GET, PUT } from "./route";

const url = "http://arrivo.test/api/v1/admin/activity/retention";
const valid = { days: 30, expectedDays: 90 };

function put(input: unknown, contentType = "application/json", extraHeaders: Record<string, string> = {}) {
  return PUT(
    new Request(url, {
      method: "PUT",
      headers: {
        "content-type": contentType,
        "x-arrivo-client": "web",
        "sec-fetch-site": "same-origin",
        ...extraHeaders,
      },
      body: JSON.stringify(input),
    }),
    context
  );
}

it("returns the current inspection on GET", async () => {
  const inspection = { days: 90, expired: false, checkedAt: "2026-10-26T12:00:00.000Z" };
  mocks.read.mockResolvedValue(inspection);
  const response = await GET(
    new Request(url, {
      headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin" },
    }),
    context
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(inspection);
  expect(mocks.read).toHaveBeenCalledWith(actor);
});

it("returns committed days on PUT", async () => {
  mocks.save.mockResolvedValue({ days: 30 });
  const response = await put(valid);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ days: 30 });
  expect(mocks.save).toHaveBeenCalledWith(actor, valid);
});

it("returns the stale conflict reported by the service", async () => {
  mocks.save.mockRejectedValue(new ApiError({ status: 409, code: "conflict", message: "Stale", stale: true }));
  const response = await put(valid);
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatchObject({ code: "conflict", stale: true });
});

it.each([{ days: 45, expectedDays: 90 }, { days: 30 }, { days: "30", expectedDays: 90 }])(
  "rejects invalid body %j before saving",
  async (body) => {
    const response = await put(body);
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("validation_failed");
    expect(mocks.save).not.toHaveBeenCalled();
  }
);

it("requires JSON and refuses replay keys before saving", async () => {
  expect((await put(valid, "text/plain")).status).toBe(403);
  expect((await put(valid, "application/json", { "Idempotency-Key": "activity-save" })).status).toBe(400);
  expect(mocks.save).not.toHaveBeenCalled();
});
