import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { toast } from "sonner";
import { api, ApiClientError } from "@/lib/api/client";
import { useTravelHistoryPageHandlers } from "./use-travel-history-page-handlers";
import { SpendingDateRange, TripDateConflictResolution, type TripListEntry } from "@/data/types";

const { mockPathname, mockSearchParams, mockRouterPush } = vi.hoisted(() => ({
  mockPathname: vi.fn(() => "/travel-history"),
  mockSearchParams: vi.fn(() => new URLSearchParams()),
  mockRouterPush: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname(),
  useSearchParams: () => mockSearchParams(),
  useRouter: () => ({ push: mockRouterPush, refresh: vi.fn() }),
}));

vi.mock("@/lib/api/client", async (original) => ({
  ...(await original<typeof import("@/lib/api/client")>()),
  api: vi.fn(),
}));

function needsConfirmation(confirmation: unknown): ApiClientError {
  return new ApiClientError(409, "confirmation_required", "Confirm.", undefined, undefined, confirmation);
}

vi.mock("sonner", () => ({
  toast: { error: vi.fn() },
}));

const NOW = new Date("2026-05-13T12:00:00.000Z");

const entries: TripListEntry[] = [
  {
    trip: {
      version: 1,
      id: "trip-active",
      name: "Tokyo",
      status: "active",
      startDate: "2026-05-10",
      endDate: "2026-05-20",
    },
    todayEvents: [],
    summaryEvents: [],
  },
  {
    trip: {
      version: 1,
      id: "trip-past-older",
      name: "Lisbon",
      status: "past",
      startDate: "2025-09-01",
      endDate: "2025-09-07",
    },
    todayEvents: [],
    summaryEvents: [],
  },
  {
    trip: {
      version: 1,
      id: "trip-past-newer",
      name: "Berlin",
      status: "past",
      startDate: "2026-01-01",
      endDate: "2026-01-10",
    },
    todayEvents: [],
    summaryEvents: [],
  },
];

describe("useTravelHistoryPageHandlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname.mockReturnValue("/travel-history");
    mockSearchParams.mockReturnValue(new URLSearchParams());
  });

  it("defaults activeView to trips when no ?view= search param is present", () => {
    const { result } = renderHook(() => useTravelHistoryPageHandlers(entries, NOW));

    expect(result.current.activeView).toBe("trips");
  });

  it("initializes activeView to spending from the ?view= search param", () => {
    mockSearchParams.mockReturnValue(new URLSearchParams("view=spending"));

    const { result } = renderHook(() => useTravelHistoryPageHandlers(entries, NOW));

    expect(result.current.activeView).toBe("spending");
  });

  it("handleViewChange navigates to ?view=spending", () => {
    const { result } = renderHook(() => useTravelHistoryPageHandlers(entries, NOW));

    act(() => {
      result.current.handleViewChange("spending");
    });

    expect(mockRouterPush).toHaveBeenCalledWith("/travel-history?view=spending");
  });

  it("handleViewChange navigating back to trips removes the view param", () => {
    mockSearchParams.mockReturnValue(new URLSearchParams("view=spending&range=all-time"));
    const { result } = renderHook(() => useTravelHistoryPageHandlers(entries, NOW));

    act(() => {
      result.current.handleViewChange("trips");
    });

    expect(mockRouterPush).toHaveBeenCalledWith("/travel-history?range=all-time");
  });

  it("handleRangeChange navigates with view=spending and the selected range", () => {
    const { result } = renderHook(() => useTravelHistoryPageHandlers(entries, NOW));

    act(() => {
      result.current.handleRangeChange(SpendingDateRange.AllTime);
    });

    expect(mockRouterPush).toHaveBeenCalledWith("/travel-history?view=spending&range=all-time");
  });

  it("filters to past trips only and sorts by endDate descending", () => {
    const { result } = renderHook(() => useTravelHistoryPageHandlers(entries, NOW));

    expect(result.current.pastTrips.map((trip) => trip.id)).toEqual(["trip-past-newer", "trip-past-older"]);
  });

  it("computes editingEntry from editingTrip id", () => {
    const { result } = renderHook(() => useTravelHistoryPageHandlers(entries, NOW));

    act(() => {
      result.current.setEditingTrip("trip-past-older");
    });
    expect(result.current.editingEntry?.trip.id).toBe("trip-past-older");
  });

  it("keeps the sheet open and stores confirmation state when a date edit needs review", async () => {
    vi.mocked(api).mockRejectedValueOnce(
      needsConfirmation({
        removedDates: ["2026-01-05"],
        events: [{ id: "event-1", name: "Dinner", displacedDate: "2026-01-05", docCount: 0 }],
        noteCount: 0,
        checklistCount: 0,
        eventDocumentCount: 0,
      })
    );

    const { result } = renderHook(() => useTravelHistoryPageHandlers(entries, NOW));

    act(() => {
      result.current.setEditingTrip("trip-past-newer");
    });

    await act(async () => {
      await result.current.handleTripSave("trip-past-newer", {
        startDate: "2026-01-01",
        endDate: "2026-01-09",
      });
    });

    expect(result.current.editingTrip).toBe("trip-past-newer");
    expect(result.current.tripDateConfirmation?.removedDates).toEqual(["2026-01-05"]);
  });

  it("replays the stored patch with the selected resolution and confirmation payload", async () => {
    const confirmation = {
      removedDates: ["2026-01-05"],
      events: [{ id: "event-1", name: "Dinner", displacedDate: "2026-01-05", docCount: 0 }],
      noteCount: 0,
      checklistCount: 0,
      eventDocumentCount: 0,
    };
    vi.mocked(api)
      .mockRejectedValueOnce(needsConfirmation(confirmation))
      .mockResolvedValueOnce({} as never);

    const { result } = renderHook(() => useTravelHistoryPageHandlers(entries, NOW));

    act(() => {
      result.current.setEditingTrip("trip-past-newer");
    });

    await act(async () => {
      await result.current.handleTripSave("trip-past-newer", {
        startDate: "2026-01-01",
        endDate: "2026-01-09",
      });
    });

    await act(async () => {
      await result.current.handleTripSaveResolution(TripDateConflictResolution.DeleteEvents);
    });

    expect(api).toHaveBeenLastCalledWith(expect.objectContaining({ path: "/api/v1/trips/:tripId" }), {
      params: { tripId: "trip-past-newer" },
      body: {
        ...{ startDate: "2026-01-01", endDate: "2026-01-09" },
        resolution: TripDateConflictResolution.DeleteEvents,
        confirmation,
      },
    });
    expect(result.current.editingTrip).toBeNull();
    expect(result.current.tripDateConfirmation).toBeNull();
  });

  it("clears the pending date confirmation when cancelled", async () => {
    vi.mocked(api).mockRejectedValueOnce(
      needsConfirmation({
        removedDates: ["2026-01-05"],
        events: [],
        noteCount: 0,
        checklistCount: 0,
        eventDocumentCount: 0,
      })
    );

    const { result } = renderHook(() => useTravelHistoryPageHandlers(entries, NOW));

    act(() => {
      result.current.setEditingTrip("trip-past-newer");
    });
    await act(async () => {
      await result.current.handleTripSave("trip-past-newer", { startDate: "2026-01-01", endDate: "2026-01-09" });
    });

    act(() => {
      result.current.cancelTripDateChange();
    });

    expect(result.current.tripDateConfirmation).toBeNull();
    expect(result.current.pendingTripPatch).toBeNull();
  });

  it("shows a toast when saving trip changes fails", async () => {
    vi.mocked(api).mockRejectedValueOnce(new Error("Save failed"));

    const { result } = renderHook(() => useTravelHistoryPageHandlers(entries, NOW));

    act(() => {
      result.current.setEditingTrip("trip-past-newer");
    });

    await act(async () => {
      await result.current.handleTripSave("trip-past-newer", { name: "New name" });
    });

    expect(toast.error).toHaveBeenCalledWith("Save failed");
  });

  it("deletes the selected trip and clears delete state", async () => {
    vi.mocked(api).mockResolvedValueOnce(null);

    const { result } = renderHook(() => useTravelHistoryPageHandlers(entries, NOW));

    act(() => {
      result.current.setDeletingTrip(entries[1].trip);
    });

    await act(async () => {
      await result.current.handleConfirmDeleteTrip();
    });

    expect(api).toHaveBeenCalledWith(expect.objectContaining({ method: "DELETE" }), {
      params: { tripId: "trip-past-older" },
      body: {},
    });
    expect(result.current.deletingTrip).toBeNull();
  });

  it("shows a toast when trip deletion fails", async () => {
    vi.mocked(api).mockRejectedValueOnce(new Error("Delete failed"));

    const { result } = renderHook(() => useTravelHistoryPageHandlers(entries, NOW));

    act(() => {
      result.current.setDeletingTrip(entries[1].trip);
    });

    await act(async () => {
      await result.current.handleConfirmDeleteTrip();
    });

    expect(toast.error).toHaveBeenCalledWith("Delete failed");
    expect(result.current.deletingTrip?.id).toBe("trip-past-older");
  });
});

it("saves history metadata through the API", async () => {
  vi.mocked(api).mockResolvedValueOnce({} as never);
  const { result } = renderHook(() => useTravelHistoryPageHandlers(entries, NOW));
  await act(async () => {
    await result.current.handleTripSave("trip-past-newer", {
      name: "New",
      startDate: "2026-01-01",
      endDate: "2026-01-10",
    });
  });
  expect(api).toHaveBeenCalledWith(expect.objectContaining({ path: "/api/v1/trips/:tripId" }), {
    params: { tripId: "trip-past-newer" },
    body: { name: "New" },
  });
});
