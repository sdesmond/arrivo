// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MAX_ROUTE_EVENTS } from "@/lib/validation-limits";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  role: vi.fn(),
  limit: vi.fn(),
  available: vi.fn(),
  spend: vi.fn(),
  membership: vi.fn(),
  conflicts: vi.fn(),
  cachedRoutes: vi.fn(),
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
vi.mock("@/db", () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: mocks.cachedRoutes }) }) }) },
}));
vi.mock("@/lib/route", () => ({ getDayScheduleConflicts: mocks.conflicts }));

import { POST } from "./route";
import { ApiError } from "@/lib/api/errors";
import { RateLimitError } from "@/lib/rate-limit";
import { RouteEventMembershipError } from "@/lib/route-request";
import { TripNotFoundError } from "@/lib/services/trip-access";

const tripId = "306ce8fb-4cac-4fd2-8bba-7ef8f75bf106";
const events = [
  {
    id: "6e8a3346-25bd-4b7e-8972-19706656a742",
    name: "Museum",
    position: 0,
    locationLat: 0,
    locationLng: 0,
    startAt: "2026-08-01T09:00:00Z",
    endAt: "2026-08-01T09:30:00Z",
  },
  {
    id: "49a0c875-d2ed-4116-a3ed-c35aac724062",
    name: "Cafe",
    position: 1,
    locationLat: 1,
    locationLng: 1,
    startAt: "2026-08-01T09:35:00Z",
    endAt: "2026-08-01T10:00:00Z",
  },
  {
    id: "0b0f4a52-9a53-4b0b-8d1c-2b7f0f4f6f9e",
    name: "Park",
    position: 2,
    locationLat: 2,
    locationLng: 2,
    startAt: "2026-08-01T10:05:00Z",
    endAt: "2026-08-01T11:00:00Z",
  },
];
const valid = { events, transitMode: "drive", walkThresholdMeters: 0 };
const conflicts = [
  {
    eventIndex: 1,
    previousEventId: events[0].id,
    currentEventId: events[1].id,
    travelTimeSeconds: 700,
    scheduledGapSeconds: 300,
  },
];

function post(body: string = JSON.stringify(valid), headers: Record<string, string> = {}, pathTripId: string = tripId) {
  return POST(
    new Request("http://arrivo.test/api/v1/trips/" + pathTripId + "/routing/conflicts", {
      method: "POST",
      body,
      headers: {
        "content-type": "application/json",
        "x-arrivo-client": "web",
        "sec-fetch-site": "same-origin",
        ...headers,
      },
    }),
    { params: Promise.resolve({ tripId: pathTripId }) }
  );
}

/** Runs the real conflict detection against the mocked route cache, with no provider token. */
async function stubRealRouting() {
  const actual = await vi.importActual<typeof import("@/lib/route")>("@/lib/route");
  mocks.conflicts.mockImplementation(actual.getDayScheduleConflicts);
  vi.stubEnv("MAPBOX_ACCESS_TOKEN", "");
  const provider = vi.fn();
  vi.stubGlobal("fetch", provider);
  return provider;
}

function expectNoRouting() {
  expect(mocks.membership).not.toHaveBeenCalled();
  expect(mocks.conflicts).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ userId: "user" });
  mocks.role.mockResolvedValue("viewer");
  mocks.conflicts.mockResolvedValue(conflicts);
  mocks.cachedRoutes.mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("returns the viewer's uncached conflicts after authorization and event ownership checks", async () => {
  const response = await post();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual(conflicts);
  expect(mocks.role).toHaveBeenCalledWith(tripId, "user", "viewer");
  expect(mocks.available).toHaveBeenCalledWith("mapboxRouting", "user");
  expect(mocks.limit).not.toHaveBeenCalledWith("mapboxRouting", "user");
  expect(mocks.membership).toHaveBeenCalledWith(tripId, events);
  expect(mocks.conflicts).toHaveBeenCalledWith(events, tripId, "drive", 0, expect.any(Function));
  expect(mocks.spend).not.toHaveBeenCalled();
  expect(mocks.role).toHaveBeenCalledBefore(mocks.available);
  expect(mocks.available).toHaveBeenCalledBefore(mocks.membership);
  expect(mocks.membership).toHaveBeenCalledBefore(mocks.conflicts);
});

it("normalizes an omitted threshold to null", async () => {
  await post(JSON.stringify({ events, transitMode: "walk" }));
  expect(mocks.conflicts).toHaveBeenCalledWith(events, tripId, "walk", null, expect.any(Function));
});

