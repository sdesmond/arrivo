// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { assertWithinRateLimit, mockSearchBoxSuggest, mockSearchBoxRetrieve } = vi.hoisted(() => ({
  assertWithinRateLimit: vi.fn(),
  mockSearchBoxSuggest: vi.fn(),
  mockSearchBoxRetrieve: vi.fn(),
}));
vi.mock("@/lib/rate-limit", () => ({ assertWithinRateLimit }));
vi.mock("@mapbox/search-js-core", async (original) => ({
  MapboxError: (await original<typeof import("@mapbox/search-js-core")>()).MapboxError,
  SearchBoxCore: vi.fn(function (this: Record<string, unknown>) {
    this.suggest = mockSearchBoxSuggest;
    this.retrieve = mockSearchBoxRetrieve;
  }),
  SessionToken: vi.fn(function () {}),
}));
import { MapboxError } from "@mapbox/search-js-core";
import { searchCoverImages, resolveDestinationCenter, trackUnsplashDownload } from "./cover-search";
import { MAX_COVER_SEARCH_PAGE, MAX_COVER_SEARCH_PAGE_SIZE } from "@/lib/validation-limits";
const actor = { userId: "user-1" };
// Provider failures are logged: keep them out of the test output and open to assertions.
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());
const logged = () => vi.mocked(console.error).mock.calls;
describe("searchCoverImages", () => {
  const mockFetch = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", mockFetch);
    vi.stubEnv("UNSPLASH_ACCESS_KEY", "test-unsplash-key");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("maps Unsplash response to the action return shape", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          {
            id: "abc123",
            urls: { regular: "https://images.unsplash.com/abc" },
            user: {
              name: "John Photographer",
              links: { html: "https://unsplash.com/@john-photographer" },
            },
            alt_description: "Tokyo skyline",
            description: null,
          },
        ],
      }),
    });

    await expect(searchCoverImages(actor, "Tokyo")).resolves.toEqual([
      {
        id: "abc123",
        url: "https://images.unsplash.com/abc",
        photographer: "John Photographer",
        photographerUrl: "https://unsplash.com/@john-photographer",
        alt: "Tokyo skyline",
      },
    ]);
    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.unsplash.com/search/photos?query=Tokyo+travel&orientation=landscape&page=1&per_page=19",
      {
        signal: expect.any(AbortSignal),
        headers: {
          Authorization: "Client-ID test-unsplash-key",
        },
      }
    );
  });

  it("simplifies verbose location queries to city + region before calling Unsplash", async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ results: [] }) });

    await searchCoverImages(actor, "Heber City, Utah, United States");

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("query=Heber%20City%2C%20Utah+travel"),
      expect.anything()
    );
  });

  it("leaves 2-part location queries unchanged", async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ results: [] }) });

    await searchCoverImages(actor, "Paris, France");

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("query=Paris%2C%20France+travel"),
      expect.anything()
    );
  });

  it("leaves single-part queries unchanged", async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ results: [] }) });

    await searchCoverImages(actor, "Tokyo");

    expect(mockFetch).toHaveBeenCalledWith(expect.stringContaining("query=Tokyo+travel"), expect.anything());
  });

  it("throws when Unsplash returns a non-ok status", async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 401 });

    await expect(searchCoverImages(actor, "Tokyo")).rejects.toThrow("Unsplash search error: 401");
  });

  it("throws when the Unsplash key is missing", async () => {
    vi.stubEnv("UNSPLASH_ACCESS_KEY", "");

    await expect(searchCoverImages(actor, "Tokyo")).rejects.toThrow("UNSPLASH_ACCESS_KEY is not configured");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("throws when query is empty", async () => {
    await expect(searchCoverImages(actor, "")).rejects.toThrow("Search query must not be empty");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("throws when fetch network request fails", async () => {
    mockFetch.mockRejectedValue(new Error("Network failure"));

    await expect(searchCoverImages(actor, "Tokyo")).rejects.toThrow("Unsplash search request failed: Network failure");
  });

  it("throws when response JSON is malformed", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => {
        throw new SyntaxError("Unexpected token");
      },
    });

    await expect(searchCoverImages(actor, "Tokyo")).rejects.toThrow("Unsplash search request failed");
  });

  describe("untrusted Unsplash results", () => {
    const valid = {
      id: "ok",
      urls: { regular: "https://images.unsplash.com/ok" },
      user: { name: "Ana", links: { html: "https://unsplash.com/@ana" } },
      alt_description: null,
      description: null,
    };
    const withUser = (user: unknown) => ({ ...valid, id: "bad", user });
    const respond = (body: unknown) => mockFetch.mockResolvedValue({ ok: true, json: async () => body });
    afterEach(() => vi.restoreAllMocks());

    it.each([
      ["no id", { ...valid, id: "" }],
      ["a non-http image URL", { ...valid, id: "bad", urls: { regular: "javascript:alert(1)" } }],
      ["no image URL", { ...valid, id: "bad", urls: {} }],
      ["a non-http profile URL", withUser({ name: "Ana", links: { html: "javascript:alert(1)" } })],
      ["a blank photographer", withUser({ name: "  ", links: { html: "https://unsplash.com/@ana" } })],
      ["an oversized photographer", withUser({ name: "a".repeat(201), links: { html: "https://unsplash.com/@a" } })],
      ["no user", { ...valid, id: "bad", user: null }],
      ["a numeric description", { ...valid, id: "bad", alt_description: 7 }],
      ["a non-object", "nope"],
    ])("drops a result with %s and keeps the rest", async (_name, malformed) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      respond({ results: [malformed, valid] });
      const results = await searchCoverImages(actor, "Tokyo");
      expect(results.map((result) => result.id)).toEqual(["ok"]);
      expect(warn).toHaveBeenCalledExactlyOnceWith("[cover-search] dropped 1 malformed Unsplash result(s)");
    });

    it("trims the photographer the cover PUT would trim", async () => {
      respond({ results: [{ ...valid, user: { name: " Ana ", links: { html: "https://unsplash.com/@ana" } } }] });
      expect((await searchCoverImages(actor, "Tokyo"))[0].photographer).toBe("Ana");
    });

    it("accepts a result with no description fields", async () => {
      const bare: Record<string, unknown> = { ...valid };
      delete bare.alt_description;
      delete bare.description;
      respond({ results: [bare] });
      expect(await searchCoverImages(actor, "Tokyo")).toEqual([expect.objectContaining({ id: "ok", alt: "" })]);
    });

    it.each([
      ["no results array", {}],
      ["a non-array results", { results: "nope" }],
      ["a null body", null],
    ])("throws for a response with %s", async (_name, body) => {
      respond(body);
      await expect(searchCoverImages(actor, "Tokyo")).rejects.toThrow(
        "Unsplash search request failed: Unsplash returned an unexpected response"
      );
    });
  });

  it("returns empty array when results are empty", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ results: [] }),
    });

    await expect(searchCoverImages(actor, "Tokyo")).resolves.toEqual([]);
  });

  it("uses description as fallback when alt_description is null", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          {
            id: "xyz",
            urls: { regular: "https://images.unsplash.com/xyz" },
            user: { name: "Jane", links: { html: "https://unsplash.com/@jane" } },
            alt_description: null,
            description: "A beautiful view",
          },
        ],
      }),
    });

    const result = await searchCoverImages(actor, "Paris");
    expect(result[0].alt).toBe("A beautiful view");
  });

  it("uses empty string when both alt_description and description are null", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          {
            id: "xyz",
            urls: { regular: "https://images.unsplash.com/xyz" },
            user: { name: "Jane", links: { html: "https://unsplash.com/@jane" } },
            alt_description: null,
            description: null,
          },
        ],
      }),
    });

    const result = await searchCoverImages(actor, "Paris");
    expect(result[0].alt).toBe("");
  });

  it("returns stub photographer profile urls in E2E mode", async () => {
    vi.stubEnv("E2E_UNSPLASH_STUB", "true");
    vi.stubEnv("UNSPLASH_ACCESS_KEY", "");

    const results = await searchCoverImages(actor, "Paris", { page: 1, perPage: 2 });

    expect(results).toEqual([
      expect.objectContaining({
        id: "stub-paris-1",
        photographer: "Stub Photographer 1",
        photographerUrl: "https://unsplash.com/@stub-photographer-1",
        alt: "Paris travel photo 1",
      }),
      expect.objectContaining({
        id: "stub-paris-2",
        photographer: "Stub Photographer 2",
        photographerUrl: "https://unsplash.com/@stub-photographer-2",
        alt: "Paris travel photo 2",
      }),
    ]);
    expect(results[0]?.url).toContain("data:image/svg+xml");
    expect(results[1]?.url).toContain("data:image/svg+xml");

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("escapes XML-sensitive characters from the query in the stub image", async () => {
    vi.stubEnv("E2E_UNSPLASH_STUB", "true");
    vi.stubEnv("UNSPLASH_ACCESS_KEY", "");

    const results = await searchCoverImages(actor, `Tom & "Jerry" <b>'s`, { page: 1, perPage: 1 });

    const svg = decodeURIComponent((results[0]?.url ?? "").slice("data:image/svg+xml;charset=utf-8,".length));
    expect(svg).toContain("Tom &amp; &quot;Jerry&quot; &lt;b&gt;&apos;s");
    expect(svg).not.toContain("<b>");
    expect(svg).not.toMatch(/&(?!amp;|quot;|lt;|gt;|apos;)/);
  });
});

