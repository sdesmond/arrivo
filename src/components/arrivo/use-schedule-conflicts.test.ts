import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ScheduleConflict, TripEvent } from "@/data/types";
import { dayScheduleConflicts } from "@/lib/api/contract/routing";
import { deriveLinkedEvents } from "@/lib/linked-events";

const { mockApi } = vi.hoisted(() => ({
  mockApi: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({
  api: mockApi,
}));

import { useScheduleConflicts } from "./use-schedule-conflicts";

function makeEvents(): TripEvent[] {
  return [
    {
      version: 1,
      id: "hotel",
      name: "Hotel",
      position: 0,
      locationLat: 48.85,
      locationLng: 2.35,
      startAt: "2026-07-15T09:00:00Z",
      endAt: "2026-07-15T09:30:00Z",
    },
    {
      version: 1,
      id: "museum",
      name: "Museum",
      position: 1,
      locationLat: 48.86,
      locationLng: 2.36,
      startAt: "2026-07-15T09:35:00Z",
      endAt: "2026-07-15T10:30:00Z",
    },
  ];
}

const conflict = {
  eventIndex: 1,
  previousEventId: "hotel",
  currentEventId: "museum",
  travelTimeSeconds: 700,
  scheduledGapSeconds: 300,
};

describe("useScheduleConflicts", () => {
  beforeEach(() => {
    mockApi.mockReset();
    mockApi.mockResolvedValue([conflict]);
  });

  it("returns no conflicts and does not fetch with fewer than two events", () => {
    const { result } = renderHook(() => useScheduleConflicts(makeEvents().slice(0, 1), "trip-1", "drive", null));

    expect(result.current).toEqual([]);
    expect(mockApi).not.toHaveBeenCalled();
  });

  it("posts only the events with coordinates, a start and an end", async () => {
    const [hotel, museum] = makeEvents();
    const linkedEvents = deriveLinkedEvents([
      {
        version: 1,
        id: "306ce8fb-4cac-4fd2-8bba-7ef8f75bf106",
        tripId: "trip-1",
        type: "flight",
        provider: "TP",
        serviceNumber: "202",
        startAt: "2026-07-15T07:00:00Z",
        endAt: "2026-07-15T08:00:00Z",
        startLocationLat: 38.77,
        startLocationLng: -9.13,
        endLocationLat: 49.01,
        endLocationLng: 2.55,
      },
    ]);
    const events: TripEvent[] = [
      ...linkedEvents,
      hotel,
      { ...hotel, id: "no-latitude", locationLat: undefined },
      { ...hotel, id: "no-longitude", locationLng: undefined },
      { ...hotel, id: "no-start", startAt: undefined },
      { ...hotel, id: "no-end", endAt: undefined },
      museum,
    ];
    const { result } = renderHook(() => useScheduleConflicts(events, "trip-1", "drive", null));

    await waitFor(() => expect(result.current).toEqual([conflict]));
    expect(mockApi).toHaveBeenCalledExactlyOnceWith(dayScheduleConflicts, {
      params: { tripId: "trip-1" },
      body: { events: [hotel, museum], transitMode: "drive", walkThresholdMeters: null },
    });
  });

  it("does not fetch when fewer than two events have coordinates and both times", () => {
    const [hotel, museum] = makeEvents();
    const events = [hotel, { ...museum, endAt: undefined }];
    const { result } = renderHook(() => useScheduleConflicts(events, "trip-1", "drive", null));

    expect(result.current).toEqual([]);
    expect(mockApi).not.toHaveBeenCalled();
  });

  it("returns no conflicts and does not fetch without a tripId", () => {
    const { result } = renderHook(() => useScheduleConflicts(makeEvents(), undefined, "drive", null));

    expect(result.current).toEqual([]);
    expect(mockApi).not.toHaveBeenCalled();
  });

  it("returns no conflicts and does not fetch without a transit mode", () => {
    const { result } = renderHook(() => useScheduleConflicts(makeEvents(), "trip-1", null, null));

    expect(result.current).toEqual([]);
    expect(mockApi).not.toHaveBeenCalled();
  });

  it("queries the conflicts contract without an idempotency key and returns its conflicts", async () => {
    const events = makeEvents();
    const { result } = renderHook(() => useScheduleConflicts(events, "trip-1", "drive", undefined));

    await waitFor(() => expect(result.current).toEqual([conflict]));
    expect(mockApi).toHaveBeenCalledExactlyOnceWith(dayScheduleConflicts, {
      params: { tripId: "trip-1" },
      body: { events, transitMode: "drive", walkThresholdMeters: null },
    });
  });

  it("forwards a numeric walk threshold", async () => {
    const events = makeEvents();
    const { result } = renderHook(() => useScheduleConflicts(events, "trip-1", "drive", 400));

    await waitFor(() => expect(result.current).toEqual([conflict]));
    expect(mockApi).toHaveBeenCalledExactlyOnceWith(dayScheduleConflicts, {
      params: { tripId: "trip-1" },
      body: { events, transitMode: "drive", walkThresholdMeters: 400 },
    });
  });

  it("falls back to no conflicts when the request rejects", async () => {
    const { result, rerender } = renderHook(
      ({ eventsArg }: { eventsArg: TripEvent[] }) => useScheduleConflicts(eventsArg, "trip-1", "drive", null),
      { initialProps: { eventsArg: makeEvents() } }
    );
    await waitFor(() => expect(result.current).toEqual([conflict]));

    // Identical content keeps the same key, so only the failed request can clear the earlier conflict.
    mockApi.mockRejectedValueOnce(new Error("network down"));
    rerender({ eventsArg: makeEvents() });

    await waitFor(() => expect(result.current).toEqual([]));
    expect(mockApi).toHaveBeenCalledTimes(2);
  });

  it("falls back to no conflicts when the request answers 422", async () => {
    const { result, rerender } = renderHook(
      ({ eventsArg }: { eventsArg: TripEvent[] }) => useScheduleConflicts(eventsArg, "trip-1", "drive", null),
      { initialProps: { eventsArg: makeEvents() } }
    );
    await waitFor(() => expect(result.current).toEqual([conflict]));
    mockApi.mockRejectedValueOnce(
      Object.assign(new Error("Check the submitted fields."), { status: 422, code: "validation_failed" })
    );
    rerender({ eventsArg: makeEvents() });
    await waitFor(() => expect(result.current).toEqual([]));
  });

  it("re-fetches when the underlying events change", async () => {
    const events = makeEvents();
    const { result, rerender } = renderHook(
      ({ eventsArg }: { eventsArg: TripEvent[] }) => useScheduleConflicts(eventsArg, "trip-1", "drive", null),
      { initialProps: { eventsArg: events } }
    );

    await waitFor(() => expect(result.current).toEqual([conflict]));

    const updatedEvents = [events[0], { ...events[1], startAt: "2026-07-15T11:00:00Z", endAt: "2026-07-15T11:30:00Z" }];
    mockApi.mockResolvedValueOnce([]);
    rerender({ eventsArg: updatedEvents });

    await waitFor(() => expect(result.current).toEqual([]));
    expect(mockApi).toHaveBeenCalledTimes(2);
    expect(mockApi).toHaveBeenLastCalledWith(dayScheduleConflicts, {
      params: { tripId: "trip-1" },
      body: { events: updatedEvents, transitMode: "drive", walkThresholdMeters: null },
    });
  });

  it("ignores a late response for events that have since changed", async () => {
    let resolveStale: ((conflicts: ScheduleConflict[]) => void) | undefined;
    mockApi.mockReturnValueOnce(
      new Promise<ScheduleConflict[]>((resolve) => {
        resolveStale = resolve;
      })
    );
    const latest = { ...conflict, travelTimeSeconds: 900 };
    mockApi.mockResolvedValueOnce([latest]);
    const events = makeEvents();
    const { result, rerender } = renderHook(
      ({ eventsArg }: { eventsArg: TripEvent[] }) => useScheduleConflicts(eventsArg, "trip-1", "drive", null),
      { initialProps: { eventsArg: events } }
    );

    rerender({ eventsArg: [events[0], { ...events[1], startAt: "2026-07-15T11:00:00Z" }] });
    await waitFor(() => expect(result.current).toEqual([latest]));
    await act(async () => {
      resolveStale?.([conflict]);
    });

    expect(mockApi).toHaveBeenCalledTimes(2);
    expect(result.current).toEqual([latest]);
  });

  it("ignores a late rejection for events that have since changed", async () => {
    let rejectStale: ((reason: Error) => void) | undefined;
    mockApi.mockReturnValueOnce(
      new Promise<ScheduleConflict[]>((_resolve, reject) => {
        rejectStale = reject;
      })
    );
    const events = makeEvents();
    const { result, rerender } = renderHook(
      ({ eventsArg }: { eventsArg: TripEvent[] }) => useScheduleConflicts(eventsArg, "trip-1", "drive", null),
      { initialProps: { eventsArg: events } }
    );

    rerender({ eventsArg: [events[0], { ...events[1], startAt: "2026-07-15T11:00:00Z" }] });
    await waitFor(() => expect(result.current).toEqual([conflict]));
    await act(async () => {
      rejectStale?.(new Error("network down"));
    });

    expect(mockApi).toHaveBeenCalledTimes(2);
    expect(result.current).toEqual([conflict]);
  });
});
