// @vitest-environment node
import { MapboxError } from "@mapbox/search-js-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADMINISTRATIVE_LOCATION_TYPES,
  PROVIDER_TIMED_OUT,
  ProviderResponseError,
  describeProviderFailure,
  mapboxCoordinates,
  withMapboxTimeout,
} from "./mapbox";

describe("ADMINISTRATIVE_LOCATION_TYPES", () => {
  it("covers places from neighbourhoods to countries", () => {
    expect(ADMINISTRATIVE_LOCATION_TYPES).toEqual(["place", "locality", "neighborhood", "region", "country"]);
  });
});

describe("mapboxCoordinates", () => {
  it.each([[[2.35, 48.86]], [[-180, -90]], [[180, 90]]])("accepts %j", (coordinates) => {
    expect(mapboxCoordinates.safeParse(coordinates).success).toBe(true);
  });

  it.each([
    ["nothing", undefined],
    ["one coordinate", [2]],
    ["three coordinates", [2, 48, 10]],
    ["a string coordinate", ["2", 48]],
    ["a non-finite coordinate", [Number.NaN, 48]],
    ["a longitude out of range", [181, 48]],
    ["a latitude out of range", [2, -91]],
  ])("refuses %s", (_name, coordinates) => {
    expect(mapboxCoordinates.safeParse(coordinates).success).toBe(false);
  });
});

describe("describeProviderFailure", () => {
  const live = new AbortController().signal;

  it("reports a timeout whatever was thrown", () => {
    expect(describeProviderFailure(new MapboxError({ message: "secret" }, 500), AbortSignal.abort())).toBe(
      PROVIDER_TIMED_OUT
    );
    expect(PROVIDER_TIMED_OUT).toBe("timed out");
  });

  it.each([
    ["a Mapbox status error", new MapboxError({ message: "bad token secret" }, 401), "HTTP 401"],
    ["a provider response with a status", new ProviderResponseError("secret", 503), "HTTP 503"],
    ["an unusable provider response", new ProviderResponseError("secret"), "unexpected response"],
    ["an unreadable body", new SyntaxError("Unexpected token in secret"), "unexpected response"],
    ["a fetch failure", new TypeError("fetch failed: access_token=secret"), "request failed"],
    ["a thrown string", "secret", "request failed"],
  ])("names %s without its message", (_name, error, cause) => {
    expect(describeProviderFailure(error, live)).toBe(cause);
  });
});

describe("withMapboxTimeout", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const untilAborted = (signal: AbortSignal) =>
    new Promise<never>((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));

  it("returns the result and clears its timer", async () => {
    const onFailure = vi.fn();

    await expect(withMapboxTimeout(async () => "done", onFailure)).resolves.toBe("done");

    expect(onFailure).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts the request at ten seconds, reports the timeout once and rethrows", async () => {
    const onFailure = vi.fn();
    let signal: AbortSignal | undefined;
    const outcome = expect(
      withMapboxTimeout((requestSignal) => {
        signal = requestSignal;
        return untilAborted(requestSignal);
      }, onFailure)
    ).rejects.toThrow("aborted");

    await vi.advanceTimersByTimeAsync(9_999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    await outcome;
    expect(onFailure).toHaveBeenCalledExactlyOnceWith(PROVIDER_TIMED_OUT);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports a failure before the deadline, rethrows the same error and clears its timer", async () => {
    const onFailure = vi.fn();
    const failure = new MapboxError({}, 429);

    await expect(withMapboxTimeout(() => Promise.reject(failure), onFailure)).rejects.toBe(failure);

    expect(onFailure).toHaveBeenCalledExactlyOnceWith("HTTP 429");
    expect(vi.getTimerCount()).toBe(0);
  });
});
