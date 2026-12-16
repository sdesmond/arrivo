// @vitest-environment node
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  MAX_LOCATION_SEARCH_QUERY_LENGTH,
  retrieveLocation,
  searchLocations,
  type LocationLookupSuggestion,
  type LocationSuggestion,
  type RetrievedLocation,
} from "./locations";

const search = { query: "Paris", mode: "destination", sessionToken: "session" };
const retrieve = { mapboxId: "mapbox-id", sessionToken: "session" };

describe("searchLocations", () => {
  it("types the response envelope for both search modes", () => {
    expectTypeOf<NonNullable<typeof searchLocations.result>>().toEqualTypeOf<{
      suggestions: LocationSuggestion[] | LocationLookupSuggestion[];
    }>();
  });

  it("is a GET on the search path", () => {
    expect(searchLocations).toMatchObject({ method: "GET", path: "/api/v1/locations/search" });
  });

  it("caps the query at Mapbox's limit", () => {
    expect(MAX_LOCATION_SEARCH_QUERY_LENGTH).toBe(256);
  });

  it.each(["destination", "address"])("accepts mode %s and trims the query", (mode) => {
    expect(searchLocations.body.parse({ ...search, mode, query: "  Paris " })).toEqual({ ...search, mode });
  });

  it("accepts the longest query and session token", () => {
    const longest = {
      ...search,
      query: "q".repeat(MAX_LOCATION_SEARCH_QUERY_LENGTH),
      sessionToken: "s".repeat(255),
    };

    expect(searchLocations.body.safeParse(longest).success).toBe(true);
  });

  it.each([
    ["a blank query", { ...search, query: "   " }],
    ["a long query", { ...search, query: "q".repeat(MAX_LOCATION_SEARCH_QUERY_LENGTH + 1) }],
    ["an unknown mode", { ...search, mode: "location" }],
    ["no mode", { query: "Paris", sessionToken: "session" }],
    ["a blank session token", { ...search, sessionToken: " " }],
    ["a long session token", { ...search, sessionToken: "s".repeat(256) }],
    ["no session token", { query: "Paris", mode: "address" }],
    ["an extra field", { ...search, limit: "10" }],
  ])("rejects %s", (_name, input) => {
    expect(searchLocations.body.safeParse(input).success).toBe(false);
  });
});

describe("retrieveLocation", () => {
  it("types the response envelope with the resolved location", () => {
    expectTypeOf<NonNullable<typeof retrieveLocation.result>>().toEqualTypeOf<{ location: RetrievedLocation }>();
  });

  it("is a GET on the retrieve path", () => {
    expect(retrieveLocation).toMatchObject({ method: "GET", path: "/api/v1/locations/retrieve" });
  });

  it("accepts the longest Mapbox ID and session token", () => {
    const longest = { mapboxId: "m".repeat(2048), sessionToken: "s".repeat(255) };

    expect(retrieveLocation.body.parse(longest)).toEqual(longest);
  });

  it.each([
    ["a blank Mapbox ID", { ...retrieve, mapboxId: " " }],
    ["a long Mapbox ID", { ...retrieve, mapboxId: "m".repeat(2049) }],
    ["no Mapbox ID", { sessionToken: "session" }],
    ["a blank session token", { ...retrieve, sessionToken: "" }],
    ["a long session token", { ...retrieve, sessionToken: "s".repeat(256) }],
    ["no session token", { mapboxId: "mapbox-id" }],
    ["an extra field", { ...retrieve, mode: "address" }],
  ])("rejects %s", (_name, input) => {
    expect(retrieveLocation.body.safeParse(input).success).toBe(false);
  });
});
