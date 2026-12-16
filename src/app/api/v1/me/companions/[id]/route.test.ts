import { beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { TripNotFoundError } from "@/lib/services/trip-access";

const { update, remove, auth } = vi.hoisted(() => ({ update: vi.fn(), remove: vi.fn(), auth: vi.fn() }));
vi.mock("@/lib/services/companions", () => ({ updateCompanion: update, deleteCompanion: remove }));
vi.mock("@/lib/api/auth", () => ({ requireApiUser: auth }));
vi.mock("@/lib/api/csrf", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/csrf")>()),
  assertWebMutation: vi.fn(),
}));
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  assertWithinRateLimit: vi.fn(),
}));
import { DELETE, PATCH } from "./route";

const id = "123e4567-e89b-12d3-a456-426614174000";
const actor = { userId: "user" };
const path = `/api/v1/me/companions/${id}`;
function item(method: "PATCH" | "DELETE", body: unknown = {}) {
  const handler = method === "PATCH" ? PATCH : DELETE;
  return handler(
    new Request("http://localhost" + path, {
      method,
      headers: { "Idempotency-Key": "retry" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: id.toUpperCase() }) }
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  auth.mockResolvedValue(actor);
});

it("returns the ID on PATCH and passes the normalized ID and replay", async () => {
  update.mockResolvedValue({ id });
  const response = await item("PATCH", { age: null });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ id });
  expect(update).toHaveBeenCalledWith(actor, id, { age: null }, { key: "retry", method: "PATCH", path });
});
it("returns 404 for a foreign PATCH and quiet 204 for a foreign DELETE", async () => {
  update.mockRejectedValue(new TripNotFoundError());
  remove.mockResolvedValue(null);
  expect((await item("PATCH")).status).toBe(404);
  const response = await item("DELETE");
  expect(response.status).toBe(204);
  expect(await response.text()).toBe("");
  expect(remove).toHaveBeenCalledWith(actor, id, {}, { key: "retry", method: "DELETE", path });
});
it.each(["PATCH", "DELETE"] as const)("rejects unauthenticated %s", async (method) => {
  auth.mockRejectedValue(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  expect((await item(method)).status).toBe(401);
  expect(update).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});
