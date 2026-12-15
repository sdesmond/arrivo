import { describe, expect, it } from "vitest";
import {
  DELTA_SYNC_GZIP_LIMIT_BYTES,
  TRIP_SHAPES,
  decideDeltaSync,
  percentile,
  summarize,
  validateBaseUrl,
} from "./measure-trip-snapshot.mjs";

describe("TRIP_SHAPES", () => {
  it("makes the large trip bigger than the typical one in every count", () => {
    for (const key of Object.keys(TRIP_SHAPES.typical)) {
      expect(TRIP_SHAPES.large[key]).toBeGreaterThan(TRIP_SHAPES.typical[key]);
    }
  });
});

describe("percentile", () => {
  it("picks the nearest rank from unsorted values", () => {
    const values = [5, 1, 4, 2, 3];
    expect(percentile(values, 50)).toBe(3);
    expect(percentile(values, 95)).toBe(5);
    expect(percentile(values, 0)).toBe(1);
    expect(values).toEqual([5, 1, 4, 2, 3]);
  });
  it("is zero for no values", () => {
    expect(percentile([], 50)).toBe(0);
  });
});

describe("summarize", () => {
  it("measures raw, gzip and brotli bytes and request times", () => {
    const body = JSON.stringify({ name: "x".repeat(2000) });
    const result = summarize("typical", { days: 3 }, body, [4, 2, 3, 1, 5]);
    expect(result).toMatchObject({
      trip: "typical",
      counts: { days: 3 },
      rawBytes: Buffer.byteLength(body),
      p50Ms: 3,
      p95Ms: 5,
    });
    expect(result.gzipBytes).toBeLessThan(result.rawBytes);
    expect(result.brotliBytes).toBeLessThan(result.rawBytes);
  });
});

describe("decideDeltaSync", () => {
  it("keeps full snapshots at or under 200 KB gzip", () => {
    expect(DELTA_SYNC_GZIP_LIMIT_BYTES).toBe(204800);
    expect(decideDeltaSync(204799)).toBe("no-delta-sync");
    expect(decideDeltaSync(204800)).toBe("no-delta-sync");
  });
  it("proposes delta sync above the limit", () => {
    expect(decideDeltaSync(204801)).toBe("propose-delta-sync");
  });
});

describe("validateBaseUrl", () => {
  it("accepts loopback hosts", () => {
    expect(() => validateBaseUrl("http://localhost:3000")).not.toThrow();
    expect(() => validateBaseUrl("http://127.0.0.1:3000")).not.toThrow();
  });
  it("refuses remote or missing hosts", () => {
    expect(() => validateBaseUrl("https://arrivo.example.com")).toThrow(/local/);
    expect(() => validateBaseUrl("")).toThrow(/BENCHMARK_BASE_URL/);
    expect(() => validateBaseUrl(undefined)).toThrow(/BENCHMARK_BASE_URL/);
  });
});