describe("search budgets and caps", () => {
  const mockFetch = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", mockFetch);
    vi.stubEnv("UNSPLASH_ACCESS_KEY", "key");
    assertWithinRateLimit.mockImplementation(() => undefined);
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ results: [] }) });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const overBudget = () =>
    assertWithinRateLimit.mockImplementation(() => {
      throw new Error("Too many requests");
    });
  it("searchCoverImages spends the Unsplash budget before calling Unsplash", async () => {
    overBudget();

    await expect(searchCoverImages(actor, "Tokyo")).rejects.toThrow("Too many requests");

    expect(assertWithinRateLimit).toHaveBeenCalledWith("unsplashSearch", "user-1");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("searchCoverImages leaves the E2E stub outside the budget", async () => {
    vi.stubEnv("E2E_UNSPLASH_STUB", "true");

    await searchCoverImages(actor, "Tokyo", { perPage: 2 });

    expect(assertWithinRateLimit).not.toHaveBeenCalled();
  });

  it.each([
    ["perPage above the Unsplash maximum", { perPage: MAX_COVER_SEARCH_PAGE_SIZE + 1 }],
    ["a fractional perPage", { perPage: 2.5 }],
    ["page above the cap", { page: MAX_COVER_SEARCH_PAGE + 1 }],
    ["a fractional page", { page: 1.5 }],
    ["NaN perPage", { perPage: Number.NaN }],
  ])("searchCoverImages rejects %s before spending a request", async (_label, options) => {
    await expect(searchCoverImages(actor, "Tokyo", options)).rejects.toThrow(/Search page/);

    expect(assertWithinRateLimit).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("searchCoverImages accepts the largest page and page size", async () => {
    await searchCoverImages(actor, "Tokyo", { page: MAX_COVER_SEARCH_PAGE, perPage: MAX_COVER_SEARCH_PAGE_SIZE });

    expect(mockFetch.mock.calls[0][0]).toContain(
      `page=${MAX_COVER_SEARCH_PAGE}&per_page=${MAX_COVER_SEARCH_PAGE_SIZE}`
    );
  });
});

describe("destination center", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("MAPBOX_ACCESS_TOKEN", "token");
    mockSearchBoxSuggest.mockResolvedValue({ suggestions: [{ mapbox_id: "place" }] });
    mockSearchBoxRetrieve.mockResolvedValue({ features: [{ geometry: { coordinates: [2, 48] } }] });
  });
  afterEach(() => vi.unstubAllEnvs());
  it("returns null for an empty name or missing token without spending budget", async () => {
    expect(await resolveDestinationCenter(actor, " ")).toBeNull();
    vi.stubEnv("MAPBOX_ACCESS_TOKEN", "");
    expect(await resolveDestinationCenter(actor, "Paris")).toBeNull();
    expect(assertWithinRateLimit).not.toHaveBeenCalled();
  });
  it("keeps the E2E stub outside the budget", async () => {
    vi.stubEnv("E2E_MAPBOX_STUB", "true");
    expect(await resolveDestinationCenter(actor, "Paris")).toEqual([2.3488, 48.8534]);
    expect(assertWithinRateLimit).not.toHaveBeenCalled();
  });
  it("resolves coordinates using the actor budget", async () => {
    expect(await resolveDestinationCenter(actor, "Paris")).toEqual([2, 48]);
    expect(assertWithinRateLimit).toHaveBeenCalledWith("mapboxSearch", "user-1");
  });
  it("lets budget errors reach the transport", async () => {
    assertWithinRateLimit.mockImplementation(() => {
      throw new Error("Too many requests");
    });
    await expect(resolveDestinationCenter(actor, "Paris")).rejects.toThrow("Too many requests");
    expect(mockSearchBoxSuggest).not.toHaveBeenCalled();
  });
  it("returns null for missing suggestions or geometry and upstream errors", async () => {
    mockSearchBoxSuggest.mockResolvedValueOnce({ suggestions: [] });
    expect(await resolveDestinationCenter(actor, "Paris")).toBeNull();
    mockSearchBoxRetrieve.mockResolvedValueOnce({ features: [{}] });
    expect(await resolveDestinationCenter(actor, "Paris")).toBeNull();
    mockSearchBoxSuggest.mockRejectedValueOnce(new Error("offline"));
    expect(await resolveDestinationCenter(actor, "Paris")).toBeNull();
  });
  it.each([
    ["one coordinate", [2]],
    ["three coordinates", [2, 48, 10]],
    ["a string coordinate", ["2", 48]],
    ["a non-finite coordinate", [Number.NaN, 48]],
    ["a longitude out of range", [181, 48]],
    ["a latitude out of range", [2, -91]],
    ["no coordinates", undefined],
  ])("returns null for geometry with %s", async (_name, coordinates) => {
    mockSearchBoxRetrieve.mockResolvedValueOnce({ features: [{ geometry: { coordinates } }] });
    expect(await resolveDestinationCenter(actor, "Paris")).toBeNull();
  });
  it("accepts the coordinate bounds themselves", async () => {
    mockSearchBoxRetrieve.mockResolvedValueOnce({ features: [{ geometry: { coordinates: [-180, 90] } }] });
    expect(await resolveDestinationCenter(actor, "Paris")).toEqual([-180, 90]);
  });
});