it.each([true, false])("lets each lookup charge the actor's routing budget (granted: %s)", async (granted) => {
  mocks.spend.mockReturnValue(granted);
  await post();
  const spendLookup: () => boolean = mocks.conflicts.mock.calls[0][4];

  expect(spendLookup()).toBe(granted);
  expect(mocks.spend.mock.calls).toEqual([["mapboxRouting", "user"]]);
});

it.each([
  ["no events", []],
  ["one timed located event", [events[0], { ...events[1], startAt: undefined }]],
  ["only one located event", [events[0], { ...events[1], locationLat: undefined }]],
])("returns 200 and no conflicts for %s", async (_label, subset) => {
  const provider = await stubRealRouting();
  const response = await post(JSON.stringify({ ...valid, events: subset }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual([]);
  expect(mocks.cachedRoutes).not.toHaveBeenCalled();
  expect(provider).not.toHaveBeenCalled();
});

it("returns 200 and no conflicts when the provider is unavailable for every hop", async () => {
  const provider = await stubRealRouting();
  const response = await post();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual([]);
  expect(mocks.cachedRoutes).toHaveBeenCalledTimes(2);
  expect(provider).not.toHaveBeenCalled();
});

it("omits only the unavailable hop's conflict", async () => {
  await stubRealRouting();
  mocks.cachedRoutes.mockResolvedValueOnce([{ distanceMeters: 500, durationSeconds: 700, fetchedAt: new Date() }]);
  const response = await post();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(conflicts);
});

it("maps foreign or missing events to a v1 404 without routing", async () => {
  mocks.membership.mockRejectedValue(new RouteEventMembershipError());
  const response = await post();
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ error: { code: "not_found" } });
  expect(mocks.conflicts).not.toHaveBeenCalled();
});

it("rejects an anonymous read with 401 before any query or routing", async () => {
  mocks.auth.mockRejectedValue(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  const response = await post();
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ error: { code: "unauthenticated" } });
  expect(mocks.role).not.toHaveBeenCalled();
  expect(mocks.limit).not.toHaveBeenCalled();
  expect(mocks.available).not.toHaveBeenCalled();
  expectNoRouting();
});

it("rejects denied trip access before the rate limit, event ownership or routing", async () => {
  mocks.role.mockRejectedValue(new TripNotFoundError());
  const response = await post();
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ error: { code: "not_found" } });
  expect(mocks.available).not.toHaveBeenCalled();
  expectNoRouting();
});

it.each([
  ["malformed JSON", "{"],
  ["array body", "[]"],
  ["unknown field", JSON.stringify({ ...valid, unexpected: true })],
  ["malformed event UUID", JSON.stringify({ ...valid, events: [{ ...events[0], id: "invalid" }] })],
  ["unknown mode", JSON.stringify({ ...valid, transitMode: "boat" })],
  ["invalid threshold", JSON.stringify({ ...valid, walkThresholdMeters: "400" })],
  ["too many events", JSON.stringify({ ...valid, events: Array(MAX_ROUTE_EVENTS + 1).fill(events[0]) })],
])("rejects %s with a v1 400 or 422 before querying event membership", async (label, body) => {
  const response = await post(body);
  const malformed = label === "malformed JSON" || label === "array body";
  expect(response.status).toBe(malformed ? 400 : 422);
  expect(await response.json()).toMatchObject({ error: { code: malformed ? "bad_request" : "validation_failed" } });
  expectNoRouting();
});

it("rejects an idempotency header on the read-only POST", async () => {
  const response = await post(undefined, { "idempotency-key": "key" });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: "bad_request" } });
  expectNoRouting();
});

it("rejects a malformed path trip ID as a validation failure", async () => {
  const response = await post(undefined, {}, "invalid");
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({ error: { code: "validation_failed" } });
  expect(mocks.role).not.toHaveBeenCalled();
  expectNoRouting();
});

it("provides retry guidance when the routing budget is exhausted", async () => {
  mocks.available.mockImplementation(() => {
    throw new RateLimitError(8);
  });
  const response = await post();
  expect(response.status).toBe(429);
  expect(response.headers.get("retry-after")).toBe("8");
  expect(await response.json()).toMatchObject({ error: { code: "rate_limited" } });
  expect(mocks.spend).not.toHaveBeenCalled();
  expectNoRouting();
});

it("keeps unrelated membership query failures as v1 500 responses", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    mocks.membership.mockRejectedValue(new Error("Event(s) do not belong to trip"));
    const response = await post();
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ error: { code: "server_error" } });
    expect(mocks.conflicts).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
