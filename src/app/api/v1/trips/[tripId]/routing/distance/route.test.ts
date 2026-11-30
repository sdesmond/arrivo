// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  role: vi.fn(),
  limit: vi.fn(),
  distance: vi.fn(),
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
}));
vi.mock("@/db", () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: mocks.cachedRoutes }) }) }) },
}));
vi.mock("@/lib/route", () => ({ getRouteDistanceTime: mocks.distance }));

import { POST } from "./route";
import { ApiError } from "@/lib/api/errors";
import { RateLimitError } from "@/lib/rate-limit";
import { TripNotFoundError } from "@/lib/services/trip-access";

const tripId = "306ce8fb-4cac-4fd2-8bba-7ef8f75bf106";
const valid = { origin: { lat: 48.85, lng: 2.35 }, destination: { lat: 48.86, lng: 2.29 }, transitMode: "walk" };
const ready = { status: "ready", distanceMeters: 500, durationSeconds: 300 };

function post(body: string = JSON.stringify(valid), headers: Record<string, string> = {}, pathTripId: string = tripId) {
  return POST(
    new Request("http://arrivo.test/api/v1/trips/" + pathTripId + "/routing/distance", {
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

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ userId: "user" });
  mocks.role.mockResolvedValue("viewer");
  mocks.distance.mockResolvedValue(ready);
  mocks.cachedRoutes.mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("returns the viewer's route uncached, authorizing and rate limiting before routing", async () => {
  const response = await post();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual(ready);
  expect(mocks.role).toHaveBeenCalledWith(tripId, "user", "viewer");
  expect(mocks.limit).toHaveBeenCalledWith("mapboxRouting", "user");
  expect(mocks.distance).toHaveBeenCalledWith(valid.origin, valid.destination, "walk");
  const routingLimitCall = mocks.limit.mock.calls.findIndex(([bucket]) => bucket === "mapboxRouting");
  const routingLimitOrder = mocks.limit.mock.invocationCallOrder[routingLimitCall];
  expect(mocks.role.mock.invocationCallOrder[0]).toBeLessThan(routingLimitOrder);
  expect(routingLimitOrder).toBeLessThan(mocks.distance.mock.invocationCallOrder[0]);
});

it("returns 200 unavailable when the provider is unavailable and no route is cached", async () => {
  const actual = await vi.importActual<typeof import("@/lib/route")>("@/lib/route");
  mocks.distance.mockImplementation(actual.getRouteDistanceTime);
  vi.stubEnv("MAPBOX_ACCESS_TOKEN", "");
  const provider = vi.fn();
  vi.stubGlobal("fetch", provider);

  const response = await post();

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "unavailable" });
  expect(mocks.cachedRoutes).toHaveBeenCalledTimes(1);
  expect(provider).not.toHaveBeenCalled();
});

it("rejects an anonymous read with 401 before any query or routing", async () => {
  mocks.auth.mockRejectedValue(new ApiError(401, "unauthenticated", "Sign in."));
  const response = await post();
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ error: { code: "unauthenticated" } });
  expect(mocks.role).not.toHaveBeenCalled();
  expect(mocks.limit).not.toHaveBeenCalled();
  expect(mocks.distance).not.toHaveBeenCalled();
});

it("rejects an inaccessible or missing trip before the routing budget or routing", async () => {
  mocks.role.mockRejectedValue(new TripNotFoundError());
  const response = await post();
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ error: { code: "not_found" } });
  expect(mocks.limit).not.toHaveBeenCalledWith("mapboxRouting", "user");
  expect(mocks.distance).not.toHaveBeenCalled();
});

it.each([
  ["malformed JSON", "{"],
  ["array body", "[]"],
  ["unknown field", JSON.stringify({ ...valid, unexpected: true })],
  ["missing coordinate", JSON.stringify({ ...valid, origin: { lat: 1 } })],
  ["non-numeric coordinate", JSON.stringify({ ...valid, destination: { lat: "1", lng: 2 } })],
  ["non-finite coordinate", '{"origin":{"lat":1e400,"lng":2},"destination":{"lat":1,"lng":2},"transitMode":"walk"}'],
  ["unknown mode", JSON.stringify({ ...valid, transitMode: "boat" })],
])("rejects %s with a v1 400 without routing", async (_label, body) => {
  const response = await post(body);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: "bad_request" } });
  expect(mocks.distance).not.toHaveBeenCalled();
});

it("rejects an idempotency header on the read-only POST", async () => {
  const response = await post(undefined, { "idempotency-key": "key" });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: "bad_request" } });
  expect(mocks.distance).not.toHaveBeenCalled();
});

it("rejects a malformed path trip ID as a validation failure", async () => {
  const response = await post(undefined, {}, "invalid");
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({ error: { code: "validation_failed" } });
  expect(mocks.role).not.toHaveBeenCalled();
  expect(mocks.distance).not.toHaveBeenCalled();
});

it("provides retry guidance when the routing budget is exhausted", async () => {
  mocks.limit.mockImplementation((bucket) => {
    if (bucket === "mapboxRouting") throw new RateLimitError(8);
  });
  const response = await post();
  expect(response.status).toBe(429);
  expect(response.headers.get("retry-after")).toBe("8");
  expect(await response.json()).toMatchObject({ error: { code: "rate_limited" } });
  expect(mocks.distance).not.toHaveBeenCalled();
});
