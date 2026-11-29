// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MAP_TILE_COVER_PATH } from "@/lib/url-policy";
import { getStaticMap } from "./maps";

describe("getStaticMap", () => {
  it("is a GET on the map cover path with no path params", () => {
    expect(getStaticMap).toMatchObject({ method: "GET", path: "/api/v1/maps/static" });
    expect(getStaticMap.path).toBe(MAP_TILE_COVER_PATH);
    expect(getStaticMap.params.parse({})).toEqual({});
  });

  it.each([
    ["10", "20", 10, 20],
    ["-90", "-180", -90, -180],
    ["90", "180", 90, 180],
    [" 48.8534 ", "2.3488", 48.8534, 2.3488],
    ["1e1", "0", 10, 0],
  ])("parses lat %j and lng %j to numbers", (lat, lng, parsedLat, parsedLng) => {
    expect(getStaticMap.body.parse({ lat, lng })).toEqual({ lat: parsedLat, lng: parsedLng });
  });

  it("ignores extra fields", () => {
    expect(getStaticMap.body.parse({ lat: "1", lng: "2", extra: "x" })).toEqual({ lat: 1, lng: 2 });
  });

  it.each([
    ["lat", undefined],
    ["lat", ""],
    ["lat", "   "],
    ["lat", "abc"],
    ["lat", "Infinity"],
    ["lat", "90.1"],
    ["lat", "-90.1"],
    ["lng", undefined],
    ["lng", ""],
    ["lng", "NaN"],
    ["lng", "-Infinity"],
    ["lng", "180.1"],
    ["lng", "-180.1"],
  ])("rejects %s %j under that field", (field, value) => {
    const result = getStaticMap.body.safeParse({ lat: "1", lng: "2", [field]: value });
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual([field]);
  });
});
