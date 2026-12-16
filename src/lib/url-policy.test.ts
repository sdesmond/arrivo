import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAP_TILE_COVER_PATH,
  MAX_URL_LENGTH,
  assertValidCoverImageUrl,
  isHttpUrl,
  isOwnTripCoverFile,
  isValidCoverImageUrl,
  parseOwnStorageUrl,
  isUnsplashDownloadUrl,
} from "./url-policy";

const TRIP_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_TRIP_ID = "22222222-2222-4222-8222-222222222222";

describe("isHttpUrl", () => {
  it.each(["https://images.unsplash.com/photo-1?w=800", "http://example.com/a.pdf", "HTTPS://EXAMPLE.COM/x"])(
    "accepts %s",
    (value) => {
      expect(isHttpUrl(value)).toBe(true);
    }
  );

  it.each([
    "",
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    " javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "//evil.example/pixel.png",
    "/relative/path.png",
    "https://exa mple.com/with space",
    "not a url",
    "https://",
  ])("rejects %j", (value) => {
    expect(isHttpUrl(value)).toBe(false);
  });

  it("rejects URLs longer than the cap", () => {
    const longUrl = `https://example.com/${"a".repeat(MAX_URL_LENGTH)}`;
    expect(isHttpUrl(longUrl)).toBe(false);
  });
});

describe("parseOwnStorageUrl", () => {
  it("parses an upload URL into scope, owner and filename", () => {
    expect(parseOwnStorageUrl(`/api/storage/trip-covers/${TRIP_ID}/abc.jpg`)).toEqual({
      scope: "trip-cover",
      ownerId: TRIP_ID,
      filename: "abc.jpg",
    });
  });

  it.each([
    "https://example.com/api/storage/trip-covers/x/y.jpg",
    "/api/storage/../outside.txt",
    "/api/storage/trip-covers/../../outside.txt",
    "/api/storage/trip-covers/x/..",
    "/api/storage/unknown-scope/x/y.jpg",
    "/api/storage/trip-covers/x",
    "/api/storage/trip-covers/x/y/z.jpg",
    "/api/storage/trip-covers/x\\y/z.jpg",
    "/uploads/legacy.pdf",
  ])("returns null for %j", (value) => {
    expect(parseOwnStorageUrl(value)).toBeNull();
  });
});

describe("isValidCoverImageUrl", () => {
  it("accepts http(s) image URLs", () => {
    expect(isValidCoverImageUrl("https://images.unsplash.com/photo-1")).toBe(true);
  });

  it("accepts known graphic covers, with or without a pattern", () => {
    expect(isValidCoverImageUrl("graphic:var(--color-indigo-400)/dots/plane")).toBe(true);
    expect(isValidCoverImageUrl("graphic:var(--color-indigo-400)/plane")).toBe(true);
  });

  it.each([
    "graphic:red;background:url(https://evil.example)/dots/plane",
    "graphic:var(--color-indigo-400)/dots/not-an-icon",
    "graphic:var(--color-indigo-400)/not-a-pattern/plane",
    "graphic:var(--color-indigo-400)/dots/plane/extra",
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "data:image/svg+xml,<svg/>",
    "//evil.example/pixel.png",
    "",
  ])("rejects %j", (value) => {
    expect(isValidCoverImageUrl(value, TRIP_ID)).toBe(false);
  });

  it("accepts a cover stored for the same trip", () => {
    expect(isValidCoverImageUrl(`/api/storage/trip-covers/${TRIP_ID}/abc.jpg`, TRIP_ID)).toBe(true);
  });

  it("rejects stored covers of another trip, other scopes, or when no trip is given", () => {
    expect(isValidCoverImageUrl(`/api/storage/trip-covers/${OTHER_TRIP_ID}/abc.jpg`, TRIP_ID)).toBe(false);
    expect(isValidCoverImageUrl(`/api/storage/trip-documents/${TRIP_ID}/abc.pdf`, TRIP_ID)).toBe(false);
    expect(isValidCoverImageUrl(`/api/storage/trip-covers/${TRIP_ID}/abc.jpg`)).toBe(false);
  });
});

