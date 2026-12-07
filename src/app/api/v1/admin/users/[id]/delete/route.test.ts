// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  isAppAdmin: vi.fn(),
  limit: vi.fn(),
  deleteAccountAsAdmin: vi.fn(),
  runAccountDeletionEffects: vi.fn(),
  revalidatePath: vi.fn(),
  endApiSession: vi.fn(),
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
  previewAccountDeletionAsAdmin: vi.fn(),
  deleteAccountAsAdmin: mocks.deleteAccountAsAdmin,
}));
vi.mock("@/lib/account-deletion-effects", () => ({ runAccountDeletionEffects: mocks.runAccountDeletionEffects }));
vi.mock("@/lib/api/session", () => ({ endApiSession: mocks.endApiSession }));

import { POST } from "./route";
import { AdminDeletionFailure } from "@/data/types";
import { ApiError } from "@/lib/api/errors";

const targetId = "0b0f6e0e-3a5d-4c1c-9f6e-0a1b2c3d4e5f";

function post(body: unknown, id = targetId, contentType: string | null = "application/json") {
  return POST(
    new Request(`http://arrivo.test/api/v1/admin/users/${id}/delete`, {
      method: "POST",
      headers: {
        "x-arrivo-client": "web",
        "sec-fetch-site": "same-origin",
        ...(contentType ? { "content-type": contentType } : {}),
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  );
}

function committed(accountId = targetId) {
  return {
    ok: true,
    summary: { account: { id: accountId, username: "sam" } },
    actor: { id: "admin", username: "ada" },
    setupComplete: true,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ userId: "admin", sessionVersion: 1 });
  mocks.isAppAdmin.mockResolvedValue(true);
  mocks.deleteAccountAsAdmin.mockResolvedValue(committed());
  mocks.endApiSession.mockResolvedValue({ signedOut: true, redirectTo: "/sign-in" });
});

it("deletes the account for an admin and answers the identity only", async () => {
  const response = await post({ fingerprint: "fp-1" });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ userId: targetId, username: "sam" });
  expect(mocks.deleteAccountAsAdmin).toHaveBeenCalledWith(
    expect.anything(),
    { id: "admin", sessionVersion: 1 },
    targetId,
    "fp-1"
  );
  expect(mocks.runAccountDeletionEffects).toHaveBeenCalledOnce();
  expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/users");
});

it("ends the session and answers the sign-out body when the target is the caller", async () => {
  mocks.user.mockResolvedValue({ userId: targetId, sessionVersion: 1 });
  mocks.deleteAccountAsAdmin.mockResolvedValue(committed(targetId));
  const response = await post({ fingerprint: "fp-1" });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ signedOut: true, redirectTo: "/sign-in" });
  expect(mocks.endApiSession).toHaveBeenCalledExactlyOnceWith("/sign-in");
});

it("answers moved outcomes or a missing target 409 conflict with stale: true", async () => {
  mocks.deleteAccountAsAdmin.mockResolvedValue({ ok: false, reason: AdminDeletionFailure.Changed });
  const response = await post({ fingerprint: "old" });
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatchObject({ code: "conflict", stale: true });
  expect(mocks.runAccountDeletionEffects).not.toHaveBeenCalled();
});

it("answers the last admin 409 conflict without stale", async () => {
  mocks.deleteAccountAsAdmin.mockResolvedValue({ ok: false, reason: AdminDeletionFailure.LastAdmin });
  const response = await post({ fingerprint: "fp-1" });
  expect(response.status).toBe(409);
  const body = await response.json();
  expect(body.error.code).toBe("conflict");
  expect(body.error).not.toHaveProperty("stale");
});

it("answers a store that lost admin access 403 forbidden without requiredRole", async () => {
  mocks.deleteAccountAsAdmin.mockResolvedValue({ ok: false, reason: AdminDeletionFailure.Forbidden });
  const response = await post({ fingerprint: "fp-1" });
  expect(response.status).toBe(403);
  expect((await response.json()).error).not.toHaveProperty("requiredRole");
});

it.each([
  [AdminDeletionFailure.AppUnavailable, "app_unavailable"],
  [AdminDeletionFailure.Retry, "retry_later"],
])("maps %s to 503 %s", async (reason, code) => {
  mocks.deleteAccountAsAdmin.mockResolvedValue({ ok: false, reason });
  const response = await post({ fingerprint: "fp-1" });
  expect(response.status).toBe(503);
  expect((await response.json()).error.code).toBe(code);
});

it("answers a non-admin 403 forbidden and deletes nothing", async () => {
  mocks.isAppAdmin.mockResolvedValue(false);
  const response = await post({ fingerprint: "fp-1" });
  expect(response.status).toBe(403);
  const body = await response.json();
  expect(body.error.code).toBe("forbidden");
  expect(body.error).not.toHaveProperty("requiredRole");
  expect(mocks.deleteAccountAsAdmin).not.toHaveBeenCalled();
});

it("answers a signed-out caller 401 unauthenticated", async () => {
  mocks.user.mockRejectedValue(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  const response = await post({ fingerprint: "fp-1" });
  expect(response.status).toBe(401);
  expect(mocks.deleteAccountAsAdmin).not.toHaveBeenCalled();
});

it.each([[{}], [{ fingerprint: "" }], [{ fingerprint: 5 }], [{ fingerprint: "fp", extra: true }]])(
  "answers the bad body %j 422 validation_failed",
  async (body) => {
    const response = await post(body);
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("validation_failed");
    expect(mocks.deleteAccountAsAdmin).not.toHaveBeenCalled();
  }
);

it("answers a malformed id 422 validation_failed", async () => {
  const response = await post({ fingerprint: "fp-1" }, "not-a-uuid");
  expect(response.status).toBe(422);
  expect(mocks.deleteAccountAsAdmin).not.toHaveBeenCalled();
});
