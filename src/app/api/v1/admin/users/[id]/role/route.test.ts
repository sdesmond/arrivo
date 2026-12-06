// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  isAppAdmin: vi.fn(),
  limit: vi.fn(),
  changeUserRole: vi.fn(),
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
  assertWithinRateLimit: mocks.limit,
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/account-role-changes", () => ({ changeUserRole: mocks.changeUserRole }));
vi.mock("@/lib/activity", () => ({ recordActivity: mocks.recordActivity }));

import { PUT } from "./route";
import { RoleChangeFailure } from "@/data/types";
import { ApiError } from "@/lib/api/errors";

const targetId = "0b0f6e0e-3a5d-4c1c-9f6e-0a1b2c3d4e5f";

function put(body: unknown, id = targetId, contentType: string | null = "application/json") {
  return PUT(
    new Request(`http://arrivo.test/api/v1/admin/users/${id}/role`, {
      method: "PUT",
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

function outcome(changed: boolean) {
  return {
    ok: true,
    userId: targetId,
    role: "admin",
    changed,
    actor: { id: "admin", username: "ada" },
    target: { id: targetId, username: "sam" },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ userId: "admin", sessionVersion: 1 });
  mocks.isAppAdmin.mockResolvedValue(true);
  mocks.changeUserRole.mockResolvedValue(outcome(true));
});

it("promotes a member, records one event and answers the result only", async () => {
  const response = await put({ role: "admin" });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ userId: targetId, role: "admin", changed: true });
  expect(mocks.changeUserRole).toHaveBeenCalledWith(
    expect.anything(),
    { id: "admin", sessionVersion: 1 },
    {
      targetUserId: targetId,
      role: "admin",
    }
  );
  expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/users");
  expect(mocks.recordActivity).toHaveBeenCalledOnce();
});

it("answers the same role changed: false without an event", async () => {
  mocks.changeUserRole.mockResolvedValue(outcome(false));
  const response = await put({ role: "admin" });
  expect(await response.json()).toMatchObject({ changed: false });
  expect(mocks.recordActivity).not.toHaveBeenCalled();
});

it.each([
  [RoleChangeFailure.LastAdmin, 409, "conflict"],
  [RoleChangeFailure.UnfinishedAccount, 409, "conflict"],
  [RoleChangeFailure.InvalidRole, 422, "validation_failed"],
  [RoleChangeFailure.NotFound, 404, "not_found"],
  [RoleChangeFailure.Forbidden, 403, "forbidden"],
  [RoleChangeFailure.AppUnavailable, 503, "app_unavailable"],
  [RoleChangeFailure.Retry, 503, "retry_later"],
])("answers the store refusal %s with %i %s", async (reason, status, code) => {
  mocks.changeUserRole.mockResolvedValue({ ok: false, reason });
  const response = await put({ role: "admin" });
  expect(response.status).toBe(status);
  const body = await response.json();
  expect(body.error.code).toBe(code);
  expect(body.error).not.toHaveProperty("requiredRole");
  expect(mocks.recordActivity).not.toHaveBeenCalled();
});

it("answers the last-admin refusal with the dialog message", async () => {
  mocks.changeUserRole.mockResolvedValue({ ok: false, reason: RoleChangeFailure.LastAdmin });
  expect((await (await put({ role: "member" })).json()).error.message).toBe("Make another user an admin first.");
});

it("answers a non-admin 403 forbidden and changes nothing", async () => {
  mocks.isAppAdmin.mockResolvedValue(false);
  const response = await put({ role: "admin" });
  expect(response.status).toBe(403);
  const body = await response.json();
  expect(body.error.code).toBe("forbidden");
  expect(body.error).not.toHaveProperty("requiredRole");
  expect(mocks.changeUserRole).not.toHaveBeenCalled();
});

it("answers a signed-out caller 401 unauthenticated", async () => {
  mocks.user.mockRejectedValue(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  expect((await put({ role: "admin" })).status).toBe(401);
});

it.each([[{}], [{ role: 5 }], [{ role: "admin", extra: 1 }]])("answers the bad body %j 422", async (body) => {
  expect((await put(body)).status).toBe(422);
  expect(mocks.changeUserRole).not.toHaveBeenCalled();
});

it("answers a non-uuid id 422", async () => {
  expect((await put({ role: "admin" }, "nope")).status).toBe(422);
});
