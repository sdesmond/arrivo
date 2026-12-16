import { beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { ValidationFailedError } from "@/lib/services/validation-failed-error";

const { create, auth } = vi.hoisted(() => ({ create: vi.fn(), auth: vi.fn() }));
vi.mock("@/lib/services/companions", () => ({ addCompanion: create }));
vi.mock("@/lib/api/auth", () => ({ requireApiUser: auth }));
vi.mock("@/lib/api/csrf", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/csrf")>()),
  assertWebMutation: vi.fn(),
}));
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  assertWithinRateLimit: vi.fn(),
}));
import { POST } from "./route";

const id = "123e4567-e89b-12d3-a456-426614174000";
const actor = { userId: "user" };
const path = "/api/v1/me/companions";
function post(fields = { id, name: " Alex " }) {
  return POST(
    new Request("http://localhost" + path, {
      method: "POST",
      headers: { "Idempotency-Key": "retry" },
      body: JSON.stringify(fields),
    }),
    { params: Promise.resolve({}) }
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  auth.mockResolvedValue(actor);
});

it("accepts a keyed create and answers with the ID", async () => {
  create.mockResolvedValue({ id });
  const response = await post();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ id });
  expect(create).toHaveBeenCalledWith(actor, { id, name: "Alex" }, { key: "retry", method: "POST", path });
});
it("returns 422 at the companion cap", async () => {
  create.mockRejectedValue(new ValidationFailedError("Companion limit reached (20 maximum)."));
  expect((await post()).status).toBe(422);
});
it("reports invalid fields without writing", async () => {
  const response = await post({ id, name: " " });
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({ error: { fields: { name: expect.any(Array) } } });
  expect(create).not.toHaveBeenCalled();
});
it("rejects unauthenticated requests before writing", async () => {
  auth.mockRejectedValue(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  expect((await post()).status).toBe(401);
  expect(create).not.toHaveBeenCalled();
});
