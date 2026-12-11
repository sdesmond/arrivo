import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { act } from "react";
import { ItineraryItemType, type DayItinerary, type ScheduleConflict } from "@/data/types";
import { DayCardBody } from "./day-card-body";
import { api } from "@/lib/api/client";
import { dayRouteSummary, dayScheduleConflicts } from "@/lib/api/contract/routing";

const { mockRouterPush, mockPathname, mockSearchParams } = vi.hoisted(() => ({
  mockRouterPush: vi.fn(),
  mockPathname: vi.fn(() => "/trips/trip-1"),
  mockSearchParams: vi.fn(() => new URLSearchParams()),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname(),
  useSearchParams: () => mockSearchParams(),
  useRouter: () => ({ push: mockRouterPush }),
}));

interface MockDayCardDndProps {
  onUpdateEvent: (event: import("@/data/types").EventUpdateIntent) => void;
  onToggleChecklistItem?: (itemId: string) => void;
  timelineItems: { data: { id: string } }[];
  renderEntries: { type: string }[];
  commitDraft: (content: string) => Promise<void>;
  setOptimisticOrder: (order: string[]) => void;
  onLinkedEventTap?: (linkedReservationId: string) => void;
  highlightedEventId?: string | null;
  conflictingEventIds?: Set<string>;
}

interface MockDayCardBottomAddProps {
  dayNumber: number;
  bottomInsertPosition: number;
  onOpenPackingListPicker?: (insertAtPosition: number) => void;
  activateDraft: (type: ItineraryItemType, insertAtPosition: number, gapKey: string) => void;
}

interface MockDayRouteStripProps {
  summary: { status: string };
  conflictCount?: number;
  conflictingEventNames?: string[];
  onConflictClick?: () => void;
}

vi.mock("./day-card-dnd", () => ({
  DayCardDnd: ({
    onUpdateEvent,
    timelineItems,
    renderEntries,
    commitDraft,
    setOptimisticOrder,
    onLinkedEventTap,
    highlightedEventId,
    onToggleChecklistItem,
    conflictingEventIds,
  }: MockDayCardDndProps) => (
    <div data-highlighted-event-id={highlightedEventId ?? ""}>
      <button onClick={() => onUpdateEvent({ id: "event-1", note: undefined })}>Save event intent</button>
      <button onClick={() => onToggleChecklistItem?.("item")}>Toggle API item</button>
      <span data-testid="conflicting-event-ids">{[...(conflictingEventIds ?? [])].join(",")}</span>
      {timelineItems.map((item) => (
        <span key={item.data.id}>{item.data.id}</span>
      ))}
      <span data-testid="has-draft">
        {renderEntries.some((entry) => entry.type === "draft") ? "draft-present" : "draft-absent"}
      </span>
      <button onClick={() => commitDraft("typed content")}>Commit draft</button>
      <button onClick={() => setOptimisticOrder([...timelineItems].reverse().map((item) => item.data.id))}>
        Reverse timeline
      </button>
      {onLinkedEventTap && <button onClick={() => onLinkedEventTap("linked-reservation-1")}>Trigger linked tap</button>}
    </div>
  ),
}));

vi.mock("./day-card-bottom-add", () => ({
  DayCardBottomAdd: ({
    dayNumber,
    bottomInsertPosition,
    onOpenPackingListPicker,
    activateDraft,
  }: MockDayCardBottomAddProps) => (
    <div>
      <button>Add a place to day {dayNumber}</button>
      <span>bottom-insert-{bottomInsertPosition}</span>
      {onOpenPackingListPicker && (
        <button onClick={() => onOpenPackingListPicker(bottomInsertPosition)}>Open packing picker</button>
      )}
      <button onClick={() => activateDraft(ItineraryItemType.Note, bottomInsertPosition, "bottom")}>
        Activate note draft
      </button>
      <button onClick={() => activateDraft(ItineraryItemType.Checklist, bottomInsertPosition, "bottom")}>
        Activate checklist draft
      </button>
      <button onClick={() => activateDraft(ItineraryItemType.Event, bottomInsertPosition, "bottom")}>
        Activate event draft
      </button>
    </div>
  ),
}));

const routing = vi.hoisted(() => ({
  summary: vi.fn(),
  conflicts: vi.fn(),
}));

