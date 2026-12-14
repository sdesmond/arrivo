// @vitest-environment node
import { expect, it } from "vitest";
import {
  coverImageSearchResponse,
  dayRouteSummaryResponse,
  destinationCenterResponse,
  locationSearchResponse,
  retrieveLocationResponse,
  routeResultResponse,
  scheduleConflictsResponse,
} from "./places";

const uuid = (suffix: number) => `123e4567-e89b-42d3-a456-4266141740${String(suffix).padStart(2, "0")}`;
const location = {
  name: "Paris",
  fullAddress: "Paris, France",
  placeName: "Paris, France",
  country: "France",
  countryCode: "FR",
  center: [2.3488, 48.8534],
};
const accepts = (response: { schema: { safeParse(value: unknown): { success: boolean } } }, body: unknown) =>
  response.schema.safeParse(body).success;

it("matches destination and address suggestions, and none", () => {
  expect(accepts(locationSearchResponse, { suggestions: [] })).toBe(true);
  expect(
    accepts(locationSearchResponse, {
      suggestions: [{ placeName: "Paris, France", country: "France", countryCode: "FR", mapboxId: "id" }],
    })
  ).toBe(true);
  expect(
    accepts(locationSearchResponse, { suggestions: [{ name: "Paris", fullAddress: "Paris, France", mapboxId: "id" }] })
  ).toBe(true);
  expect(
    accepts(locationSearchResponse, {
      suggestions: [{ name: "Paris", fullAddress: "Paris, France", mapboxId: "id", resolvedLocation: location }],
    })
  ).toBe(true);
  expect(accepts(locationSearchResponse, { suggestions: [{ mapboxId: "id" }] })).toBe(false);
  expect(
    accepts(locationSearchResponse, {
      suggestions: [{ placeName: "x", country: "", countryCode: "", mapboxId: "i", extra: 1 }],
    })
  ).toBe(false);
});

it("matches a retrieved location", () => {
  expect(accepts(retrieveLocationResponse, { location })).toBe(true);
  expect(accepts(retrieveLocationResponse, { location: { ...location, center: [1] } })).toBe(false);
  expect(accepts(retrieveLocationResponse, { location: { ...location, id: "x" } })).toBe(false);
});

it("matches cover images, with and without a photographer link", () => {
  const image = { id: "a", url: "https://x.test/a.jpg", photographer: "Ada", alt: "" };
  expect(accepts(coverImageSearchResponse, { images: [] })).toBe(true);
  expect(accepts(coverImageSearchResponse, { images: [image, { ...image, photographerUrl: "https://x.test" }] })).toBe(
    true
  );
  expect(accepts(coverImageSearchResponse, { images: [{ ...image, photographerUrl: null }] })).toBe(false);
  expect(accepts(coverImageSearchResponse, { images: [{ id: "a" }] })).toBe(false);
});

it("matches a destination center and a miss", () => {
  expect(accepts(destinationCenterResponse, { center: [2.3, 48.8] })).toBe(true);
  expect(accepts(destinationCenterResponse, { center: null })).toBe(true);
  expect(accepts(destinationCenterResponse, {})).toBe(false);
  expect(accepts(destinationCenterResponse, { center: [1, 2, 3] })).toBe(false);
});

it("matches route results the server sends", () => {
  expect(accepts(routeResultResponse, { status: "ready", distanceMeters: 10, durationSeconds: 5 })).toBe(true);
  expect(accepts(routeResultResponse, { status: "unavailable" })).toBe(true);
  expect(accepts(routeResultResponse, { status: "loading" })).toBe(false);
  expect(accepts(routeResultResponse, { status: "ready", distanceMeters: 10 })).toBe(false);
});

it("matches day summaries the server sends", () => {
  expect(
    accepts(dayRouteSummaryResponse, { status: "ready", totalDistanceMeters: 1, totalDurationSeconds: 2, hopCount: 1 })
  ).toBe(true);
  expect(accepts(dayRouteSummaryResponse, { status: "unavailable" })).toBe(true);
  expect(accepts(dayRouteSummaryResponse, { status: "loading" })).toBe(false);
  expect(accepts(dayRouteSummaryResponse, { status: "ready", hopCount: 1 })).toBe(false);
});

it("matches the conflicts array, empty and filled, and refuses an object", () => {
  const conflict = {
    eventIndex: 1,
    previousEventId: uuid(1),
    currentEventId: uuid(2),
    travelTimeSeconds: 600,
    scheduledGapSeconds: 300,
  };
  expect(accepts(scheduleConflictsResponse, [])).toBe(true);
  expect(accepts(scheduleConflictsResponse, [conflict])).toBe(true);
  expect(accepts(scheduleConflictsResponse, { conflicts: [] })).toBe(false);
  expect(accepts(scheduleConflictsResponse, [{ ...conflict, extra: 1 }])).toBe(false);
});
