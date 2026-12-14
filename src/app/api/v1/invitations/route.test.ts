// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ resolveSessionUser: vi.fn(), read: vi.fn() }));
vi.mock("@/lib/db-session", () => ({ resolveSessionUser: mocks.resolveSessionUser }));
vi.mock("@/lib/services/page-reads", () => ({ readMyInvitations: mocks.read }));

import { GET } from "./route";

const context = { params: Promise.resolve({}) };
function get(headers: Record<string, string> = {}, query = "") {
  return GET(
    new Request(`http://arrivo.test/api/v1/invitations${query}`, {
      headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin", ...headers },
    }),
    context
  );
}
const invitation = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  tripId: "123e4567-e89b-42d3-a456-426614174001",
  tripName: "Rome",
  inviterName: "Ada",
  inviterUsername: "ada",
  role: "editor",
  expiresAt: "2026-08-02T19:00:00.000Z",
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.resolveSessionUser.mockResolvedValue({ id: "current-user" });
  mocks.read.mockResolvedValue({ invitations: [invitation] });
});

it("returns only the caller's invitations without caching", async () => {
  const response = await get();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ invitations: [invitation] });
  expect(mocks.read).toHaveBeenCalledExactlyOnceWith("current-user");
});

it("fails the response check when the service sends a field the schema lacks", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.read.mockResolvedValue({ invitations: [{ ...invitation, inviteeId: "other" }] });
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

it("rejects a query field and an idempotency key before reading", async () => {
  expect((await get({}, "?userId=other")).status).toBe(422);
  expect((await get({ "idempotency-key": "key" })).status).toBe(400);
  expect(mocks.read).not.toHaveBeenCalled();
});