// Both day queries share `api`, so each response is chosen by the contract it was called with.
vi.mock("@/lib/api/client", async (original) => {
  const contracts = await import("@/lib/api/contract/routing");
  return {
    ...(await original<typeof import("@/lib/api/client")>()),
    api: vi.fn((endpoint: unknown) =>
      endpoint === contracts.dayScheduleConflicts ? routing.conflicts() : routing.summary()
    ),
  };
});

function callsFor(endpoint: unknown) {
  return vi.mocked(api).mock.calls.filter(([calledEndpoint]) => calledEndpoint === endpoint);
}

const tightConnection: ScheduleConflict = {
  eventIndex: 1,
  previousEventId: "event-1",
  currentEventId: "event-2",
  travelTimeSeconds: 700,
  scheduledGapSeconds: 300,
};

vi.mock("./day-route-strip", () => ({
  DayRouteStrip: ({ summary, conflictCount, conflictingEventNames, onConflictClick }: MockDayRouteStripProps) => (
    <div data-testid="day-route-strip">
      {summary.status}
      <div aria-live="polite">
        {conflictCount != null && conflictCount > 0 && (
          <button onClick={onConflictClick}>
            {conflictCount === 1 ? "1 tight connection today" : `${conflictCount} tight connections today`}
          </button>
        )}
      </div>
      <span data-testid="conflicting-event-names">{(conflictingEventNames ?? []).join(",")}</span>
    </div>
  ),
}));

const day: DayItinerary = {
  id: "day-1",
  dayNumber: 1,
  date: "2026-06-01",
  label: "Day 1",
  events: [{ version: 1, id: "event-1", name: "Museum", position: 0 }],
  notes: [{ id: "note-1", content: "Tickets", position: 1 }],
  checklists: [{ version: 1, id: "checklist-1", tripDayId: "day-1", position: 2, items: [] }],
};

// Conflicts are only queried for events that have coordinates and both times.
const timedStops = [
  {
    version: 1,
    id: "event-1",
    name: "Museum",
    position: 0,
    locationLat: 48.85,
    locationLng: 2.35,
    startAt: "2026-06-01T09:00:00Z",
    endAt: "2026-06-01T09:30:00Z",
  },
  {
    version: 1,
    id: "event-2",
    name: "Cafe",
    position: 1,
    locationLat: 48.86,
    locationLng: 2.36,
    startAt: "2026-06-01T09:35:00Z",
    endAt: "2026-06-01T10:30:00Z",
  },
];

const linkedOnlyDay: DayItinerary = {
  id: "day-2",
  dayNumber: 2,
  date: "2026-06-02",
  label: "Day 2",
  events: [
    {
      version: 1,
      id: "linked-event-1",
      name: "Check-in — Torel Avantgarde",
      linkedReservationId: "reservation-1",
      reservationType: "lodging",
      position: -8_222_262_399_999,
    },
  ],
};