describe("upstream failure bounds", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers();
    vi.stubEnv("UNSPLASH_ACCESS_KEY", "key");
    vi.stubEnv("MAPBOX_ACCESS_TOKEN", "token");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it("aborts Unsplash at ten seconds and clears its timer", async () => {
    const fetch = vi.fn(
      (_url: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))))
    );
    vi.stubGlobal("fetch", fetch);
    const pending = expect(searchCoverImages(actor, "Paris")).rejects.toThrow("aborted");
    await vi.advanceTimersByTimeAsync(9999);
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(vi.getTimerCount()).toBe(0);
  });
  it("aborts Mapbox at ten seconds and resolves null", async () => {
    mockSearchBoxSuggest.mockImplementation(
      (_name: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))))
    );
    const pending = resolveDestinationCenter(actor, "Paris");
    await vi.advanceTimersByTimeAsync(10000);
    expect(await pending).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("normalizes non-Error Unsplash failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue("offline"));
    await expect(searchCoverImages(actor, "Paris")).rejects.toThrow("Unsplash search request failed: Unknown error");
  });
});

describe("failure logging", () => {
  const mockFetch = vi.fn();
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", mockFetch);
    vi.stubEnv("UNSPLASH_ACCESS_KEY", "secret-unsplash-key");
    vi.stubEnv("MAPBOX_ACCESS_TOKEN", "secret-mapbox-token");
    vi.stubEnv("E2E_UNSPLASH_STUB", "");
    vi.stubEnv("E2E_MAPBOX_STUB", "");
    mockSearchBoxSuggest.mockResolvedValue({ suggestions: [{ mapbox_id: "place" }] });
    mockSearchBoxRetrieve.mockResolvedValue({ features: [{ geometry: { coordinates: [2, 48] } }] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const coverLine = "[unsplash] Cover search failed:";
  const centerLine = "[mapbox] Destination lookup failed:";
  const stalled = (_input: string, { signal }: { signal: AbortSignal }) =>
    new Promise<never>((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));

  it("logs a missing Unsplash key", async () => {
    vi.stubEnv("UNSPLASH_ACCESS_KEY", "");

    await expect(searchCoverImages(actor, "Tokyo")).rejects.toThrow("UNSPLASH_ACCESS_KEY is not configured");

    expect(logged()).toEqual([[coverLine, "not configured"]]);
  });

  it.each([
    ["a provider status", () => Promise.resolve({ ok: false, status: 403 }), "HTTP 403"],
    [
      "a failed request",
      () => Promise.reject(new TypeError("fetch failed: query=Tokyo secret-unsplash-key")),
      "request failed",
    ],
    [
      "an unreadable body",
      () => Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError("Unexpected token")) }),
      "unexpected response",
    ],
    ["an unexpected body", () => Promise.resolve({ ok: true, json: async () => ({}) }), "unexpected response"],
  ])("logs one line for %s from Unsplash", async (_name, upstream, cause) => {
    mockFetch.mockImplementation(upstream);

    await expect(searchCoverImages(actor, "Tokyo")).rejects.toThrow("Unsplash search request failed");

    expect(logged()).toEqual([[coverLine, cause]]);
  });

  it("logs an Unsplash timeout", async () => {
    vi.useFakeTimers();
    mockFetch.mockImplementation(stalled);
    const outcome = expect(searchCoverImages(actor, "Tokyo")).rejects.toThrow("aborted");

    await vi.advanceTimersByTimeAsync(10_000);

    await outcome;
    expect(logged()).toEqual([[coverLine, "timed out"]]);
  });

  it("logs a missing Mapbox token and still resolves null", async () => {
    vi.stubEnv("MAPBOX_ACCESS_TOKEN", "");

    await expect(resolveDestinationCenter(actor, "Paris")).resolves.toBeNull();

    expect(logged()).toEqual([[centerLine, "not configured"]]);
  });

  it.each([
    ["suggest", mockSearchBoxSuggest],
    ["retrieve", mockSearchBoxRetrieve],
  ])("logs the status when %s is refused and still resolves null", async (_name, provider) => {
    provider.mockRejectedValueOnce(new MapboxError({ message: "secret-mapbox-token Paris" }, 429));

    await expect(resolveDestinationCenter(actor, "Paris")).resolves.toBeNull();

    expect(logged()).toEqual([[centerLine, "HTTP 429"]]);
  });

  it("logs a Mapbox timeout and still resolves null", async () => {
    vi.useFakeTimers();
    mockSearchBoxSuggest.mockImplementation(stalled);
    const pending = resolveDestinationCenter(actor, "Paris");

    await vi.advanceTimersByTimeAsync(10_000);

    await expect(pending).resolves.toBeNull();
    expect(logged()).toEqual([[centerLine, "timed out"]]);
  });

  it("logs unusable coordinates and still resolves null", async () => {
    mockSearchBoxRetrieve.mockResolvedValueOnce({ features: [{}] });

    await expect(resolveDestinationCenter(actor, "Paris")).resolves.toBeNull();

    expect(logged()).toEqual([[centerLine, "unexpected response"]]);
  });

  it("logs nothing for a blank name, no suggestions or a successful lookup", async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ results: [] }) });
    await resolveDestinationCenter(actor, " ");
    await resolveDestinationCenter(actor, "Paris");
    mockSearchBoxSuggest.mockResolvedValueOnce({ suggestions: [] });
    await resolveDestinationCenter(actor, "Nowhere");
    await searchCoverImages(actor, "Paris");

    expect(logged()).toEqual([]);
  });
});

