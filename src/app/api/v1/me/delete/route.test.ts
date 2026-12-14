// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { api } from "@/lib/api/client";
import { deleteAccount } from "@/lib/api/contract/account-security";
import { ApiError, LockedOutError } from "@/lib/api/errors";
import { SIGN_IN_PASSWORD_MAX_LENGTH } from "@/lib/validation-limits";
import { POST } from "./route";

const { service, requireApiUser } = vi.hoisted(() => ({ service: vi.fn(), requireApiUser: vi.fn() }));
vi.mock("@/lib/services/account-security", () => ({ deleteAccount: service }));
vi.mock("@/lib/api/auth", () => ({ requireApiUser }));
vi.mock("@/lib/rate-limit", async (original) => ({
  ...(await original<typeof import("@/lib/rate-limit")>()),
  assertWithinRateLimit: vi.fn(),
}));

const actor = { userId: "member", sessionVersion: 3 };
const context = { params: Promise.resolve({}) };
const input = { password: "pw", choices: [] };

function request(body = JSON.stringify(input), headers: Record<string, string> = {}) {
  return new Request("https://arrivo.test/api/v1/me/delete", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-arrivo-client": "web",
      "sec-fetch-site": "same-origin",
      ...headers,
    },
    body,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  requireApiUser.mockResolvedValue(actor);
});

it("uses the authenticated actor and normalizes transfer IDs", async () => {
  const tripId = "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA";
  const newOwnerUserId = "BBBBBBBB-BBBB-4BBB-8BBB-BBBBBBBBBBBB";
  const body = { ...input, choices: [{ tripId, action: "transfer", newOwnerUserId }] };
  const ended = { signedOut: true, redirectTo: "/sign-in" };
  service.mockResolvedValue(ended);
  const response = await POST(request(JSON.stringify(body)), context);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(ended);
  expect(requireApiUser).toHaveBeenCalledWith({ allowEnrollment: undefined });
  expect(service).toHaveBeenCalledExactlyOnceWith(actor, {
    ...input,
    choices: [{ tripId: tripId.toLowerCase(), action: "transfer", newOwnerUserId: newOwnerUserId.toLowerCase() }],
  });
});

it.each([
  [401, "unauthenticated", "Sign in to continue."],
  [403, "mfa_enrollment_required", "Enroll in two-factor authentication."],
])("refuses session status %i with %s before calling the service", async (status, code, message) => {
  requireApiUser.mockRejectedValue(new ApiError({ status, code, message }));
  const response = await POST(request(), context);
  expect(response.status).toBe(status);
  expect((await response.json()).error.code).toBe(code);
  expect(requireApiUser).toHaveBeenCalledWith({ allowEnrollment: undefined });
  expect(service).not.toHaveBeenCalled();
});

it.each([["{"], ["null"], ["[]"]])("answers malformed or non-object body %s 400 bad_request", async (body) => {
  const response = await POST(request(body), context);
  expect(response.status).toBe(400);
  expect((await response.json()).error.code).toBe("bad_request");
  expect(service).not.toHaveBeenCalled();
});

it("rejects an over-limit password 422 before calling the service", async () => {
  const body = JSON.stringify({ ...input, password: "🙂".repeat(SIGN_IN_PASSWORD_MAX_LENGTH + 1) });
  const response = await POST(request(body), context);
  expect(response.status).toBe(422);
  expect((await response.json()).error).toMatchObject({
    code: "validation_failed",
    fields: { password: ["Password is too long."] },
  });
  expect(service).not.toHaveBeenCalled();
});

it("refuses cross-site requests and idempotency keys before calling the service", async () => {
  expect((await POST(request(undefined, { "sec-fetch-site": "cross-site" }), context)).status).toBe(403);
  expect((await POST(request(undefined, { "idempotency-key": "retry" }), context)).status).toBe(400);
  expect(service).not.toHaveBeenCalled();
});

it("refuses multipart content before calling the service", async () => {
  const body = new FormData();
  body.set("password", input.password);
  body.set("choices", JSON.stringify(input.choices));
  const response = await POST(
    new Request("https://arrivo.test/api/v1/me/delete", {
      method: "POST",
      headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin" },
      body,
    }),
    context
  );
  expect(response.status).toBe(403);
  expect((await response.json()).error.code).toBe("forbidden");
  expect(service).not.toHaveBeenCalled();
});

it("translates a lockout to 429 with Retry-After", async () => {
  service.mockRejectedValue(new LockedOutError("Try again later.", 42));
  const response = await POST(request(), context);
  expect(response.status).toBe(429);
  expect(response.headers.get("Retry-After")).toBe("42");
  expect((await response.json()).error.code).toBe("locked_out");
});

it("round-trips the stale conflict through the real route and API client", async () => {
  service.mockRejectedValue(new ApiError({ status: 409, code: "conflict", message: "Trips changed.", stale: true }));
  vi.stubGlobal("fetch", () => POST(request(), context));
  try {
    await expect(api(deleteAccount, { params: {}, body: input })).rejects.toMatchObject({
      status: 409,
      code: "conflict",
      stale: true,
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
