// @vitest-environment node
import { crc32 } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@/lib/api/auth", () => ({ requireApiUser: mocks.auth }));

import { ApiError } from "@/lib/api/errors";
import { RATE_LIMITS, checkRateLimit, resetRateLimits, type RateLimitBucket } from "@/lib/rate-limit";
import { GET } from "./route";

const fetchMock = vi.fn();

function request(query = "lat=10&lng=20", headers: Record<string, string> = {}) {
  return new Request(`http://arrivo.test/api/v1/maps/static?${query}`, { headers });
}

function spend(bucket: RateLimitBucket, count: number = RATE_LIMITS[bucket].max) {
  for (let i = 0; i < count; i += 1) checkRateLimit(bucket, "user-1", RATE_LIMITS[bucket]);
}

/** The type of every chunk, and of those whose stored CRC does not match its bytes. */
function readPngChunks(png: Buffer) {
  const types: string[] = [];
  const corrupt: string[] = [];
  let offset = 8;
  while (offset < png.length) {
    const end = offset + 8 + png.readUInt32BE(offset);
    const type = png.toString("latin1", offset + 4, offset + 8);
    types.push(type);
    if (crc32(png.subarray(offset + 4, end)) !== png.readUInt32BE(end)) corrupt.push(type);
    offset = end + 4;
  }
  return { types, corrupt };
}

async function expectFailure(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const { error } = await response.json();
  expect(error.code).toBe(code);
  return error;
}

