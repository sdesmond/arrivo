// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ resolveSessionUser: vi.fn(), isAppAdmin: vi.fn(), getAvailableUpdate: vi.fn() }));
vi.mock("@/lib/db-session", () => ({ resolveSessionUser: mocks.resolveSessionUser }));
vi.mock("@/lib/app-roles", () => ({ isAppAdmin: mocks.isAppAdmin }));
vi.mock("@/lib/update-check", () => ({ getAvailableUpdate: mocks.getAvailableUpdate }));

import { GET } from "./route";

const update = { version: "1.0.0", url: "https://github.com/sdesmond/arrivo/releases/tag/v1.0.0" };

function get() {
  return GET(
    new Request("http://arrivo.test/api/v1/admin/update-status", {
      headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin" },
    }),
    { params: Promise.resolve({}) }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveSessionUser.mockResolvedValue({ id: "current-user" });
  mocks.isAppAdmin.mockResolvedValue(true);
});

it.each([update, null])("answers an admin with the available update (%o) without caching", async (available) => {
  mocks.getAvailableUpdate.mockResolvedValue(available);
  const response = await get();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ update: available });
  expect(mocks.isAppAdmin).toHaveBeenCalledWith("current-user");
});

it("refuses a member 403 without checking for updates", async () => {
  mocks.isAppAdmin.mockResolvedValue(false);
  const response = await get();
  expect(response.status).toBe(403);
  expect((await response.json()).error.code).toBe("forbidden");
  expect(mocks.getAvailableUpdate).not.toHaveBeenCalled();
});

it("refuses a signed-out caller 401 without checking for updates", async () => {
  mocks.resolveSessionUser.mockResolvedValue(null);
  const response = await get();
  expect(response.status).toBe(401);
  expect((await response.json()).error.code).toBe("unauthenticated");
  expect(mocks.getAvailableUpdate).not.toHaveBeenCalled();
});