describe("DayCardBody", () => {
  beforeEach(() => {
    vi.mocked(api).mockClear();
    routing.summary.mockReset().mockResolvedValue({ status: "unavailable" });
    routing.conflicts.mockReset().mockResolvedValue([]);
  });

  it("renders the route strip only for days with two located items", async () => {
    const locatedDay: DayItinerary = {
      ...day,
      events: [
        { version: 1, id: "event-1", name: "Museum", position: 0, locationLat: 48.85, locationLng: 2.35 },
        { version: 1, id: "event-2", name: "Cafe", position: 1, locationLat: 48.86, locationLng: 2.36 },
      ],
    };
    const { rerender } = render(
      <DayCardBody
        day={day}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );

    expect(screen.queryByTestId("day-route-strip")).not.toBeInTheDocument();
    rerender(
      <DayCardBody
        day={locatedDay}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );
    await waitFor(() => expect(screen.getByTestId("day-route-strip")).toHaveTextContent("unavailable"));
  });

  it("falls back to unavailable when the route summary fetch rejects", async () => {
    routing.summary.mockRejectedValueOnce(new Error("network down"));
    const locatedDay: DayItinerary = {
      ...day,
      events: [
        { version: 1, id: "event-1", name: "Museum", position: 0, locationLat: 48.85, locationLng: 2.35 },
        { version: 1, id: "event-2", name: "Cafe", position: 1, locationLat: 48.86, locationLng: 2.36 },
      ],
    };
    render(
      <DayCardBody
        day={locatedDay}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getByTestId("day-route-strip")).toHaveTextContent("unavailable"));
  });

  it("does not call api again when a rerender supplies a content-identical events array", async () => {
    const locatedDay: DayItinerary = {
      ...day,
      events: [
        { version: 1, id: "event-1", name: "Museum", position: 0, locationLat: 48.85, locationLng: 2.35 },
        { version: 1, id: "event-2", name: "Cafe", position: 1, locationLat: 48.86, locationLng: 2.36 },
      ],
    };

    const { rerender } = render(
      <DayCardBody
        day={locatedDay}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );

    await waitFor(() => expect(callsFor(dayRouteSummary)).toHaveLength(1));

    const contentIdenticalDay: DayItinerary = {
      ...locatedDay,
      events: locatedDay.events.map((event) => ({ ...event })),
    };
    rerender(
      <DayCardBody
        day={contentIdenticalDay}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getByTestId("day-route-strip")).toHaveTextContent("unavailable"));
    expect(callsFor(dayRouteSummary)).toHaveLength(1);
  });

  it("issues a new route-summary request when a located event's coordinates change", async () => {
    const locatedDay: DayItinerary = {
      ...day,
      events: [
        { version: 1, id: "event-1", name: "Museum", position: 0, locationLat: 48.85, locationLng: 2.35 },
        { version: 1, id: "event-2", name: "Cafe", position: 1, locationLat: 48.86, locationLng: 2.36 },
      ],
    };

    const { rerender } = render(
      <DayCardBody
        day={locatedDay}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );

    await waitFor(() => expect(callsFor(dayRouteSummary)).toHaveLength(1));

    const movedDay: DayItinerary = {
      ...locatedDay,
      events: [locatedDay.events[0], { ...locatedDay.events[1], locationLat: 48.9 }],
    };
    rerender(
      <DayCardBody
        day={movedDay}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );

    await waitFor(() => expect(callsFor(dayRouteSummary)).toHaveLength(2));
    expect(callsFor(dayRouteSummary).at(-1)).toEqual([
      dayRouteSummary,
      {
        params: { tripId: "trip-1" },
        body: { events: movedDay.events, transitMode: "drive", walkThresholdMeters: null },
      },
    ]);
  });

  it("issues a new route-summary request when a located event's position changes", async () => {
    const locatedDay: DayItinerary = {
      ...day,
      events: [
        { version: 1, id: "event-1", name: "Museum", position: 0, locationLat: 48.85, locationLng: 2.35 },
        { version: 1, id: "event-2", name: "Cafe", position: 1, locationLat: 48.86, locationLng: 2.36 },
      ],
    };

    const { rerender } = render(
      <DayCardBody
        day={locatedDay}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );

    await waitFor(() => expect(callsFor(dayRouteSummary)).toHaveLength(1));

    const reorderedDay: DayItinerary = {
      ...locatedDay,
      events: [
        { ...locatedDay.events[1], position: 0 },
        { ...locatedDay.events[0], position: 1 },
      ],
    };
    rerender(
      <DayCardBody
        day={reorderedDay}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );

    await waitFor(() => expect(callsFor(dayRouteSummary)).toHaveLength(2));
    expect(callsFor(dayRouteSummary).at(-1)).toEqual([
      dayRouteSummary,
      {
        params: { tripId: "trip-1" },
        body: { events: reorderedDay.events, transitMode: "drive", walkThresholdMeters: null },
      },
    ]);
  });

  it("renders the Day Route Strip when two events share zero latitude and longitude", async () => {
    const zeroCoordDay: DayItinerary = {
      ...day,
      events: [
        { version: 1, id: "event-1", name: "Origin", position: 0, locationLat: 0, locationLng: 0 },
        { version: 1, id: "event-2", name: "Destination", position: 1, locationLat: 0, locationLng: 1 },
      ],
    };

    render(
      <DayCardBody
        day={zeroCoordDay}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getByTestId("day-route-strip")).toHaveTextContent("unavailable"));
    expect(api).toHaveBeenCalledWith(dayRouteSummary, {
      params: { tripId: "trip-1" },
      body: { events: zeroCoordDay.events, transitMode: "drive", walkThresholdMeters: null },
    });
  });

  it("renders the schedule conflict badge and passes conflicting ids to DayCardDnd when conflicts exist", async () => {
    routing.conflicts.mockResolvedValueOnce([tightConnection]);
    const locatedDay: DayItinerary = { ...day, events: timedStops };

    render(
      <DayCardBody
        day={locatedDay}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getByText("1 tight connection today")).toBeInTheDocument());
    expect(screen.getByTestId("conflicting-event-ids")).toHaveTextContent("event-2");
  });

  it("navigates with a focus param for the first conflicting event when the day-level conflict button is clicked", async () => {
    routing.conflicts.mockResolvedValueOnce([tightConnection]);
    const locatedDay: DayItinerary = { ...day, events: timedStops };

    render(
      <DayCardBody
        day={locatedDay}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );

    const conflictButton = await screen.findByRole("button", { name: "1 tight connection today" });
    conflictButton.click();

    expect(mockRouterPush).toHaveBeenCalledWith("/trips/trip-1?focus=event-2", { scroll: false });
  });

  it("recalculates conflicts with the optimistic event order", async () => {
    const locatedDay: DayItinerary = { ...day, events: timedStops };

    render(
      <DayCardBody
        day={locatedDay}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );

    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(dayScheduleConflicts, {
        params: { tripId: "trip-1" },
        body: { events: locatedDay.events, transitMode: "drive", walkThresholdMeters: null },
      })
    );
    screen.getByRole("button", { name: "Reverse timeline" }).click();

    await waitFor(() =>
      expect(callsFor(dayScheduleConflicts).at(-1)).toEqual([
        dayScheduleConflicts,
        {
          params: { tripId: "trip-1" },
          body: {
            events: [
              expect.objectContaining({ id: "event-2", position: 0 }),
              expect.objectContaining({ id: "event-1", position: 1 }),
            ],
            transitMode: "drive",
            walkThresholdMeters: null,
          },
        },
      ])
    );
  });

  it("does not render the schedule conflict badge when there are zero conflicts", async () => {
    const locatedDay: DayItinerary = { ...day, events: timedStops };

    render(
      <DayCardBody
        day={locatedDay}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getByTestId("day-route-strip")).toHaveTextContent("unavailable"));
    expect(callsFor(dayScheduleConflicts)).toHaveLength(1);
    expect(screen.queryByText(/tight connection/)).not.toBeInTheDocument();
    expect(screen.getByTestId("conflicting-event-ids")).toHaveTextContent("");
  });

  it('wraps the schedule conflict badge in an aria-live="polite" region', async () => {
    const locatedDay: DayItinerary = {
      ...day,
      events: [
        { version: 1, id: "event-1", name: "Museum", position: 0, locationLat: 48.85, locationLng: 2.35 },
        { version: 1, id: "event-2", name: "Cafe", position: 1, locationLat: 48.86, locationLng: 2.36 },
      ],
    };

    const { container } = render(
      <DayCardBody
        day={locatedDay}
        tripId="trip-1"
        tripTransitMode="drive"
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getByTestId("day-route-strip")).toHaveTextContent("unavailable"));
    expect(container.querySelector('[aria-live="polite"]')).toBeInTheDocument();
  });

  it("passes the mixed itinerary timeline to the extracted renderer", () => {
    render(<DayCardBody day={day} onUpdateEvent={vi.fn()} onDeleteEvent={vi.fn()} onReorderDayItems={vi.fn()} />);

    expect(screen.getByText("event-1")).toBeInTheDocument();
    expect(screen.getByText("note-1")).toBeInTheDocument();
    expect(screen.getByText("checklist-1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a place to day 1" })).toBeInTheDocument();
  });

  it("forwards highlightedEventId to the extracted renderer", () => {
    render(
      <DayCardBody
        day={day}
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
        highlightedEventId="event-1"
      />
    );

    expect(screen.getByText("event-1").closest("[data-highlighted-event-id]")).toHaveAttribute(
      "data-highlighted-event-id",
      "event-1"
    );
  });

  it("Backpack button click calls onOpenPackingListPicker with correct position", async () => {
    const onOpenPackingListPicker = vi.fn();
    render(
      <DayCardBody
        day={day}
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
        onOpenPackingListPicker={onOpenPackingListPicker}
      />
    );

    screen.getByRole("button", { name: "Open packing picker" }).click();
    expect(onOpenPackingListPicker).toHaveBeenCalledWith(3);
  });

  it("uses position 0 for bottom inserts when the day only contains linked events", () => {
    const onOpenPackingListPicker = vi.fn();

    render(
      <DayCardBody
        day={linkedOnlyDay}
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
        onOpenPackingListPicker={onOpenPackingListPicker}
      />
    );

    expect(screen.getByText("bottom-insert-0")).toBeInTheDocument();

    screen.getByRole("button", { name: "Open packing picker" }).click();
    expect(onOpenPackingListPicker).toHaveBeenCalledWith(0);
  });

  it("threads onLinkedEventTap to DayCardDnd when provided", () => {
    const onLinkedEventTap = vi.fn();

    render(
      <DayCardBody
        day={day}
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
        onLinkedEventTap={onLinkedEventTap}
      />
    );

    screen.getByRole("button", { name: "Trigger linked tap" }).click();
    expect(onLinkedEventTap).toHaveBeenCalledWith("linked-reservation-1");
  });

  it("keeps the draft row visible until the real item lands in props, even after the add resolves", async () => {
    let resolveAdd: (() => void) | undefined;
    const onAddNote = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveAdd = resolve;
        })
    );

    const { rerender } = render(
      <DayCardBody
        day={day}
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
        onAddNote={onAddNote}
      />
    );

    act(() => {
      screen.getByRole("button", { name: "Activate note draft" }).click();
    });
    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-present");

    act(() => {
      screen.getByRole("button", { name: "Commit draft" }).click();
    });

    expect(onAddNote).toHaveBeenCalledWith(1, "typed content", 3, expect.any(String));
    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-present");

    // The action's promise resolves, but the revalidated `day` prop hasn't landed yet —
    // the draft must stay put rather than clearing on the promise alone.
    await act(async () => {
      resolveAdd?.();
    });
    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-present");

    // Once the real item actually shows up in props, the draft clears.
    rerender(
      <DayCardBody
        day={{ ...day, notes: [...day.notes!, { id: "note-2", content: "typed content", position: 3 }] }}
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
        onAddNote={onAddNote}
      />
    );

    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-absent");
  });

  it("keeps the draft row open when the add fails, so the user can retry", async () => {
    const onAddNote = vi.fn().mockRejectedValueOnce(new Error("Add failed"));

    render(
      <DayCardBody
        day={day}
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
        onAddNote={onAddNote}
      />
    );

    act(() => {
      screen.getByRole("button", { name: "Activate note draft" }).click();
    });
    act(() => {
      screen.getByRole("button", { name: "Commit draft" }).click();
    });

    await waitFor(() => expect(onAddNote).toHaveBeenCalled());
    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-present");
  });

  it("routes checklist draft commits through onAddChecklist and keeps the draft until the real checklist lands in props", async () => {
    let resolveAdd: (() => void) | undefined;
    const onAddChecklist = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveAdd = resolve;
        })
    );

    const { rerender } = render(
      <DayCardBody
        day={day}
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
        onAddChecklist={onAddChecklist}
      />
    );

    act(() => {
      screen.getByRole("button", { name: "Activate checklist draft" }).click();
    });
    act(() => {
      screen.getByRole("button", { name: "Commit draft" }).click();
    });

    expect(onAddChecklist).toHaveBeenCalledWith(1, 3, "typed content", expect.any(String));
    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-present");

    await act(async () => {
      resolveAdd?.();
    });
    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-present");

    rerender(
      <DayCardBody
        day={{
          ...day,
          checklists: [
            ...day.checklists!,
            { version: 1, id: "checklist-2", tripDayId: "day-1", position: 3, items: [] },
          ],
        }}
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
        onAddChecklist={onAddChecklist}
      />
    );

    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-absent");
  });

  it("clears the checklist draft once a checklist carrying its client ID is in props, even without timeline growth", async () => {
    const onAddChecklist = vi.fn().mockResolvedValue(undefined);
    const base = { onUpdateEvent: vi.fn(), onDeleteEvent: vi.fn(), onReorderDayItems: vi.fn(), onAddChecklist };
    const { rerender } = render(<DayCardBody day={day} {...base} />);

    act(() => {
      screen.getByRole("button", { name: "Activate checklist draft" }).click();
    });
    await act(async () => {
      screen.getByRole("button", { name: "Commit draft" }).click();
    });
    const draftId = onAddChecklist.mock.calls[0][3] as string;
    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-present");

    const [, ...rest] = day.checklists!;
    rerender(
      <DayCardBody
        day={{ ...day, checklists: [...rest, { version: 1, id: draftId, tripDayId: "day-1", position: 3, items: [] }] }}
        {...base}
      />
    );

    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-absent");
  });

  it("sends a note draft's client ID to onAddNote and clears the draft once that note lands in props", async () => {
    const onAddNote = vi.fn().mockResolvedValue(undefined);
    const base = { onUpdateEvent: vi.fn(), onDeleteEvent: vi.fn(), onReorderDayItems: vi.fn(), onAddNote };
    const { rerender } = render(<DayCardBody day={day} {...base} />);

    act(() => {
      screen.getByRole("button", { name: "Activate note draft" }).click();
    });
    await act(async () => {
      screen.getByRole("button", { name: "Commit draft" }).click();
    });

    const draftId = onAddNote.mock.calls[0][3] as string;
    expect(draftId).toEqual(expect.any(String));
    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-present");

    const [, ...rest] = day.notes ?? [];
    rerender(
      <DayCardBody
        day={{ ...day, notes: [...rest, { id: draftId, position: 3, content: "typed content" }] }}
        {...base}
      />
    );

    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-absent");
  });

  it("sends an event draft's client ID to onAddEvent and clears the draft once that event lands in props", async () => {
    const onAddEvent = vi.fn().mockResolvedValue(undefined);
    const base = { onUpdateEvent: vi.fn(), onDeleteEvent: vi.fn(), onReorderDayItems: vi.fn(), onAddEvent };
    const { rerender } = render(<DayCardBody day={day} {...base} />);

    act(() => {
      screen.getByRole("button", { name: "Activate event draft" }).click();
    });
    await act(async () => {
      screen.getByRole("button", { name: "Commit draft" }).click();
    });

    expect(onAddEvent).toHaveBeenCalledWith(1, "typed content", undefined, 3, expect.any(String));
    const draftId = onAddEvent.mock.calls[0][4] as string;
    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-present");

    const [, ...rest] = day.events!;
    rerender(
      <DayCardBody
        day={{ ...day, events: [...rest, { version: 1, id: draftId, name: "typed content", position: 3 }] }}
        {...base}
      />
    );

    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-absent");
  });

  it("keeps the checklist draft row open when onAddChecklist rejects", async () => {
    const onAddChecklist = vi.fn().mockRejectedValueOnce(new Error("Add checklist failed"));

    render(
      <DayCardBody
        day={day}
        onUpdateEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onReorderDayItems={vi.fn()}
        onAddChecklist={onAddChecklist}
      />
    );

    act(() => {
      screen.getByRole("button", { name: "Activate checklist draft" }).click();
    });
    act(() => {
      screen.getByRole("button", { name: "Commit draft" }).click();
    });

    await waitFor(() => expect(onAddChecklist).toHaveBeenCalled());
    expect(screen.getByTestId("has-draft")).toHaveTextContent("draft-present");
  });
});

it("forwards the checklist item toggle through day body", async () => {
  const onToggleChecklistItem = vi.fn();
  render(
    <DayCardBody
      day={day}
      onUpdateEvent={vi.fn()}
      onDeleteEvent={vi.fn()}
      onReorderDayItems={vi.fn()}
      onToggleChecklistItem={onToggleChecklistItem}
    />
  );
  await act(async () => {
    screen.getByText("Toggle API item").click();
  });
  expect(onToggleChecklistItem).toHaveBeenCalledWith("item");
});

it("forwards narrow event intent through day body", () => {
  const onUpdateEvent = vi.fn();
  render(<DayCardBody day={day} onUpdateEvent={onUpdateEvent} onDeleteEvent={vi.fn()} onReorderDayItems={vi.fn()} />);
  act(() => {
    screen.getByText("Save event intent").click();
  });
  expect(onUpdateEvent).toHaveBeenCalledExactlyOnceWith({ id: "event-1", note: undefined });
});
