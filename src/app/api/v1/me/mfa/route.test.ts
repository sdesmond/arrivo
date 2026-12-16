// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ resolveSessionUser: vi.fn(), read: vi.fn(), start: vi.fn() }));
vi.mock("@/lib/db-session", () => ({ resolveSessionUser: mocks.resolveSessionUser }));
vi.mock("@/lib/services/page-reads", () => ({ readMfaStatus: mocks.read }));
vi.mock("@/lib/services/account-security", () => ({ startMfaEnrollment: mocks.start }));

import { GET, POST } from "./route";

const context = { params: Promise.resolve({}) };
const web = { "x-arrivo-client": "web", "sec-fetch-site": "same-origin" };
function get(headers: Record<string, string> = {}) {
  return GET(new Request("http://arrivo.test/api/v1/me/mfa", { headers: { ...web, ...headers } }), context);
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.resolveSessionUser.mockResolvedValue({ id: "current-user" });
});

it.each([
  { enabled: false, recoveryCodesRemaining: 0 },
  { enabled: true, enabledAt: "2026-01-02T03:04:05.000Z", recoveryCodesRemaining: 7 },
])("returns the caller's MFA status %j without caching", async (status) => {
  mocks.read.mockResolvedValue(status);
  const response = await get();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual(status);
  expect(mocks.read).toHaveBeenCalledExactlyOnceWith("current-user");
});

it("fails the response check when the status carries an unknown field", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.read.mockResolvedValue({ enabled: false, recoveryCodesRemaining: 0, secret: "x" });
  expect((await get()).status).toBe(500);
});

it.each([
  ["a signed-out caller", null, 401, "unauthenticated"],
  [
    "a session owing MFA enrollment",
    { id: "current-user", mfaEnrollmentRequired: true },
    403,
    "mfa_enrollment_required",
  ],
] as const)("refuses %s without reading", async (_label, session, status, code) => {
  mocks.resolveSessionUser.mockResolvedValue(session);
  const response = await get();
  expect(response.status).toBe(status);
  expect((await response.json()).error.code).toBe(code);
  expect(mocks.read).not.toHaveBeenCalled();
});

it("refuses an idempotency key on the read", async () => {
  expect((await get({ "idempotency-key": "key" })).status).toBe(400);
  expect(mocks.read).not.toHaveBeenCalled();
});

it("still lets a session owing enrollment start it through POST, without a key", async () => {
  mocks.resolveSessionUser.mockResolvedValue({ id: "current-user", mfaEnrollmentRequired: true });
  mocks.start.mockResolvedValue({ secret: "s", qrDataUrl: "data:" });
  const response = await POST(
    new Request("http://arrivo.test/api/v1/me/mfa", {
      method: "POST",
      headers: { ...web, origin: "http://arrivo.test", "content-type": "application/json" },
      body: "{}",
    }),
    context
  );
  expect(response.status).toBe(200);
  expect(mocks.start).toHaveBeenCalledTimes(1);
});
