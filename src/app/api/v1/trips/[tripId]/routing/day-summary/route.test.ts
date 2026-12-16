// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { MAX_ROUTE_EVENTS } from "@/lib/validation-limits";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  role: vi.fn(),
  limit: vi.fn(),
  available: vi.fn(),
  spend: vi.fn(),
  membership: vi.fn(),
  summary: vi.fn(),
}));
vi.mock("@/lib/api/auth", () => ({ requireApiUser: mocks.auth }));
vi.mock("@/lib/services/trip-access", async (original) => ({
  ...(await original<typeof import("@/lib/services/trip-access")>()),
  requireTripRole: mocks.role,
}));
vi.mock("@/lib/rate-limit", async (original) => ({
  ...(await original<typeof import("@/lib/rate-limit")>()),
  assertWithinRateLimit: mocks.limit,
  assertRateLimitAvailable: mocks.available,
  spendRateLimitToken: mocks.spend,
}));
vi.mock("@/lib/route-request", async (original) => ({
  ...(await original<typeof import("@/lib/route-request")>()),
  assertEventsBelongToTrip: mocks.membership,
}));
vi.mock("@/lib/route", () => ({ getDayRouteSummary: mocks.summary }));

import { POST } from "./route";
import { ApiError } from "@/lib/api/errors";
import { RateLimitError } from "@/lib/rate-limit";
import { RouteEventMembershipError } from "@/lib/route-request";
import { TripNotFoundError } from "@/lib/services/trip-access";

const tripId = "306ce8fb-4cac-4fd2-8bba-7ef8f75bf106";
const context = { params: Promise.resolve({ tripId }) };
const events = [
  { id: "6e8a3346-25bd-4b7e-8972-19706656a742", name: "Museum", position: 0, locationLat: 0, locationLng: 0 },
  { id: "49a0c875-d2ed-4116-a3ed-c35aac724062", name: "Cafe", position: 1, locationLat: 1, locationLng: 1 },
];
const valid = { events, transitMode: "drive", walkThresholdMeters: 0 };
const ready = { status: "ready", totalDistanceMeters: 500, totalDurationSeconds: 600, hopCount: 1 };

function request(body: string = JSON.stringify(valid), headers: Record<string, string> = {}) {
  return new Request("http://arrivo.test/api/v1/trips/" + tripId + "/routing/day-summary", {
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      "x-arrivo-client": "web",
      "sec-fetch-site": "same-origin",
      ...headers,
    },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ userId: "user" });
  mocks.role.mockResolvedValue("viewer");
  mocks.summary.mockResolvedValue(ready);
});

it("returns the viewer's uncached summary after authorization and event ownership checks", async () => {
  const response = await POST(request(), context);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual(ready);
  expect(mocks.role).toHaveBeenCalledWith(tripId, "user", "viewer");
  expect(mocks.available).toHaveBeenCalledWith("mapboxRouting", "user");
  expect(mocks.limit).not.toHaveBeenCalledWith("mapboxRouting", "user");
  expect(mocks.membership).toHaveBeenCalledWith(tripId, events);
  expect(mocks.summary).toHaveBeenCalledWith(events, "drive", 0, expect.any(Function));
  expect(mocks.spend).not.toHaveBeenCalled();
  expect(mocks.role).toHaveBeenCalledBefore(mocks.available);
  expect(mocks.available).toHaveBeenCalledBefore(mocks.membership);
  expect(mocks.membership).toHaveBeenCalledBefore(mocks.summary);
});

it("returns 200 when routing is unavailable and normalizes an omitted threshold", async () => {
  mocks.summary.mockResolvedValue({ status: "unavailable" });
  const response = await POST(request(JSON.stringify({ events, transitMode: "walk" })), context);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "unavailable" });
  expect(mocks.summary).toHaveBeenCalledWith(events, "walk", null, expect.any(Function));
});

it.each([true, false])("lets each lookup charge the actor's routing budget (granted: %s)", async (granted) => {
  mocks.spend.mockReturnValue(granted);
  await POST(request(), context);
  const spendLookup: () => boolean = mocks.summary.mock.calls[0][3];

  expect(spendLookup()).toBe(granted);
  expect(mocks.spend.mock.calls).toEqual([["mapboxRouting", "user"]]);
});

it("maps foreign or missing events to a v1 404 without routing", async () => {
  mocks.membership.mockRejectedValue(new RouteEventMembershipError());
  const response = await POST(request(), context);
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ error: { code: "not_found" } });
  expect(mocks.summary).not.toHaveBeenCalled();
});

it("rejects an anonymous read with 401 before any query or routing", async () => {
  mocks.auth.mockRejectedValue(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  const response = await POST(request(), context);
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ error: { code: "unauthenticated" } });
  expect(mocks.role).not.toHaveBeenCalled();
  expect(mocks.limit).not.toHaveBeenCalled();
  expect(mocks.available).not.toHaveBeenCalled();
  expect(mocks.membership).not.toHaveBeenCalled();
  expect(mocks.summary).not.toHaveBeenCalled();
});

it("rejects denied trip access before event ownership or routing", async () => {
  mocks.role.mockRejectedValue(new TripNotFoundError());
  const response = await POST(request(), context);
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ error: { code: "not_found" } });
  expect(mocks.available).not.toHaveBeenCalled();
  expect(mocks.membership).not.toHaveBeenCalled();
  expect(mocks.summary).not.toHaveBeenCalled();
});

it.each([
  ["malformed JSON", "{"],
  ["array body", "[]"],
  ["malformed event UUID", JSON.stringify({ ...valid, events: [{ ...events[0], id: "invalid" }] })],
  ["unknown mode", JSON.stringify({ ...valid, transitMode: "boat" })],
  ["invalid threshold", JSON.stringify({ ...valid, walkThresholdMeters: "400" })],
  ["too many events", JSON.stringify({ ...valid, events: Array(MAX_ROUTE_EVENTS + 1).fill(events[0]) })],
])("rejects %s with a v1 400 or 422 before querying event membership", async (label, body) => {
  const response = await POST(request(body), context);
  const malformed = label === "malformed JSON" || label === "array body";
  expect(response.status).toBe(malformed ? 400 : 422);
  expect(await response.json()).toMatchObject({ error: { code: malformed ? "bad_request" : "validation_failed" } });
  expect(mocks.membership).not.toHaveBeenCalled();
  expect(mocks.summary).not.toHaveBeenCalled();
});

it("rejects an idempotency header on the read-only POST", async () => {
  const response = await POST(request(undefined, { "idempotency-key": "key" }), context);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: "bad_request" } });
  expect(mocks.membership).not.toHaveBeenCalled();
  expect(mocks.summary).not.toHaveBeenCalled();
});

it("provides retry guidance when the routing budget is exhausted", async () => {
  mocks.available.mockImplementation(() => {
    throw new RateLimitError(8);
  });
  const response = await POST(request(), context);
  expect(response.status).toBe(429);
  expect(response.headers.get("retry-after")).toBe("8");
  expect(await response.json()).toMatchObject({ error: { code: "rate_limited" } });
  expect(mocks.spend).not.toHaveBeenCalled();
  expect(mocks.membership).not.toHaveBeenCalled();
  expect(mocks.summary).not.toHaveBeenCalled();
});

it("keeps unrelated membership query failures as v1 500 responses", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    mocks.membership.mockRejectedValue(new Error("Event(s) do not belong to trip"));
    const response = await POST(request(), context);
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ error: { code: "server_error" } });
    expect(mocks.summary).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
