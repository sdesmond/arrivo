// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  isAppAdmin: vi.fn(),
  addUser: vi.fn(),
  recordActivity: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("@/lib/api/auth", async (original) => {
  const actual = await original<typeof import("@/lib/api/auth")>();
  return { ...actual, requireApiUser: mocks.user };
});
vi.mock("@/lib/app-roles", () => ({ isAppAdmin: mocks.isAppAdmin }));
vi.mock("@/lib/rate-limit", async (original) => ({
  ...(await original<typeof import("@/lib/rate-limit")>()),
  assertWithinRateLimit: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/account-creation", () => ({ addUser: mocks.addUser }));
vi.mock("@/lib/activity", () => ({ recordActivity: mocks.recordActivity }));

import { POST } from "./route";
import { AddUserFailure } from "@/data/types";
import { ApiError } from "@/lib/api/errors";

const context = { params: Promise.resolve({}) };

function post(body: unknown, extraHeaders: Record<string, string> = {}) {
  return POST(
    new Request("http://arrivo.test/api/v1/admin/users", {
      method: "POST",
      headers: {
        "x-arrivo-client": "web",
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
        ...extraHeaders,
      },
      body: JSON.stringify(body),
    }),
    context
  );
}

const added = {
  ok: true,
  userId: "123e4567-e89b-42d3-a456-426614174000",
  username: "alex.q",
  token: "secret-token",
  expiresAt: "2026-12-06T00:00:00.000Z",
  actor: { id: "admin", username: "ada" },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXTAUTH_URL", "https://arrivo.example");
  mocks.user.mockResolvedValue({ userId: "admin", sessionVersion: 1 });
  mocks.isAppAdmin.mockResolvedValue(true);
  mocks.addUser.mockResolvedValue(added);
});
afterEach(() => vi.unstubAllEnvs());

it("adds the account and answers the one-time setup link with two events", async () => {
  const response = await post({ username: "Alex.Q" });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({
    userId: "123e4567-e89b-42d3-a456-426614174000",
    username: "alex.q",
    setupUrl: "https://arrivo.example/account-setup/open?token=secret-token",
    expiresAt: added.expiresAt,
  });
  expect(mocks.addUser).toHaveBeenCalledWith(
    expect.anything(),
    { id: "admin", sessionVersion: 1 },
    { username: "Alex.Q" }
  );
  expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/users");
  expect(mocks.recordActivity).toHaveBeenCalledTimes(2);
});

it("answers a duplicate 409 conflict", async () => {
  mocks.addUser.mockResolvedValue({ ok: false, reason: AddUserFailure.UsernameTaken });
  const response = await post({ username: "alex.q" });
  expect(response.status).toBe(409);
  expect((await response.json()).error.code).toBe("conflict");
  expect(mocks.recordActivity).not.toHaveBeenCalled();
});

it("answers an invalid username 422 with fields.username", async () => {
  mocks.addUser.mockResolvedValue({ ok: false, reason: AddUserFailure.InvalidUsername, message: "Enter a username." });
  const response = await post({ username: "!" });
  expect(response.status).toBe(422);
  const body = await response.json();
  expect(body.error.code).toBe("validation_failed");
  expect(body.error.fields.username).toEqual(["Enter a username."]);
});

it("answers 503 origin_unavailable and writes nothing without a trusted origin", async () => {
  vi.stubEnv("NEXTAUTH_URL", "");
  vi.stubEnv("AUTH_URL", "");
  const response = await post({ username: "alex.q" });
  expect(response.status).toBe(503);
  expect((await response.json()).error.code).toBe("origin_unavailable");
  expect(mocks.addUser).not.toHaveBeenCalled();
});

it.each([
  [AddUserFailure.Forbidden, 403, "forbidden"],
  [AddUserFailure.AppUnavailable, 503, "app_unavailable"],
  [AddUserFailure.Retry, 503, "retry_later"],
])("maps the store refusal %s to %s %s", async (reason, status, code) => {
  mocks.addUser.mockResolvedValue({ ok: false, reason });
  const response = await post({ username: "alex.q" });
  expect(response.status).toBe(status);
  const body = await response.json();
  expect(body.error.code).toBe(code);
  expect(body.error).not.toHaveProperty("requiredRole");
});

it("answers a non-admin 403 forbidden without requiredRole and adds nothing", async () => {
  mocks.isAppAdmin.mockResolvedValue(false);
  const response = await post({ username: "alex.q" });
  expect(response.status).toBe(403);
  const body = await response.json();
  expect(body.error.code).toBe("forbidden");
  expect(body.error).not.toHaveProperty("requiredRole");
  expect(mocks.addUser).not.toHaveBeenCalled();
});

it("answers a signed-out caller 401", async () => {
  mocks.user.mockRejectedValue(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  const response = await post({ username: "alex.q" });
  expect(response.status).toBe(401);
  expect(mocks.addUser).not.toHaveBeenCalled();
});

it("refuses an Idempotency-Key with 400 bad_request and adds nothing", async () => {
  const response = await post({ username: "alex.q" }, { "idempotency-key": "0b0f6e0e-3a5d-4c1c-9f6e-0a1b2c3d4e5f" });
  expect(response.status).toBe(400);
  expect((await response.json()).error.code).toBe("bad_request");
  expect(mocks.addUser).not.toHaveBeenCalled();
});

it.each([[{}], [{ username: 5 }], [{ username: "alex", extra: true }]])("answers the bad body %j 422", async (body) => {
  const response = await post(body);
  expect(response.status).toBe(422);
  expect(mocks.addUser).not.toHaveBeenCalled();
});
