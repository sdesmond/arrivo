// @vitest-environment node
import { describe, expect, it } from "vitest";
import { TransitMode } from "@/data/types";
import { MAX_ROUTE_EVENTS } from "@/lib/validation-limits";
import { dayRouteSummary, dayScheduleConflicts } from "./routing";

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
