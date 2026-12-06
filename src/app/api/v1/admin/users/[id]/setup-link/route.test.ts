// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  isAppAdmin: vi.fn(),
  store: vi.fn(),
  listAppUsers: vi.fn(),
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
vi.mock("@/lib/setup-link-regeneration", () => ({ regenerateSetupLink: mocks.store }));
vi.mock("@/lib/password-reset-issuance", () => ({ issuePasswordReset: vi.fn() }));
vi.mock("@/lib/app-users", () => ({ listAppUsers: mocks.listAppUsers }));
vi.mock("@/lib/activity", () => ({ recordActivity: mocks.recordActivity }));

import { GET, POST } from "./route";
import { ApiError } from "@/lib/api/errors";

const targetId = "0b0f6e0e-3a5d-4c1c-9f6e-0a1b2c3d4e5f";
const issued = {
  ok: true,
  userId: targetId,
  username: "sam",
  token: "secret-token",
  expiresAt: "2026-12-06T00:00:00.000Z",
  actor: { id: "admin", username: "ada" },
};

function call(
  handler: typeof POST,
  method: string,
  id = targetId,
  extraHeaders: Record<string, string> = {},
  path = "PATH"
) {
  return handler(
    new Request(`http://arrivo.test/api/v1/admin/users/${id}/${path}`, {
      method,
      headers: {
        "x-arrivo-client": "web",
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
        ...extraHeaders,
      },
      ...(method === "GET" ? {} : { body: "{}" }),
    }),
    { params: Promise.resolve({ id }) }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXTAUTH_URL", "https://arrivo.example");
  mocks.user.mockResolvedValue({ userId: "admin", sessionVersion: 1 });
  mocks.isAppAdmin.mockResolvedValue(true);
  mocks.store.mockResolvedValue(issued);
});
afterEach(() => vi.unstubAllEnvs());

const post = (id = targetId, extraHeaders: Record<string, string> = {}) =>
  call(POST, "POST", id, extraHeaders, "setup-link");

it("answers the one-time link with no-store and records one identity-only event", async () => {
  const response = await post();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({
    userId: targetId,
    username: "sam",
    setupUrl: "https://arrivo.example/account-setup/open?token=secret-token",
    expiresAt: issued.expiresAt,
  });
  expect(mocks.recordActivity).toHaveBeenCalledOnce();
  expect(JSON.stringify(mocks.recordActivity.mock.calls)).not.toContain("secret-token");
  expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/users");
});

it("answers a stale 409 and records nothing when the target changed", async () => {
  mocks.store.mockResolvedValue({ ok: false, reason: "changed-state" });
  const response = await post();
  expect(response.status).toBe(409);
  const body = await response.json();
  expect(body.error).toMatchObject({ code: "conflict", stale: true });
  expect(mocks.recordActivity).not.toHaveBeenCalled();
});

it.each([
  ["forbidden", 403, "forbidden"],
  ["app-unavailable", 503, "app_unavailable"],
  ["retry", 503, "retry_later"],
])("maps the store refusal %s to %i %s", async (reason, status, code) => {
  mocks.store.mockResolvedValue({ ok: false, reason });
  const response = await post();
  expect(response.status).toBe(status);
  const body = await response.json();
  expect(body.error.code).toBe(code);
  expect(body.error).not.toHaveProperty("requiredRole");
});

it("answers 503 origin_unavailable and writes nothing without a trusted origin", async () => {
  vi.stubEnv("NEXTAUTH_URL", "");
  vi.stubEnv("AUTH_URL", "");
  const response = await post();
  expect(response.status).toBe(503);
  expect((await response.json()).error.code).toBe("origin_unavailable");
  expect(mocks.store).not.toHaveBeenCalled();
});

it("refuses an Idempotency-Key with 400 bad_request and issues nothing", async () => {
  const response = await post(targetId, { "idempotency-key": targetId });
  expect(response.status).toBe(400);
  expect((await response.json()).error.code).toBe("bad_request");
  expect(mocks.store).not.toHaveBeenCalled();
});

it("answers a non-admin 403 forbidden without requiredRole and issues nothing", async () => {
  mocks.isAppAdmin.mockResolvedValue(false);
  const response = await post();
  expect(response.status).toBe(403);
  const body = await response.json();
  expect(body.error.code).toBe("forbidden");
  expect(body.error).not.toHaveProperty("requiredRole");
  expect(mocks.store).not.toHaveBeenCalled();
});

it("answers a signed-out caller 401", async () => {
  mocks.user.mockRejectedValue(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  expect((await post()).status).toBe(401);
  expect(mocks.store).not.toHaveBeenCalled();
});

it("answers a non-uuid id 422", async () => {
  expect((await post("nope")).status).toBe(422);
  expect(mocks.store).not.toHaveBeenCalled();
});

const get = (id = targetId, extraHeaders: Record<string, string> = {}) =>
  call(GET, "GET", id, extraHeaders, "setup-link");

it.each([
  [
    { id: targetId, setupComplete: false, setupExpiresAt: "2026-12-06T00:00:00.000Z" },
    { state: "unfinished", setupExpiresAt: "2026-12-06T00:00:00.000Z" },
  ],
  [{ id: targetId, setupComplete: true }, { state: "completed" }],
  [undefined, { state: "missing" }],
])("reads the target state %j as %j with 200", async (row, expected) => {
  mocks.listAppUsers.mockResolvedValue(row ? [row] : []);
  const response = await get();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ userId: targetId, ...expected });
  expect(mocks.store).not.toHaveBeenCalled();
  expect(mocks.recordActivity).not.toHaveBeenCalled();
});

it("refuses an Idempotency-Key on the read with 400", async () => {
  expect((await get(targetId, { "idempotency-key": targetId })).status).toBe(400);
});

it("answers a non-admin 403 forbidden on the read without requiredRole", async () => {
  mocks.isAppAdmin.mockResolvedValue(false);
  const response = await get();
  expect(response.status).toBe(403);
  expect((await response.json()).error).not.toHaveProperty("requiredRole");
  expect(mocks.listAppUsers).not.toHaveBeenCalled();
});

it("answers a non-uuid id 422 on the read", async () => {
  expect((await get("nope")).status).toBe(422);
});
