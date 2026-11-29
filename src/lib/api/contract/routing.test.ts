// @vitest-environment node
import { describe, expect, it } from "vitest";
import { TransitMode } from "@/data/types";
import { MAX_ROUTE_EVENTS } from "@/lib/validation-limits";
import { dayRouteSummary, dayScheduleConflicts, eventDistance } from "./routing";

const event = {
  id: "61dc23a9-15c4-4456-98b2-b9a1647ee211",
  name: "Museum",
  position: 0,
  locationLat: 0,
  locationLng: 2.35,
  note: "Bring tickets",
  location: { name: "Paris", coords: { lat: 0, lng: 2.35 } },
  startAt: "2026-08-01T12:00:00Z",
};
const valid = { events: [event], transitMode: "drive", walkThresholdMeters: 400 };

describe.each([
  { label: "dayRouteSummary", endpoint: dayRouteSummary, segment: "day-summary" },
  { label: "dayScheduleConflicts", endpoint: dayScheduleConflicts, segment: "conflicts" },
])("$label", ({ endpoint, segment }) => {
  const schema = endpoint.body;

  it("defines the versioned POST and preserves full event data", () => {
    expect(endpoint.method).toBe("POST");
    expect(endpoint.path).toBe(`/api/v1/trips/:tripId/routing/${segment}`);
    expect(schema.parse(valid)).toEqual(valid);
  });

  it("accepts an empty array and the maximum number of events, and rejects overflow", () => {
    const events = Array.from({ length: MAX_ROUTE_EVENTS }, () => event);
    expect(schema.parse({ ...valid, events: [] }).events).toEqual([]);
    expect(schema.parse({ ...valid, events }).events).toHaveLength(MAX_ROUTE_EVENTS);
    expect(schema.safeParse({ ...valid, events: [...events, event] }).success).toBe(false);
  });

  it("validates and normalizes UUIDs", () => {
    expect(endpoint.params.parse({ tripId: event.id.toUpperCase() })).toEqual({ tripId: event.id });
    expect(endpoint.params.safeParse({ tripId: "invalid" }).success).toBe(false);
    expect(schema.parse({ ...valid, events: [{ ...event, id: event.id.toUpperCase() }] }).events).toEqual([event]);
    expect(schema.safeParse({ ...valid, events: [{ ...event, id: "invalid" }] }).success).toBe(false);
  });

  it.each(Object.values(TransitMode))("accepts transit mode %s", (transitMode) => {
    expect(schema.parse({ ...valid, transitMode }).transitMode).toBe(transitMode);
  });

  it("normalizes omission to null and preserves explicit null and zero", () => {
    expect(schema.parse({ events: [], transitMode: "walk" }).walkThresholdMeters).toBeNull();
    expect(schema.parse({ ...valid, walkThresholdMeters: null }).walkThresholdMeters).toBeNull();
    expect(schema.parse({ ...valid, walkThresholdMeters: 0 }).walkThresholdMeters).toBe(0);
  });

  it.each([
    { transitMode: "boat" },
    { walkThresholdMeters: "400" },
    { events: [{ ...event, locationLat: "0" }] },
    { events: [{ ...event, position: "0" }] },
    { unexpected: true },
  ])("rejects invalid payload fields %j", (patch) => {
    expect(schema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
});

describe("eventDistance", () => {
  const schema = eventDistance.body;
  const distance = { origin: { lat: 0, lng: -122.3321 }, destination: { lat: 47.6205, lng: 0 }, transitMode: "walk" };

  it("defines the versioned POST", () => {
    expect(eventDistance.method).toBe("POST");
    expect(eventDistance.path).toBe("/api/v1/trips/:tripId/routing/distance");
    expect(schema.parse(distance)).toEqual(distance);
  });

  it("validates and normalizes the trip UUID", () => {
    expect(eventDistance.params.parse({ tripId: event.id.toUpperCase() })).toEqual({ tripId: event.id });
    expect(eventDistance.params.safeParse({ tripId: "invalid" }).success).toBe(false);
  });

  it.each(Object.values(TransitMode))("accepts transit mode %s", (transitMode) => {
    expect(schema.parse({ ...distance, transitMode }).transitMode).toBe(transitMode);
  });

  it("applies no range rules to coordinates and ignores extra coordinate fields", () => {
    const origin = { lat: 500, lng: -500 };
    expect(schema.parse({ ...distance, origin: { ...origin, accuracy: 5 } }).origin).toEqual(origin);
  });

  it.each([
    ["unknown top-level field", { ...distance, unexpected: true }],
    ["missing origin", { ...distance, origin: undefined }],
    ["missing destination", { ...distance, destination: undefined }],
    ["missing transit mode", { ...distance, transitMode: undefined }],
    ["unknown mode", { ...distance, transitMode: "boat" }],
    ["null origin", { ...distance, origin: null }],
    ["missing latitude", { ...distance, origin: { lng: 2 } }],
    ["missing longitude", { ...distance, destination: { lat: 2 } }],
    ["string latitude", { ...distance, origin: { lat: "1", lng: 2 } }],
    ["null longitude", { ...distance, destination: { lat: 1, lng: null } }],
    ["NaN latitude", { ...distance, origin: { lat: Number.NaN, lng: 2 } }],
    ["infinite longitude", { ...distance, destination: { lat: 1, lng: Number.POSITIVE_INFINITY } }],
  ])("rejects %s", (_label, body) => {
    expect(schema.safeParse(body).success).toBe(false);
  });
});
