// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ resolveSessionUser: vi.fn(), read: vi.fn() }));
vi.mock("@/lib/db-session", () => ({ resolveSessionUser: mocks.resolveSessionUser }));
vi.mock("@/lib/services/page-reads", () => ({ readExpensesInRange: mocks.read }));

import { GET } from "./route";

const context = { params: Promise.resolve({}) };
const range = "startDate=2026-01-01&endDate=2026-12-31";
function get(query = range, headers: Record<string, string> = {}) {
  return GET(
    new Request(`http://arrivo.test/api/v1/expenses?${query}`, {
      headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin", ...headers },
    }),
    context
  );
}
const trip = {
  id: "123e4567-e89b-42d3-a456-426614174001",
  version: 1,
  status: "upcoming",
  name: "Rome",
  tags: [],
  transitMode: null,
  startDate: "2026-08-01",
  endDate: "2026-08-05",
  dayTotal: 5,
};
const expense = {
  id: "123e4567-e89b-42d3-a456-426614174002",
  version: 1,
  tripId: trip.id,
  category: "food",
  amount: 12.5,
  currency: "EUR",
  date: "2026-08-02",
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.resolveSessionUser.mockResolvedValue({ id: "current-user" });
  mocks.read.mockResolvedValue({ trips: [trip], expenses: [expense] });
});

it("returns the range's trips and expenses for the caller without caching", async () => {
  const response = await get();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ trips: [trip], expenses: [expense] });
  expect(mocks.read).toHaveBeenCalledExactlyOnceWith("current-user", "2026-01-01", "2026-12-31");
});

it("fails the response check when a trip carries a field the schema omits", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.read.mockResolvedValue({ trips: [{ ...trip, collaborators: [] }], expenses: [] });
  expect((await get()).status).toBe(500);
});

it.each([
  "",
  "startDate=2026-01-01",
  "endDate=2026-12-31",
  "startDate=2026-1-1&endDate=2026-12-31",
  "startDate=2026-01-01&endDate=soon",
  "startDate=2026-12-31&endDate=2026-01-01",
  `${range}&extra=x`,
])("answers 422 validation_failed for %j and reads nothing", async (query) => {
  const response = await get(query);
  expect(response.status).toBe(422);
  const body = await response.json();
  expect(body.error.code).toBe("validation_failed");
  expect(body.error.fields).toBeTruthy();
  expect(mocks.read).not.toHaveBeenCalled();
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

it("refuses an idempotency key", async () => {
  expect((await get(range, { "idempotency-key": "key" })).status).toBe(400);
  expect(mocks.read).not.toHaveBeenCalled();
});
