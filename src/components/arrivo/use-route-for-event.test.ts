import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { TripEvent } from "@/data/types";

const { mockApi } = vi.hoisted(() => ({
  mockApi: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({
  api: mockApi,
}));

import { eventDistance } from "@/lib/api/contract/routing";
import { useRouteForEvent } from "./use-route-for-event";

function makeEvent(overrides: Partial<TripEvent> = {}): TripEvent {
  return {
    version: 1,
    id: "event-1",
    name: "Louvre Museum",
    position: 0,
    locationLat: 48.8606,
    locationLng: 2.3376,
    ...overrides,
  };
}

function mockGeolocation(getCurrentPosition: (success: PositionCallback, error?: PositionErrorCallback) => void) {
  Object.defineProperty(navigator, "geolocation", {
    value: { getCurrentPosition },
    configurable: true,
  });
}

interface MockPermissionStatus {
  state: PermissionState;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
}

function mockPermissionStatus(state: PermissionState): MockPermissionStatus {
  return { state, addEventListener: vi.fn(), removeEventListener: vi.fn() };
}

function mockPermissions(status: MockPermissionStatus | (() => Promise<MockPermissionStatus>)) {
  Object.defineProperty(navigator, "permissions", {
    value: { query: vi.fn().mockImplementation(typeof status === "function" ? status : () => Promise.resolve(status)) },
    configurable: true,
  });
}

function removePermissionsApi() {
  Object.defineProperty(navigator, "permissions", { value: undefined, configurable: true });
}

function setDocumentHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

async function flushMicrotasks() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

const fakePosition = { coords: { latitude: 40, longitude: -70 } } as GeolocationPosition;

interface PendingRequest {
  resolve: (result: unknown) => void;
  reject: (reason: Error) => void;
}

describe("useRouteForEvent", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockApi.mockReset();
    mockApi.mockResolvedValue({ status: "ready", distanceMeters: 500, durationSeconds: 300 });
    setDocumentHidden(false);
    mockGeolocation(vi.fn());
    mockPermissions(mockPermissionStatus("granted"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("granted permission — route fetching (unchanged behavior)", () => {
    it("returns loading state initially", () => {
      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));
      expect(result.current.routeResult).toEqual({ status: "loading" });
      expect(result.current.geolocationStatus).toBeNull();
    });

    it("returns ready state after a successful fetch", async () => {
      mockGeolocation((success) => success(fakePosition));
      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));

      await flushMicrotasks();

      expect(result.current.routeResult).toEqual({ status: "ready", distanceMeters: 500, durationSeconds: 300 });
      expect(result.current.geolocationStatus).toBeNull();
      expect(mockApi).toHaveBeenCalledWith(eventDistance, {
        params: { tripId: "trip-1" },
        body: { origin: { lat: 40, lng: -70 }, destination: { lat: 48.8606, lng: 2.3376 }, transitMode: "walk" },
      });
      expect(mockApi.mock.calls[0][1]).not.toHaveProperty("idempotencyKey");
    });

    it("returns unavailable when the fetch rejects", async () => {
      mockApi.mockRejectedValue(new Error("boom"));
      mockGeolocation((success) => success(fakePosition));
      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));

      await flushMicrotasks();

      expect(result.current.routeResult).toEqual({ status: "unavailable" });
    });

    it("returns unavailable when the fetch answers 422", async () => {
      mockApi.mockRejectedValue(
        Object.assign(new Error("Check the submitted fields."), { status: 422, code: "validation_failed" })
      );
      mockGeolocation((success) => success(fakePosition));
      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));

      await flushMicrotasks();

      expect(result.current.routeResult).toEqual({ status: "unavailable" });
    });

    it("returns routeResult null when getCurrentPosition fails despite granted permission", async () => {
      mockGeolocation((_success, error) => {
        error?.({ code: 1, message: "denied" } as GeolocationPositionError);
      });
      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));

      await flushMicrotasks();

      expect(result.current.routeResult).toBeNull();
    });

    it("returns routeResult null when the browser has no geolocation API", async () => {
      Object.defineProperty(navigator, "geolocation", { value: undefined, configurable: true });
      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));

      await flushMicrotasks();

      expect(result.current.routeResult).toBeNull();
      expect(mockApi).not.toHaveBeenCalled();
    });

    it("returns nulls immediately when the event has no coordinates", () => {
      const { result } = renderHook(() =>
        useRouteForEvent(makeEvent({ locationLat: undefined, locationLng: undefined }), "trip-1", "walk")
      );
      expect(result.current.routeResult).toBeNull();
      expect(result.current.geolocationStatus).toBeNull();
      expect(mockApi).not.toHaveBeenCalled();
    });

    it("does not request geolocation when mounted in a hidden tab", () => {
      const getCurrentPosition = vi.fn();
      mockGeolocation(getCurrentPosition);
      Object.defineProperty(document, "hidden", { value: true, configurable: true });

      renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));

      expect(getCurrentPosition).not.toHaveBeenCalled();
    });

    it("resets to loading when the destination changes", async () => {
      let resolveRoute: (result: {
        status: "ready";
        distanceMeters: number;
        durationSeconds: number;
      }) => void = () => {};
      mockApi.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveRoute = resolve;
          })
      );
      mockGeolocation((success) => success(fakePosition));
      const { result, rerender } = renderHook(({ event }) => useRouteForEvent(event, "trip-1", "walk"), {
        initialProps: { event: makeEvent() },
      });

      await flushMicrotasks();
      rerender({ event: makeEvent({ locationLat: 48.85, locationLng: 2.35 }) });

      expect(result.current.routeResult).toEqual({ status: "loading" });
      resolveRoute({ status: "ready", distanceMeters: 500, durationSeconds: 300 });
    });

    it("ignores a stale request after a newer refresh resolves", async () => {
      const resolvers: Array<(result: { status: "ready"; distanceMeters: number; durationSeconds: number }) => void> =
        [];
      mockApi.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolvers.push(resolve);
          })
      );
      mockGeolocation((success) => success(fakePosition));
      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));

      await flushMicrotasks();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      resolvers[1]({ status: "ready", distanceMeters: 800, durationSeconds: 600 });
      await flushMicrotasks();
      resolvers[0]({ status: "ready", distanceMeters: 100, durationSeconds: 60 });
      await flushMicrotasks();

      expect(result.current.routeResult).toEqual({ status: "ready", distanceMeters: 800, durationSeconds: 600 });
    });

    it("ignores a stale rejection after a newer refresh resolves", async () => {
      const rejecters: Array<(reason: Error) => void> = [];
      mockApi
        .mockImplementationOnce(
          () =>
            new Promise((_resolve, reject) => {
              rejecters.push(reject);
            })
        )
        .mockResolvedValue({ status: "ready", distanceMeters: 800, durationSeconds: 600 });
      mockGeolocation((success) => success(fakePosition));
      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));

      await flushMicrotasks();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      rejecters[0](new Error("late"));
      await flushMicrotasks();

      expect(result.current.routeResult).toEqual({ status: "ready", distanceMeters: 800, durationSeconds: 600 });
    });

    it.each([
      ["response", (settle: PendingRequest) => settle.resolve({ status: "ready", distanceMeters: 100 })],
      ["rejection", (settle: PendingRequest) => settle.reject(new Error("late"))],
    ])("ignores a late %s for the previous destination", async (_label, settleLate) => {
      const pending: PendingRequest[] = [];
      mockApi.mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            pending.push({ resolve, reject });
          })
      );
      mockGeolocation((success) => success(fakePosition));
      const { result, rerender } = renderHook(({ event }) => useRouteForEvent(event, "trip-1", "walk"), {
        initialProps: { event: makeEvent() },
      });

      await flushMicrotasks();
      rerender({ event: makeEvent({ locationLat: 48.85, locationLng: 2.35 }) });
      await flushMicrotasks();
      expect(pending).toHaveLength(2);
      settleLate(pending[0]);
      await flushMicrotasks();

      expect(result.current.routeResult).toEqual({ status: "loading" });

      pending[1].resolve({ status: "ready", distanceMeters: 800, durationSeconds: 600 });
      await flushMicrotasks();

      expect(result.current.routeResult).toEqual({ status: "ready", distanceMeters: 800, durationSeconds: 600 });
    });

    it("uses a bounded geolocation request", async () => {
      const getCurrentPosition = vi.fn();
      mockGeolocation(getCurrentPosition);

      renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));
      await flushMicrotasks();

      expect(getCurrentPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), { timeout: 3000 });
    });

    it("refreshes after 60 seconds", async () => {
      mockGeolocation((success) => success(fakePosition));
      renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));

      await flushMicrotasks();
      expect(mockApi).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });

      expect(mockApi).toHaveBeenCalledTimes(2);
    });

    it("pauses refresh when document is hidden", async () => {
      mockGeolocation((success) => success(fakePosition));
      renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));

      await flushMicrotasks();
      expect(mockApi).toHaveBeenCalledTimes(1);

      act(() => setDocumentHidden(true));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(120_000);
      });

      expect(mockApi).toHaveBeenCalledTimes(1);
    });

    it("resumes refresh when the tab becomes visible again", async () => {
      mockGeolocation((success) => success(fakePosition));
      renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));

      await flushMicrotasks();
      expect(mockApi).toHaveBeenCalledTimes(1);

      act(() => setDocumentHidden(true));
      act(() => setDocumentHidden(false));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });

      expect(mockApi).toHaveBeenCalledTimes(3);
    });

    it("cleans up the interval and listener on unmount", async () => {
      const removeEventListenerSpy = vi.spyOn(document, "removeEventListener");
      mockGeolocation((success) => success(fakePosition));
      const { unmount } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));

      await flushMicrotasks();
      expect(mockApi).toHaveBeenCalledTimes(1);

      unmount();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(120_000);
      });

      expect(mockApi).toHaveBeenCalledTimes(1);
      expect(removeEventListenerSpy).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
    });
  });

  describe("geolocation permission detection", () => {
    it("returns geolocationStatus prompt and skips getCurrentPosition when permission is prompt", async () => {
      const getCurrentPosition = vi.fn();
      mockGeolocation(getCurrentPosition);
      mockPermissions(mockPermissionStatus("prompt"));

      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));
      await flushMicrotasks();

      expect(result.current.routeResult).toBeNull();
      expect(result.current.geolocationStatus).toEqual({ state: "prompt", permissionState: "prompt" });
      expect(getCurrentPosition).not.toHaveBeenCalled();
    });

    it("returns geolocationStatus denied and skips getCurrentPosition when permission is denied", async () => {
      const getCurrentPosition = vi.fn();
      mockGeolocation(getCurrentPosition);
      mockPermissions(mockPermissionStatus("denied"));

      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));
      await flushMicrotasks();

      expect(result.current.routeResult).toBeNull();
      expect(result.current.geolocationStatus).toEqual({ state: "denied" });
      expect(getCurrentPosition).not.toHaveBeenCalled();
    });

    it("proceeds with normal route fetch when permission is granted", async () => {
      mockPermissions(mockPermissionStatus("granted"));
      mockGeolocation((success) => success(fakePosition));

      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));
      await flushMicrotasks();

      expect(result.current.geolocationStatus).toBeNull();
      expect(result.current.routeResult).toEqual({ status: "ready", distanceMeters: 500, durationSeconds: 300 });
    });

    it("defaults to prompt/unknown when the Permissions API is unavailable", async () => {
      const getCurrentPosition = vi.fn();
      mockGeolocation(getCurrentPosition);
      removePermissionsApi();

      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));
      await flushMicrotasks();

      expect(result.current.geolocationStatus).toEqual({ state: "prompt", permissionState: "unknown" });
      expect(getCurrentPosition).not.toHaveBeenCalled();
    });

    it("fetches directions after location is granted without the Permissions API", async () => {
      mockGeolocation((success) => success(fakePosition));
      removePermissionsApi();

      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));
      await flushMicrotasks();
      expect(result.current.geolocationStatus).toEqual({ state: "prompt", permissionState: "unknown" });

      act(() => result.current.markGeolocationGranted());
      await flushMicrotasks();

      expect(result.current.geolocationStatus).toBeNull();
      expect(result.current.routeResult).toEqual({ status: "ready", distanceMeters: 500, durationSeconds: 300 });
    });

    it("defaults to prompt/unknown when navigator.permissions.query rejects", async () => {
      mockGeolocation(vi.fn());
      Object.defineProperty(navigator, "permissions", {
        value: { query: vi.fn().mockRejectedValue(new Error("boom")) },
        configurable: true,
      });

      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));
      await flushMicrotasks();

      expect(result.current.geolocationStatus).toEqual({ state: "prompt", permissionState: "unknown" });
    });

    it("does not render a geo-hint or query permissions when the event has no coordinates", async () => {
      const queryFn = vi.fn().mockResolvedValue(mockPermissionStatus("prompt"));
      Object.defineProperty(navigator, "permissions", { value: { query: queryFn }, configurable: true });

      const { result } = renderHook(() =>
        useRouteForEvent(makeEvent({ locationLat: undefined, locationLng: undefined }), "trip-1", "walk")
      );
      await flushMicrotasks();

      expect(result.current.routeResult).toBeNull();
      expect(result.current.geolocationStatus).toBeNull();
      expect(queryFn).not.toHaveBeenCalled();
    });

    it("begins route fetching after permission transitions from prompt to granted", async () => {
      const status = mockPermissionStatus("prompt");
      mockPermissions(status);
      mockGeolocation((success) => success(fakePosition));

      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));
      await flushMicrotasks();

      expect(result.current.geolocationStatus).toEqual({ state: "prompt", permissionState: "prompt" });
      expect(status.addEventListener).toHaveBeenCalledWith("change", expect.any(Function));

      const changeHandler = status.addEventListener.mock.calls[0][1] as () => void;
      status.state = "granted";
      act(() => changeHandler());
      await flushMicrotasks();

      expect(result.current.geolocationStatus).toBeNull();
      expect(result.current.routeResult).toEqual({ status: "ready", distanceMeters: 500, durationSeconds: 300 });
    });

    it("switches back to geo-hint when permission transitions from granted to prompt", async () => {
      const status = mockPermissionStatus("granted");
      mockPermissions(status);
      mockGeolocation((success) => success(fakePosition));

      const { result } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));
      await flushMicrotasks();
      expect(result.current.routeResult).toEqual({ status: "ready", distanceMeters: 500, durationSeconds: 300 });

      const changeHandler = status.addEventListener.mock.calls[0][1] as () => void;
      status.state = "prompt";
      act(() => changeHandler());
      await flushMicrotasks();

      expect(result.current.routeResult).toBeNull();
      expect(result.current.geolocationStatus).toEqual({ state: "prompt", permissionState: "prompt" });
    });

    it("removes the permission change listener on unmount", async () => {
      const status = mockPermissionStatus("prompt");
      mockPermissions(status);
      mockGeolocation(vi.fn());

      const { unmount } = renderHook(() => useRouteForEvent(makeEvent(), "trip-1", "walk"));
      await flushMicrotasks();

      unmount();

      expect(status.removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));
    });
  });
});
