// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const { service, requireApiUser } = vi.hoisted(() => ({ service: vi.fn(), requireApiUser: vi.fn() }));
vi.mock("@/lib/services/admin-recovery", () => ({ getAdminRecoveryStatus: service }));
vi.mock("@/lib/api/auth", () => ({ requireApiUser, requireApiAdmin: vi.fn() }));

import { DEFAULT_PASSWORD_POLICY } from "@/data/types";
import { ApiError } from "@/lib/api/errors";
import { GET } from "./route";

const call = (headers: Record<string, string> = {}) =>
  GET(
    new Request("http://arrivo.test/api/v1/admin-recovery", {
      headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin", ...headers },
    }),
    { params: Promise.resolve({}) }
  );

beforeEach(() => {
  vi.clearAllMocks();
  service.mockResolvedValue({ state: "unavailable" });
});

it("answers the status for a caller with no session, uncached, passing the request headers on", async () => {
  const response = await call({ "x-forwarded-for": "203.0.113.9" });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ state: "unavailable" });
  expect(requireApiUser).not.toHaveBeenCalled();
  expect(service.mock.calls[0][0].get("x-forwarded-for")).toBe("203.0.113.9");
});

it.each([
  ["cross-site", { "sec-fetch-site": "cross-site" }],
  ["a non-web client", { "x-arrivo-client": "ios" }],
])("refuses a %s read", async (_label, headers) => {
  expect((await call(headers)).status).toBe(403);
  expect(service).not.toHaveBeenCalled();
});

it("refuses a query field", async () => {
  const response = await GET(
    new Request("http://arrivo.test/api/v1/admin-recovery?token=x", {
      headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin" },
    }),
    { params: Promise.resolve({}) }
  );
  expect(response.status).toBe(422);
  expect(service).not.toHaveBeenCalled();
});

it("answers with current policy when the link is ready", async () => {
  service.mockResolvedValue({
    state: "ready",
    policy: DEFAULT_PASSWORD_POLICY,
    secret: "PENDING",
    qrDataUrl: "data:image/png;base64,abc",
  });
  const response = await call();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    state: "ready",
    policy: DEFAULT_PASSWORD_POLICY,
    secret: "PENDING",
    qrDataUrl: "data:image/png;base64,abc",
  });
});

it("answers 503 when policy cannot be read", async () => {
  service.mockRejectedValue(
    new ApiError({
      status: 503,
      code: "password_policy_unavailable",
      message: "Password rules are unavailable.",
    })
  );
  const response = await call();
  expect(response.status).toBe(503);
  expect((await response.json()).error.code).toBe("password_policy_unavailable");
});