describe("GET /api/v1/maps/static", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimits();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("MAPBOX_ACCESS_TOKEN", "secret-token");
    vi.stubEnv("E2E_MAPBOX_STUB", "");
    mocks.auth.mockResolvedValue({ userId: "user-1" });
    fetchMock.mockResolvedValue(new Response("tile", { status: 200, headers: { "content-type": "image/png" } }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("streams the tile with the upstream content type and private one-hour caching", async () => {
    const response = await GET(request());

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.mapbox.com/styles/v1/mapbox/outdoors-v12/static/20,10,10/600x400@2x?access_token=secret-token",
      { headers: { Accept: "image/*" }, signal: expect.any(AbortSignal) }
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, max-age=3600");
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(await response.text()).toBe("tile");
  });

  it("defaults the content type to JPEG when the provider sends none", async () => {
    fetchMock.mockResolvedValue(new Response(new Uint8Array([1, 2, 3])));

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
  });

  it("serves a cross-site request that carries no client header", async () => {
    const response = await GET(request(undefined, { "sec-fetch-site": "cross-site" }));

    expect(response.status).toBe(200);
  });

  it("ignores extra params and uses the first repeat of a coordinate", async () => {
    const response = await GET(request("lat=10&lng=20&lat=999&lng=abc&zoom=3&access_token=other"));

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/static/20,10,10/"), expect.anything());
    expect(fetchMock.mock.calls[0][0]).not.toContain("other");
  });

  it.each([
    [401, "unauthenticated"],
    [403, "mfa_enrollment_required"],
  ])("answers %i %s without calling Mapbox", async (status, code) => {
    mocks.auth.mockRejectedValue(new ApiError({ status, code, message: "Refused." }));

    await expectFailure(await GET(request()), status, code);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses an Idempotency-Key like every endpoint without replay", async () => {
    await expectFailure(await GET(request(undefined, { "idempotency-key": "key" })), 400, "bad_request");

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["api", "mapboxStatic"] as const)("answers 429 once the %s bucket is spent", async (bucket) => {
    spend(bucket);

    const response = await GET(request());

    await expectFailure(response, 429, "rate_limited");
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("spends the tile budget before validating the coordinates", async () => {
    spend("mapboxStatic", RATE_LIMITS.mapboxStatic.max - 1);

    await expectFailure(await GET(request("lat=abc")), 422, "validation_failed");
    await expectFailure(await GET(request("lat=abc")), 429, "rate_limited");
  });

  it.each([
    ["lng=20", "lat"],
    ["lat=&lng=20", "lat"],
    ["lat=%20&lng=20", "lat"],
    ["lat=abc&lng=20", "lat"],
    ["lat=Infinity&lng=20", "lat"],
    ["lat=91&lng=20", "lat"],
    ["lat=999&lng=20&lat=10", "lat"],
    ["lat=10", "lng"],
    ["lat=10&lng=", "lng"],
    ["lat=10&lng=181", "lng"],
    ["lat=10&lng=-181", "lng"],
  ])("rejects %s under the %s field without calling Mapbox", async (query, field) => {
    const error = await expectFailure(await GET(request(query)), 422, "validation_failed");

    expect(Object.keys(error.fields)).toEqual([field]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 500 without calling Mapbox when the token is not configured", async () => {
    vi.stubEnv("MAPBOX_ACCESS_TOKEN", "");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await expectFailure(await GET(request()), 500, "server_error");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(logged.mock.calls).toEqual([
      ["[maps] Map tile request failed:", "not configured"],
      ["[api] Unexpected error:", "Error"],
    ]);
  });

  it.each([
    ["a non-OK status", () => Promise.resolve(new Response("bad token secret-token", { status: 401 })), 401],
    ["an empty body", () => Promise.resolve(new Response(null, { status: 200 })), 200],
    [
      "a rejected fetch",
      () => Promise.reject(new TypeError("fetch failed: access_token=secret-token")),
      "network error",
    ],
  ])("answers 502 for %s, logging only the outcome", async (_label, upstream, outcome) => {
    fetchMock.mockImplementation(upstream);
    const logged = [
      vi.spyOn(console, "error").mockImplementation(() => {}),
      vi.spyOn(console, "warn").mockImplementation(() => {}),
      vi.spyOn(console, "log").mockImplementation(() => {}),
    ];

    const response = await GET(request());

    const body = await response.clone().text();
    const error = await expectFailure(response, 502, "upstream_error");
    expect(error.message).toBe("Could not load map tile.");
    expect(body).not.toContain("secret-token");
    expect(logged.flatMap((spy) => spy.mock.calls)).toEqual([["[maps] Map tile request failed:", outcome]]);
  });

  /** A Mapbox call that sends no response headers until its signal aborts. */
  const stalled = (_url: string, { signal }: { signal: AbortSignal }) =>
    new Promise<Response>((_resolve, reject) =>
      signal.addEventListener("abort", () => reject(new Error("aborted: access_token=secret-token")))
    );

  it("answers 502 when Mapbox sends no response headers within ten seconds", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(stalled);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const settled = vi.fn();
    const pending = GET(request()).then((response) => {
      settled();
      return response;
    });

    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    await expectFailure(await pending, 502, "upstream_error");
    expect(logged.mock.calls).toEqual([["[maps] Map tile request failed:", "timed out"]]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts the Mapbox fetch when the client goes away before the headers arrive", async () => {
    fetchMock.mockImplementation(stalled);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const client = new AbortController();
    const pending = GET(new Request(request().url, { signal: client.signal }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());

    client.abort();

    await expectFailure(await pending, 502, "upstream_error");
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    expect(logged.mock.calls).toEqual([["[maps] Map tile request failed:", "client disconnected"]]);
  });

  it("keeps the deadline off the tile body but the client signal on it", async () => {
    vi.useFakeTimers();
    const client = new AbortController();

    const response = await GET(new Request(request().url, { signal: client.signal }));
    const upstreamSignal: AbortSignal = fetchMock.mock.calls[0][1].signal;

    expect(response.status).toBe(200);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(upstreamSignal.aborted).toBe(false);
    client.abort();
    expect(upstreamSignal.aborted).toBe(true);
  });

  it("returns a stub PNG under the E2E flag without a token or an upstream call", async () => {
    vi.stubEnv("E2E_MAPBOX_STUB", "true");
    vi.stubEnv("MAPBOX_ACCESS_TOKEN", "");

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("private, max-age=3600");
    const png = Buffer.from(await response.arrayBuffer());
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(readPngChunks(png)).toEqual({ types: ["IHDR", "IDAT", "IEND"], corrupt: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("validates coordinates before serving the E2E stub", async () => {
    vi.stubEnv("E2E_MAPBOX_STUB", "true");

    await expectFailure(await GET(request("lat=91&lng=20")), 422, "validation_failed");
  });
});