describe("map tile cover images", () => {
  it("exports the versioned proxy path", () => {
    expect(MAP_TILE_COVER_PATH).toBe("/api/v1/maps/static");
  });

  it("accepts the picker's same-origin map tile URL", () => {
    expect(isValidCoverImageUrl("/api/v1/maps/static?lng=2.3522&lat=48.8566", TRIP_ID)).toBe(true);
    expect(isValidCoverImageUrl("/api/v1/maps/static?lng=-122.4&lat=37.77")).toBe(true);
  });

  it.each([
    "/api/v1/maps/static",
    "/api/v1/maps/static?lng=2.3&lat=",
    "/api/v1/maps/static?lng=&lat=48.8",
    "/api/v1/maps/static?lng=2.3&lat=%20",
    "/api/v1/maps/static?lng=%20&lat=48.8",
    "/api/v1/maps/static?lng=2.3&lat=+",
    "/api/v1/maps/static?lng=%09%0A&lat=48.8",
    "/api/v1/maps/static?lng=abc&lat=48.8",
    "/api/v1/maps/static?lng=181&lat=48.8",
    "/api/v1/maps/static?lng=2.3&lat=91",
    "/api/v1/maps/static?lng=2.3&lat=48.8&extra=1",
    "/api/v1/maps/static?lng=2.3&lat=48.8&lat=1",
    "/api/v1/maps/static/other?lng=2.3&lat=48.8",
    "//evil.example/api/v1/maps/static?lng=2.3&lat=48.8",
    "/api/mapbox/static?lng=2.3522&lat=48.8566",
  ])("rejects %j", (value) => {
    expect(isValidCoverImageUrl(value, TRIP_ID)).toBe(false);
  });
});

describe("E2E stub cover images", () => {
  const stubCover = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')}`;

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("accepts the offline Unsplash stub only when E2E_MODE is on", () => {
    vi.stubEnv("E2E_MODE", "true");
    expect(isValidCoverImageUrl(stubCover)).toBe(true);
  });

  it.each(["false", ""])("rejects it when E2E_MODE is %j", (mode) => {
    vi.stubEnv("E2E_MODE", mode);
    expect(isValidCoverImageUrl(stubCover)).toBe(false);
  });

  it("still rejects other data URLs and oversize stubs in E2E mode", () => {
    vi.stubEnv("E2E_MODE", "true");
    expect(isValidCoverImageUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isValidCoverImageUrl("data:image/png;base64,AAAA")).toBe(false);
    expect(isValidCoverImageUrl(`${stubCover}${"a".repeat(4096)}`)).toBe(false);
  });

  it("accepts a stub at the size limit and rejects one byte more", () => {
    vi.stubEnv("E2E_MODE", "true");
    const limitCover = stubCover.padEnd(4096, "a");
    expect(isValidCoverImageUrl(limitCover)).toBe(true);
    expect(isValidCoverImageUrl(`${limitCover}a`)).toBe(false);
  });
});

describe("assertValidCoverImageUrl", () => {
  it("throws a readable error for invalid values and passes valid ones", () => {
    expect(() => assertValidCoverImageUrl("javascript:alert(1)", TRIP_ID)).toThrow("Invalid cover image URL.");
    expect(() => assertValidCoverImageUrl("https://images.unsplash.com/photo-1", TRIP_ID)).not.toThrow();
  });
});

describe("isOwnTripCoverFile", () => {
  const ownFile = `/api/storage/trip-covers/${TRIP_ID}/11111111-1111-4111-8111-111111111111.jpg`;

  it("accepts a cover file stored for this trip", () => {
    expect(isOwnTripCoverFile(ownFile, TRIP_ID)).toBe(true);
  });

  it.each([
    ["another trip's file", ownFile, OTHER_TRIP_ID],
    ["a missing cover", null, TRIP_ID],
    ["an empty cover", "", TRIP_ID],
    ["a photo", "https://images.unsplash.com/photo-1", TRIP_ID],
    ["a graphic", "graphic:blue:waves:plane", TRIP_ID],
    ["a document file", `/api/storage/trip-documents/${TRIP_ID}/11111111-1111-4111-8111-111111111111.pdf`, TRIP_ID],
  ])("rejects %s", (_label, value, tripId) => {
    expect(isOwnTripCoverFile(value, tripId)).toBe(false);
  });
});

describe("isUnsplashDownloadUrl", () => {
  it("accepts only Unsplash's photo download endpoint", () => {
    expect(isUnsplashDownloadUrl("https://api.unsplash.com/photos/Ab_c-1/download?ixid=xyz")).toBe(true);
    for (const url of [
      "http://api.unsplash.com/photos/abc/download",
      "https://api.unsplash.com.evil.test/photos/abc/download",
      "https://user@api.unsplash.com/photos/abc/download",
      "https://api.unsplash.com:8443/photos/abc/download",
      "https://api.unsplash.com/photos/abc",
      "https://api.unsplash.com/me",
      "not a url",
    ])
      expect(isUnsplashDownloadUrl(url)).toBe(false);
  });
});