describe("download tracking", () => {
  const url = "https://api.unsplash.com/photos/abc/download?ixid=1";
  const mockFetch = vi.fn();
  beforeEach(() => {
    mockFetch.mockReset().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", mockFetch);
    vi.stubEnv("UNSPLASH_ACCESS_KEY", "key");
    vi.stubEnv("E2E_UNSPLASH_STUB", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("calls the download endpoint with the access key and no redirects", async () => {
    await trackUnsplashDownload(url);
    expect(mockFetch).toHaveBeenCalledWith(
      url,
      expect.objectContaining({ headers: { Authorization: "Client-ID key" }, redirect: "error" })
    );
  });
  it("does nothing without a key or in E2E mode", async () => {
    vi.stubEnv("UNSPLASH_ACCESS_KEY", "");
    await trackUnsplashDownload(url);
    vi.stubEnv("UNSPLASH_ACCESS_KEY", "key");
    vi.stubEnv("E2E_UNSPLASH_STUB", "true");
    await trackUnsplashDownload(url);
    expect(mockFetch).not.toHaveBeenCalled();
  });
  it("logs a failure and never rejects", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 403 }).mockRejectedValueOnce(new Error("offline"));
    await expect(trackUnsplashDownload(url)).resolves.toBeUndefined();
    await expect(trackUnsplashDownload(url)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledTimes(2);
  });
  it("keeps a result's download URL only when it is Unsplash's", async () => {
    const photo = (download: string) => ({
      id: "abc",
      urls: { regular: "https://images.unsplash.com/photo" },
      user: { name: "Photo", links: { html: "https://unsplash.com/@photo" } },
      links: { download_location: download },
    });
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ results: [photo(url), photo("https://evil.test/x")] }),
    });
    const results = await searchCoverImages(actor, "Paris");
    expect(results.map((result) => result.downloadUrl)).toEqual([url, undefined]);
  });
});
