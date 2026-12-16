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
vi.mock("@/lib/password-policy-store", () => ({
  readPasswordPolicyForAdmin: mocks.read,
  savePasswordPolicy: mocks.save,
}));

import { GET, PUT } from "./route";

const policy = { minLength: 12, maxLength: 128, minUppercase: 1, minNumbers: 1, minSpecial: 0 };
const url = "http://arrivo.test/api/v1/admin/security/password-policy";
const headers = { "x-arrivo-client": "web", "sec-fetch-site": "same-origin" };

function get() {
  return GET(new Request(url, { headers }), { params: Promise.resolve({}) });
}

function put(body: unknown, contentType: string | null = "application/json") {
  return PUT(
    new Request(url, {
      method: "PUT",
      headers: { ...headers, ...(contentType ? { "content-type": contentType } : {}) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({}) }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ userId: "admin", sessionVersion: 1 });
  mocks.isAppAdmin.mockResolvedValue(true);
  mocks.read.mockResolvedValue({ status: "ok", policy });
  mocks.save.mockResolvedValue({ status: "ok", policy });
});

it("reads the saved rules for an admin", async () => {
  const response = await get();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual(policy);
});

it("saves the rules and revalidates the Security tab", async () => {
  const response = await put({ policy, expected: policy });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(policy);
  expect(mocks.save).toHaveBeenCalledWith(expect.anything(), { id: "admin", sessionVersion: 1 }, policy, policy);
  expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/security");
});

it("answers a stale save 409 conflict with stale: true", async () => {
  mocks.save.mockResolvedValue({ status: "stale" });
  const response = await put({ policy, expected: policy });
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatchObject({ code: "conflict", stale: true });
});

it("answers broken rules 422 validation_failed keyed by field", async () => {
  mocks.save.mockResolvedValue({ status: "invalid", error: "Too short.", field: "minLength" });
  const response = await put({ policy, expected: policy });
  expect(response.status).toBe(422);
  expect((await response.json()).error).toMatchObject({
    code: "validation_failed",
    fields: { minLength: ["Too short."] },
  });
});

it("answers a store that lost admin access 403 forbidden without requiredRole", async () => {
  mocks.save.mockResolvedValue({ status: "forbidden" });
  const response = await put({ policy, expected: policy });
  expect(response.status).toBe(403);
  expect((await response.json()).error).not.toHaveProperty("requiredRole");
});

it("answers a demoted admin's read 403 forbidden", async () => {
  mocks.read.mockResolvedValue({ status: "forbidden" });
  expect((await get()).status).toBe(403);
});

it.each([
  ["read", () => get(), () => mocks.read.mockRejectedValue(new Error("db"))],
  ["save", () => put({ policy, expected: policy }), () => mocks.save.mockRejectedValue(new Error("db"))],
  ["unavailable read", () => get(), () => mocks.read.mockResolvedValue({ status: "unavailable" })],
])("answers an unreadable store on %s 503 password_policy_unavailable", async (_name, call, arrange) => {
  arrange();
  const response = await call();
  expect(response.status).toBe(503);
  expect((await response.json()).error.code).toBe("password_policy_unavailable");
});

it("answers a non-admin 403 forbidden on both methods and touches nothing", async () => {
  mocks.isAppAdmin.mockResolvedValue(false);
  for (const response of [await get(), await put({ policy, expected: policy })]) {
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body.error.code).toBe("forbidden");
    expect(body.error).not.toHaveProperty("requiredRole");
  }
  expect(mocks.read).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
});

it.each([
  [{ policy, expected: policy, extra: 1 }, 422],
  ["not json", 400],
])("answers the bad body %j %i", async (body, status) => {
  const response = await put(body);
  expect(response.status).toBe(status);
  expect(mocks.save).not.toHaveBeenCalled();
});
