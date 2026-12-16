// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  isAppAdmin: vi.fn(),
  limit: vi.fn(),
  read: vi.fn(),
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

const url = "http://arrivo.test/api/v1/admin/security/mfa-policy";

function put(body: unknown, contentType: string | null = "application/json") {
  return PUT(
    new Request(url, {
      method: "PUT",
      headers: {
        "x-arrivo-client": "web",
        "sec-fetch-site": "same-origin",
        ...(contentType ? { "content-type": contentType } : {}),
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({}) }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ userId: "admin", sessionVersion: 1 });
  mocks.isAppAdmin.mockResolvedValue(true);
  mocks.save.mockResolvedValue({ status: "ok", required: true });
});

it("saves the instance policy and revalidates three paths", async () => {
  const response = await put({ required: true, expected: false });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ required: true });
  expect(mocks.save).toHaveBeenCalledWith(
    expect.anything(),
    { id: "admin", sessionVersion: 1 },
    true,
    false,
    undefined
  );
  expect(mocks.revalidatePath.mock.calls).toEqual([["/admin/security"], ["/admin/users"], ["/profile"]]);
});

it("answers stale 409 conflict with stale: true", async () => {
  mocks.save.mockResolvedValue({ status: "stale" });
  const response = await put({ required: true, expected: false });
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatchObject({ code: "conflict", stale: true });
});

it("answers a store invalid result 422", async () => {
  mocks.save.mockResolvedValue({ status: "invalid" });
  const response = await put({ required: true, expected: false });
  expect(response.status).toBe(422);
  expect((await response.json()).error.code).toBe("validation_failed");
});

it("answers an admin demoted under the lock 403 forbidden without requiredRole", async () => {
  mocks.save.mockResolvedValue({ status: "forbidden" });
  const response = await put({ required: true, expected: false });
  expect(response.status).toBe(403);
  expect((await response.json()).error).not.toHaveProperty("requiredRole");
});

it.each([
  ["a throwing store", () => mocks.save.mockRejectedValue(new Error("db"))],
  ["an unavailable result", () => mocks.save.mockResolvedValue({ status: "unavailable" })],
])("answers %s 503 mfa_policy_unavailable", async (_name, arrange) => {
  arrange();
  const response = await put({ required: true, expected: false });
  expect(response.status).toBe(503);
  expect((await response.json()).error.code).toBe("mfa_policy_unavailable");
});

it("answers requiring MFA without an encryption key 503 key_unavailable", async () => {
  mocks.save.mockResolvedValue({ status: "key-unavailable" });
  const response = await put({ required: true, expected: false });
  expect(response.status).toBe(503);
  expect((await response.json()).error.code).toBe("key_unavailable");
});

it("answers a non-admin 403 forbidden and saves nothing", async () => {
  mocks.isAppAdmin.mockResolvedValue(false);
  const response = await put({ required: true, expected: false });
  expect(response.status).toBe(403);
  const body = await response.json();
  expect(body.error.code).toBe("forbidden");
  expect(body.error).not.toHaveProperty("requiredRole");
  expect(mocks.save).not.toHaveBeenCalled();
});

it.each([
  [{ required: "yes", expected: false }],
  [{ required: true }],
  [{ required: true, expected: false, extra: 1 }],
])("answers the bad body %j 422", async (body) => {
  const response = await put(body);
  expect(response.status).toBe(422);
  expect(mocks.save).not.toHaveBeenCalled();
});
