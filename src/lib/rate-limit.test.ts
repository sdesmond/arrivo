// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertRateLimitAvailable,
  assertWithinRateLimit,
  checkRateLimit,
  RateLimitError,
  RATE_LIMITS,
  resetRateLimits,
  spendRateLimitToken,
} from "./rate-limit";

const POLICY = { max: 3, windowMs: 60_000 };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-06-01T12:00:00Z"));
  resetRateLimits();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("checkRateLimit", () => {
  it("allows up to the maximum within a window, then blocks with a retry delay", () => {
    for (let call = 0; call < POLICY.max; call += 1) {
      expect(checkRateLimit("bucket", "user-1", POLICY)).toEqual({ limited: false });
    }
    vi.advanceTimersByTime(20_000);
    expect(checkRateLimit("bucket", "user-1", POLICY)).toEqual({ limited: true, retryAfterSeconds: 40 });
  });

  it("opens a new window once the old one has passed", () => {
    for (let call = 0; call < POLICY.max + 1; call += 1) checkRateLimit("bucket", "user-1", POLICY);
    vi.advanceTimersByTime(POLICY.windowMs);
    expect(checkRateLimit("bucket", "user-1", POLICY)).toEqual({ limited: false });
  });

  it("counts each user and each bucket separately", () => {
    for (let call = 0; call < POLICY.max; call += 1) checkRateLimit("bucket", "user-1", POLICY);
    expect(checkRateLimit("bucket", "user-2", POLICY)).toEqual({ limited: false });
    expect(checkRateLimit("other", "user-1", POLICY)).toEqual({ limited: false });
    expect(checkRateLimit("bucket", "user-1", POLICY).limited).toBe(true);
  });

  it("rounds a sub-second wait up to one second", () => {
    for (let call = 0; call < POLICY.max; call += 1) checkRateLimit("bucket", "user-1", POLICY);
    vi.advanceTimersByTime(POLICY.windowMs - 100);
    expect(checkRateLimit("bucket", "user-1", POLICY)).toEqual({ limited: true, retryAfterSeconds: 1 });
  });

  it("drops expired entries so the table cannot grow without bound", () => {
    for (let user = 0; user < 2_100; user += 1) checkRateLimit("bucket", `user-${user}`, POLICY);
    vi.advanceTimersByTime(POLICY.windowMs + 1);
    checkRateLimit("bucket", "fresh", POLICY);
    const store = globalThis.__rateLimitWindows as Map<string, unknown>;
    expect(store.size).toBe(1);
  });
});

describe("assertWithinRateLimit", () => {
  it("passes while under the limit and throws RateLimitError over it", () => {
    for (let call = 0; call < RATE_LIMITS.unsplashSearch.max; call += 1) {
      expect(() => assertWithinRateLimit("unsplashSearch", "user-1")).not.toThrow();
    }
    expect(() => assertWithinRateLimit("unsplashSearch", "user-1")).toThrow(RateLimitError);
    expect(() => assertWithinRateLimit("unsplashSearch", "user-1")).toThrow(/Too many requests/);
  });
});

describe("assertRateLimitAvailable", () => {
  const { max, windowMs } = RATE_LIMITS.mapboxRouting;

  function spend(times: number) {
    for (let call = 0; call < times; call += 1) spendRateLimitToken("mapboxRouting", "user-1");
  }

  it("never counts against the budget", () => {
    for (let call = 0; call < max + 1; call += 1) assertRateLimitAvailable("mapboxRouting", "user-1");
    expect(globalThis.__rateLimitWindows?.size ?? 0).toBe(0);

    spend(max - 1);
    assertRateLimitAvailable("mapboxRouting", "user-1");
    assertRateLimitAvailable("mapboxRouting", "user-1");
    expect(spendRateLimitToken("mapboxRouting", "user-1")).toBe(true);
  });

  it("throws with the retry delay once the window is spent", () => {
    spend(max);
    vi.advanceTimersByTime(20_000);

    expect(() => assertRateLimitAvailable("mapboxRouting", "user-1")).toThrow(RateLimitError);
    expect(() => assertRateLimitAvailable("mapboxRouting", "user-1")).toThrow(
      expect.objectContaining({ retryAfterSeconds: 40 })
    );
    expect(() => assertRateLimitAvailable("mapboxRouting", "user-2")).not.toThrow();
    expect(() => assertRateLimitAvailable("mapboxSearch", "user-1")).not.toThrow();
  });

  it("passes again once the spent window has passed", () => {
    spend(max);
    vi.advanceTimersByTime(windowMs);

    expect(() => assertRateLimitAvailable("mapboxRouting", "user-1")).not.toThrow();
  });
});

describe("spendRateLimitToken", () => {
  it("grants one token per call, then refuses at the limit until the window passes", () => {
    const { max, windowMs } = RATE_LIMITS.mapboxRouting;
    for (let call = 0; call < max; call += 1) {
      expect(spendRateLimitToken("mapboxRouting", "user-1")).toBe(true);
    }
    expect(spendRateLimitToken("mapboxRouting", "user-1")).toBe(false);
    expect(spendRateLimitToken("mapboxRouting", "user-2")).toBe(true);

    vi.advanceTimersByTime(windowMs);
    expect(spendRateLimitToken("mapboxRouting", "user-1")).toBe(true);
  });
});

describe("avatarUpload bucket", () => {
  it("allows a burst of retries but stops a flood of image decodes", () => {
    const { max, windowMs } = RATE_LIMITS.avatarUpload;
    expect(max).toBeGreaterThanOrEqual(5);
    expect(max).toBeLessThanOrEqual(20);
    for (let call = 0; call < max; call += 1) {
      expect(checkRateLimit("avatarUpload", "user-1", RATE_LIMITS.avatarUpload)).toEqual({ limited: false });
    }
    expect(checkRateLimit("avatarUpload", "user-1", RATE_LIMITS.avatarUpload)).toMatchObject({ limited: true });
    vi.advanceTimersByTime(windowMs);
    expect(checkRateLimit("avatarUpload", "user-1", RATE_LIMITS.avatarUpload)).toEqual({ limited: false });
  });
});

it("provides an isolated generous API budget", () => {
  expect(RATE_LIMITS.api.max).toBeGreaterThanOrEqual(300);
  for (let call = 0; call < RATE_LIMITS.api.max; call += 1) assertWithinRateLimit("api", "api-user");
  expect(() => assertWithinRateLimit("api", "api-user")).toThrow(RateLimitError);
  expect(() => assertWithinRateLimit("api", "another-user")).not.toThrow();
});
