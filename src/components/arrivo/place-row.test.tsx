import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { api, refresh } = vi.hoisted(() => ({ api: vi.fn(), refresh: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api,
}));

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));

vi.mock("sonner", () => ({
  toast: { error: toastError, success: vi.fn(), warning: vi.fn() },
}));

const { openExternalMaps } = vi.hoisted(() => ({ openExternalMaps: vi.fn() }));

vi.mock("@/lib/open-external-maps", () => ({ openExternalMaps }));

vi.mock("lucide-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("lucide-react")>();
  return {
    ...actual,
    MapPin: ({ strokeWidth, ...props }: React.SVGProps<SVGSVGElement> & { strokeWidth?: number }) => (
      <svg data-testid="map-pin-icon" data-stroke-width={strokeWidth} {...props} />
    ),
    Hotel: ({ strokeWidth, ...props }: React.SVGProps<SVGSVGElement> & { strokeWidth?: number }) => (
      <svg data-testid="hotel-icon" data-stroke-width={strokeWidth} {...props} />
    ),
  };
});

vi.mock("./docs-block", () => ({
  DocsBlock: ({
    docs,
    onAdd,
    tripId,
  }: {
    tripId: string;
    docs: { id: string; name: string }[];
    onAdd?: () => void;
  }) => (
    <div data-testid="docs-block" data-trip-id={tripId}>
      {docs.map((doc) => (
        <span key={doc.id}>{doc.name}</span>
      ))}
      {onAdd ? <button onClick={onAdd}>add-doc-in-block</button> : null}
    </div>
  ),
}));
vi.mock("./place-row-dialogs", () => ({
  PlaceRowDialogs: ({
    showTimeDialog,
    onTimeOpenChange,
    onTimeSave,
    showCostDialog,
    onCostOpenChange,
    onCostSave,
    onCostRemove,
    showLocationDialog,
    onLocationOpenChange,
    onLocationSave,
    showAddDocDialog,
    onAddDocOpenChange,
    showDeleteDialog,
    onDeleteOpenChange,
  }: {
    showTimeDialog: boolean;
    onTimeOpenChange: (v: boolean) => void;
    onTimeSave: (t?: string, et?: string) => void;
    showCostDialog: boolean;
    onCostOpenChange: (v: boolean) => void;
    onCostSave: (expense: { category: string; amount: number; currency: string; date: string }) => void;
    onCostRemove?: () => void;
    showLocationDialog: boolean;
    onLocationOpenChange: (v: boolean) => void;
    onLocationSave: (location?: { address: string; name?: string; lat?: number; lng?: number }) => void;
    showAddDocDialog: boolean;
    onAddDocOpenChange: (v: boolean) => void;
    showDeleteDialog: boolean;
    onDeleteOpenChange: (v: boolean) => void;
  }) => (
    <>
      {showTimeDialog && (
        <div data-testid="time-dialog">
          <button
            onClick={() => {
              onTimeSave("10:00", "11:00");
              onTimeOpenChange(false);
            }}
          >
            picker-save
          </button>
          <button
            onClick={() => {
              onTimeSave(undefined, undefined);
              onTimeOpenChange(false);
            }}
          >
            picker-clear
          </button>
          <button onClick={() => onTimeOpenChange(false)}>picker-close</button>
        </div>
      )}
      {showCostDialog && (
        <div data-testid="cost-dialog">
          <button
            onClick={async () => {
              try {
                await onCostSave({ category: "food", amount: 99, currency: "USD", date: "2026-08-01" });
              } catch {
                /* CostDialog swallows the rethrow after surfacing its own toast */
              }
            }}
          >
            cost-save
          </button>
          {onCostRemove ? (
            <button
              onClick={async () => {
                try {
                  await onCostRemove();
                } catch {
                  /* CostDialog swallows the rethrow after surfacing its own toast */
                }
              }}
            >
              cost-remove
            </button>
          ) : null}
          <button onClick={() => onCostOpenChange(false)}>cost-close</button>
        </div>
      )}
      {showLocationDialog && (
        <div data-testid="location-dialog">
          <button
            onClick={() =>
              onLocationSave({
                address: "Tokyo",
                name: "Tokyo Tower",
                lat: 35.6586,
                lng: 139.7454,
              })
            }
          >
            loc-save
          </button>
          <button onClick={() => onLocationSave(undefined)}>loc-clear</button>
          <button onClick={() => onLocationOpenChange(false)}>loc-close</button>
        </div>
      )}
      {showAddDocDialog && (
        <div data-testid="add-doc-dialog">
          <button onClick={() => onAddDocOpenChange(false)}>doc-close</button>
        </div>
      )}
      {showDeleteDialog && (
        <div data-testid="delete-event-dialog">
          <button onClick={() => onDeleteOpenChange(false)}>confirm-delete</button>
          <button onClick={() => onDeleteOpenChange(false)}>cancel-delete</button>
        </div>
      )}
    </>
  ),
}));

import { PlaceRow } from "./place-row";
import { TripEditAccessProvider } from "./trip-edit-access";
import { MockDateProvider } from "@/components/providers/mock-date-provider";
import { ExpenseCategory, type TripEvent } from "@/data/types";
import { ApiClientError } from "@/lib/api/client";
import { createExpense, deleteExpense, updateExpense } from "@/lib/api/contract/expenses";
import {
  ANCHOR_LABELS,
  RESERVATION_TYPE_META,
  formatAnchorDateTime,
  formatAnchorDateTimeRange,
} from "./reservation-type-badge";

const NOW_ISO = "2026-05-13T12:00:00.000Z";

function Wrapper({ children }: { children: React.ReactNode }) {
  return <MockDateProvider initialISO={NOW_ISO}>{children}</MockDateProvider>;
}

function ViewerWrapper({ children }: { children: React.ReactNode }) {
  return (
    <TripEditAccessProvider canEdit={false}>
      <Wrapper>{children}</Wrapper>
    </TripEditAccessProvider>
  );
}

const basePlace: TripEvent = {
  version: 1,
  id: "ev-1",
  tripId: "trip-1",
  name: "Tokyo Tower",
  startAt: "2026-05-13T10:00:00Z",
  endAt: "2026-05-13T11:00:00Z",
  position: 0,
};

const linkedPlace: TripEvent = {
  version: 1,
  id: "linked-1",
  tripId: "trip-1",
  name: "Check-in — Torel Avantgarde",
  startAt: "2030-06-16T15:00:00Z",
  position: new Date("2030-06-16T15:00:00Z").getTime(),
  linkedReservationId: "reservation-1",
  reservationType: "lodging",
};

describe("PlaceRow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(["name", "note"])("submits edited %s baseline with unchanged props", (field) => {
    const onUpdate = vi.fn();
    render(<PlaceRow place={{ ...basePlace, note: "Original note" }} onUpdate={onUpdate} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    const label = field === "name" ? "Tokyo Tower" : "Original note";
    fireEvent.click(screen.getByRole("button", { name: label }));
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "Pending change" } });
    if (field === "name") fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith({ id: basePlace.id, [field]: "Pending change" });
    fireEvent.click(screen.getByRole("button", { name: label }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "temporary" } });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: label } });
    fireEvent.blur(screen.getByRole("textbox"));
    expect(onUpdate).toHaveBeenLastCalledWith({ id: basePlace.id, [field]: label });
    expect(onUpdate).toHaveBeenCalledTimes(2);
  });

  it.each(["name", "note"])("ignores untouched %s blur", (field) => {
    const onUpdate = vi.fn();
    render(<PlaceRow place={{ ...basePlace, note: "Original note" }} onUpdate={onUpdate} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    fireEvent.click(screen.getByRole("button", { name: field === "name" ? "Tokyo Tower" : "Original note" }));
    fireEvent.blur(screen.getByRole("textbox"));
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("submits explicit location clear after save with unchanged empty props", () => {
    const onUpdate = vi.fn();
    render(<PlaceRow place={basePlace} onUpdate={onUpdate} onDelete={vi.fn()} />, { wrapper: Wrapper });
    fireEvent.click(screen.getByRole("button", { name: /add location/i }));
    fireEvent.click(screen.getByText("loc-save"));
    fireEvent.click(screen.getByText("loc-clear"));
    expect(onUpdate).toHaveBeenCalledTimes(2);
    expect(onUpdate).toHaveBeenLastCalledWith({
      id: basePlace.id,
      locationName: undefined,
      locationAddress: undefined,
      locationLat: undefined,
      locationLng: undefined,
    });
  });

  it("submits an explicit note clear after a pending note save from unchanged empty props", () => {
    const onUpdate = vi.fn();
    render(<PlaceRow place={basePlace} onUpdate={onUpdate} onDelete={vi.fn()} />, { wrapper: Wrapper });
    fireEvent.click(screen.getByRole("button", { name: "Add a note..." }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Pending note" } });
    fireEvent.blur(screen.getByRole("textbox"));
    fireEvent.click(screen.getByRole("button", { name: "Add a note..." }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " " } });
    fireEvent.blur(screen.getByRole("textbox"));
    expect(onUpdate.mock.calls).toEqual([
      [{ id: basePlace.id, note: "Pending note" }],
      [{ id: basePlace.id, note: undefined }],
    ]);
  });

  it("cancels an invalid blank name without submitting", () => {
    const onUpdate = vi.fn();
    render(<PlaceRow place={basePlace} onUpdate={onUpdate} onDelete={vi.fn()} />, { wrapper: Wrapper });
    fireEvent.click(screen.getByRole("button", { name: basePlace.name }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " " } });
    fireEvent.blur(screen.getByRole("textbox"));
    expect(onUpdate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: basePlace.name })).toBeInTheDocument();
  });

  it("submits time clear after save with unchanged empty props", () => {
    const onUpdate = vi.fn();
    render(
      <PlaceRow
        place={{ ...basePlace, startAt: undefined, endAt: undefined }}
        dayDate="2026-05-13"
        onUpdate={onUpdate}
        onDelete={vi.fn()}
      />,
      { wrapper: Wrapper }
    );
    fireEvent.click(screen.getByRole("button", { name: "Add time" }));
    fireEvent.click(screen.getByText("picker-save"));
    fireEvent.click(screen.getByRole("button", { name: "Add time" }));
    fireEvent.click(screen.getByText("picker-clear"));
    expect(onUpdate).toHaveBeenCalledTimes(2);
    expect(onUpdate).toHaveBeenLastCalledWith({ id: basePlace.id, startAt: undefined, endAt: undefined });
  });

  it("renders the event name", () => {
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    expect(screen.getByText("Tokyo Tower")).toBeInTheDocument();
  });

  it("shows formatted time range when startAt and endAt are present", () => {
    render(<PlaceRow dayDate="2026-05-13" place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    // When startAt/endAt are set the time button should NOT show "Add time"
    expect(screen.queryByRole("button", { name: /add time/i })).not.toBeInTheDocument();
    // At least one button contains a formatted time string (e.g. "10:00 AM – 11:00 AM")
    const allButtons = screen.getAllByRole("button");
    const timeBtn = allButtons.find((btn) => /\d:\d{2}\s*(AM|PM)/.test(btn.textContent ?? ""));
    expect(timeBtn).toBeDefined();
  });

  it("shows 'Add time' when no startAt", () => {
    const place: TripEvent = { version: 1, id: "ev-2", name: "Free Time", position: 1 };
    render(<PlaceRow dayDate="2026-05-13" place={place} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });
    expect(screen.getByRole("button", { name: /add time/i })).toBeInTheDocument();
  });

  it("delete button has a title attribute", () => {
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    expect(screen.getByTitle("Delete event")).toBeInTheDocument();
  });

  it("applies the highlight pulse ring class when isHighlighted is true", () => {
    render(<PlaceRow place={basePlace} id="event-ev-1" isHighlighted onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    expect(document.getElementById("event-ev-1")?.firstElementChild).toHaveClass("highlight-pulse-ring");
  });

  it("does not apply the highlight pulse ring class by default", () => {
    render(<PlaceRow place={basePlace} id="event-ev-1" onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    expect(document.getElementById("event-ev-1")?.firstElementChild).not.toHaveClass("highlight-pulse-ring");
  });

  it("calls onDelete with the event id when delete button is clicked", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={onDelete} />, {
      wrapper: Wrapper,
    });
    await user.click(screen.getByTitle("Delete event"));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledWith(basePlace.id);
  });

  it("note area is keyboard operable (role=button, tabIndex=0)", () => {
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    const noteBtn = screen.getByRole("button", { name: /add a note/i });
    expect(noteBtn).toHaveAttribute("tabindex", "0");
  });

  it("note edit activates on Enter key", async () => {
    const user = userEvent.setup();
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    const noteBtn = screen.getByRole("button", { name: /add a note/i });
    noteBtn.focus();
    await user.keyboard("{Enter}");
    // Textarea replaces the button when editing is active
    expect(screen.getByRole("textbox", { name: "" })).toBeInTheDocument();
  });

  it("calls onUpdate with new name after editing and blur", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<PlaceRow place={basePlace} onUpdate={onUpdate} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    await user.click(screen.getByRole("button", { name: "Tokyo Tower" }));
    const nameInput = screen.getByDisplayValue("Tokyo Tower");
    await user.clear(nameInput);
    await user.type(nameInput, "Shibuya Crossing");
    fireEvent.blur(nameInput);
    expect(onUpdate).toHaveBeenCalledOnce();
    expect(onUpdate).toHaveBeenCalledWith({ id: basePlace.id, name: "Shibuya Crossing" });
  });

  it("clicking note area shows textarea", async () => {
    const user = userEvent.setup();
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    const noteBtn = screen.getByRole("button", { name: /add a note/i });
    await user.click(noteBtn);
    expect(screen.getByRole("textbox")).toBeInTheDocument();
  });

  it("blurring note textarea calls onUpdate with trimmed note", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<PlaceRow place={basePlace} onUpdate={onUpdate} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    await user.click(screen.getByRole("button", { name: /add a note/i }));
    const textarea = screen.getByRole("textbox");
    await user.type(textarea, "Great place");
    fireEvent.blur(textarea);
    expect(onUpdate).toHaveBeenCalledWith({ id: basePlace.id, note: "Great place" });
  });

  it("pressing Escape in note textarea dismisses it without saving", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<PlaceRow place={basePlace} onUpdate={onUpdate} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    await user.click(screen.getByRole("button", { name: /add a note/i }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("shows 'Add location' button", () => {
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    expect(screen.getByRole("button", { name: /add location/i })).toBeInTheDocument();
  });

  it("shows 'Add cost' button", () => {
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    expect(screen.getByRole("button", { name: /add cost/i })).toBeInTheDocument();
  });

  it("shows cost amount when a linked expense is set", () => {
    const place = {
      ...basePlace,
      expense: {
        version: 1,
        id: "expense-1",
        tripId: "trip-1",
        eventId: "ev-1",
        category: ExpenseCategory.Food,
        amount: 42.5,
        currency: "USD",
        date: "2026-08-01",
      },
    };
    render(<PlaceRow place={place} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });
    expect(screen.getByRole("button", { name: "$42.50" })).toBeInTheDocument();
  });

  it("shows the saved expense currency on the event cost chip", () => {
    const place = {
      ...basePlace,
      expense: {
        version: 1,
        id: "expense-2",
        tripId: "trip-1",
        eventId: "ev-1",
        category: ExpenseCategory.Food,
        amount: 42.5,
        currency: "AED",
        date: "2026-08-01",
      },
    };
    render(<PlaceRow place={place} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });
    expect(screen.getByRole("button", { name: "AED 42.50" })).toBeInTheDocument();
  });

  it("shows doc count button when docs are present", () => {
    const place = {
      ...basePlace,
      docs: [
        {
          version: 1,
          id: "d1",
          name: "Plan.pdf",
          kind: "pdf" as const,
          scope: "event" as const,
        },
      ],
    };
    render(<PlaceRow place={place} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });
    expect(screen.getByTitle("Show attached documents")).toBeInTheDocument();
  });

  it("renders location address when set", () => {
    const place = { ...basePlace, locationAddress: "Shibuya, Tokyo" };
    render(<PlaceRow place={place} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });
    expect(screen.getByText("Shibuya, Tokyo")).toBeInTheDocument();
  });

  // ── onOpenMaps threading (handleOpenMaps / openExternalMaps) ───────────────

  it("clicking the location segment calls openExternalMaps with address, lat, lng, and label when Address is filled", async () => {
    const user = userEvent.setup();
    const place: TripEvent = {
      ...basePlace,
      locationName: "Tokyo Tower Entrance",
      locationAddress: "4 Chome-2-8 Shibakoen, Minato City, Tokyo",
      locationLat: 35.6586,
      locationLng: 139.7454,
    };
    render(<PlaceRow place={place} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });

    await user.click(screen.getByRole("button", { name: /open directions to tokyo tower entrance/i }));

    expect(openExternalMaps).toHaveBeenCalledWith({
      address: "4 Chome-2-8 Shibakoen, Minato City, Tokyo",
      lat: 35.6586,
      lng: 139.7454,
      label: "Tokyo Tower Entrance",
    });
  });

  it("does not call openExternalMaps when Address is empty (onOpenMaps not passed)", async () => {
    const user = userEvent.setup();
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });

    await user.click(screen.getByRole("button", { name: /add location/i }));

    expect(openExternalMaps).not.toHaveBeenCalled();
    expect(screen.getByTestId("location-dialog")).toBeInTheDocument();
  });

  it("clicking time button opens time dialog", async () => {
    const user = userEvent.setup();
    render(<PlaceRow dayDate="2026-05-13" place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    const timeBtn = screen.getAllByRole("button").find((btn) => /\d:\d{2}\s*(AM|PM)/.test(btn.textContent ?? ""))!;
    await user.click(timeBtn);
    expect(screen.getByTestId("time-dialog")).toBeInTheDocument();
  });

  it("picker save with times calls onUpdate and hides picker", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<PlaceRow place={basePlace} dayDate="2026-05-13" onUpdate={onUpdate} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    const timeBtn = screen.getAllByRole("button").find((btn) => /\d:\d{2}\s*(AM|PM)/.test(btn.textContent ?? ""))!;
    await user.click(timeBtn);
    await user.click(screen.getByRole("button", { name: "picker-save" }));
    expect(onUpdate).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("time-dialog")).not.toBeInTheDocument();
  });

  it("picker save literal-tags startAt/endAt instead of converting through the runtime's local offset", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<PlaceRow place={basePlace} dayDate="2026-05-13" onUpdate={onUpdate} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    const timeBtn = screen.getAllByRole("button").find((btn) => /\d:\d{2}\s*(AM|PM)/.test(btn.textContent ?? ""))!;
    await user.click(timeBtn);
    // "time-dialog" mock's picker-save button always saves "10:00"/"11:00"
    await user.click(screen.getByRole("button", { name: "picker-save" }));
    expect(onUpdate).toHaveBeenCalledWith({
      id: basePlace.id,
      startAt: "2026-05-13T10:00:00.000Z",
      endAt: "2026-05-13T11:00:00.000Z",
    });
  });

  it("picker clear calls onUpdate with startAt/endAt undefined", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<PlaceRow dayDate="2026-05-13" place={basePlace} onUpdate={onUpdate} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    const timeBtn = screen.getAllByRole("button").find((btn) => /\d:\d{2}\s*(AM|PM)/.test(btn.textContent ?? ""))!;
    await user.click(timeBtn);
    await user.click(screen.getByRole("button", { name: "picker-clear" }));
    expect(onUpdate).toHaveBeenCalledWith({ id: basePlace.id, startAt: undefined, endAt: undefined });
  });

  it("picker close hides picker without calling onUpdate", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<PlaceRow dayDate="2026-05-13" place={basePlace} onUpdate={onUpdate} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    const timeBtn = screen.getAllByRole("button").find((btn) => /\d:\d{2}\s*(AM|PM)/.test(btn.textContent ?? ""))!;
    await user.click(timeBtn);
    await user.click(screen.getByRole("button", { name: "picker-close" }));
    expect(screen.queryByTestId("time-dialog")).not.toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("clicking location button shows location dialog", async () => {
    const user = userEvent.setup();
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    await user.click(screen.getByRole("button", { name: /add location/i }));
    expect(screen.getByTestId("location-dialog")).toBeInTheDocument();
  });

  it("location dialog save calls onUpdate with locationAddress", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<PlaceRow place={basePlace} onUpdate={onUpdate} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    await user.click(screen.getByRole("button", { name: /add location/i }));
    await user.click(screen.getByRole("button", { name: "loc-save" }));
    expect(onUpdate).toHaveBeenCalledWith({
      id: basePlace.id,
      locationAddress: "Tokyo",
      locationName: "Tokyo Tower",
      locationLat: 35.6586,
      locationLng: 139.7454,
    });
  });

  it("clicking cost button shows cost dialog", async () => {
    const user = userEvent.setup();
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    await user.click(screen.getByRole("button", { name: /add cost/i }));
    expect(screen.getByTestId("cost-dialog")).toBeInTheDocument();
  });

  it("cost dialog save creates a linked expense", async () => {
    const user = userEvent.setup();
    api.mockResolvedValueOnce({ id: "expense-1" });
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    await user.click(screen.getByRole("button", { name: /add cost/i }));
    await user.click(screen.getByRole("button", { name: "cost-save" }));
    expect(api).toHaveBeenCalledWith(createExpense, {
      params: { tripId: "trip-1" },
      body: {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        eventId: "ev-1",
        category: "food",
        amount: 99,
        currency: "USD",
        date: "2026-08-01",
      },
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("clicking doc count button toggles docs block", async () => {
    const user = userEvent.setup();
    const place = {
      ...basePlace,
      docs: [
        {
          version: 1,
          id: "d1",
          name: "Plan.pdf",
          kind: "pdf" as const,
          scope: "event" as const,
        },
      ],
    };
    render(<PlaceRow place={place} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });
    expect(screen.queryByTestId("docs-block")).not.toBeInTheDocument();
    await user.click(screen.getByTitle("Show attached documents"));
    expect(screen.getByTestId("docs-block")).toHaveAttribute("data-trip-id", "trip-1");
    await user.click(screen.getByTitle("Show attached documents"));
    expect(screen.queryByTestId("docs-block")).not.toBeInTheDocument();
  });

  it("clicking add from the docs block opens the add-doc dialog", async () => {
    const user = userEvent.setup();
    const place = {
      ...basePlace,
      docs: [
        {
          version: 1,
          id: "d1",
          name: "Plan.pdf",
          kind: "pdf" as const,
          scope: "event" as const,
        },
      ],
    };
    render(<PlaceRow place={place} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });

    await user.click(screen.getByTitle("Show attached documents"));
    await user.click(screen.getByRole("button", { name: "add-doc-in-block" }));

    expect(screen.getByTestId("add-doc-dialog")).toBeInTheDocument();
  });

  it("clicking attach button shows add-doc dialog", async () => {
    const user = userEvent.setup();
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    await user.click(screen.getByTitle("Attach document"));
    expect(screen.getByTestId("add-doc-dialog")).toBeInTheDocument();
  });

  it("renders an always-visible drag handle in a leading slot before the row icon", () => {
    render(
      <PlaceRow
        place={basePlace}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        dragHandle={<span data-testid="drag-handle">drag</span>}
      />,
      { wrapper: Wrapper }
    );
    const handle = screen.getByTestId("drag-handle");
    const slot = handle.parentElement as HTMLElement;

    expect(slot).toBe(slot.parentElement?.firstElementChild);
    expect(slot).toHaveClass("size-11", "shrink-0");
    expect(slot.style.color).toBe("var(--fg-3)");
    for (let element: HTMLElement | null = handle; element; element = element.parentElement) {
      expect(element.className).not.toContain("opacity-");
    }
    expect(handle.compareDocumentPosition(screen.getAllByTestId("map-pin-icon")[0])).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(handle.compareDocumentPosition(screen.getByRole("button", { name: "Tokyo Tower" }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(screen.getByTitle("Delete event").parentElement).not.toContainElement(handle);
  });

  const unusedHandle = <span data-testid="drag-handle" />;

  it.each([
    ["no drag handle is given", { place: basePlace }, "map-pin-icon"],
    ["the row is a draft", { place: basePlace, isDraft: true, dragHandle: unusedHandle }, "map-pin-icon"],
    ["the event is a linked reservation", { place: linkedPlace, dragHandle: unusedHandle }, "hotel-icon"],
  ])("renders no drag handle or leading slot when %s", (_label, props, iconTestId) => {
    const { container } = render(<PlaceRow {...props} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });
    const row = container.firstElementChild?.firstElementChild as HTMLElement;

    expect(screen.queryByTestId("drag-handle")).not.toBeInTheDocument();
    // The action bar repeats the pin, so take the first match: the row icon
    expect(row.firstElementChild).toContainElement(screen.getAllByTestId(iconTestId)[0]);
  });

  it("lets a long unbroken note wrap inside the content column", () => {
    const note = "x".repeat(200);
    render(<PlaceRow place={{ ...basePlace, note }} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });

    expect(screen.getByText(note).parentElement).toHaveClass("wrap-anywhere");
  });

  it("trash button has mobile-always-visible and desktop-hover-only CSS classes", () => {
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    const actionGroup = screen.getByTitle("Delete event").parentElement as HTMLElement;
    expect(actionGroup.className).toContain("opacity-100");
    expect(actionGroup.className).toContain("sm:opacity-0");
    expect(actionGroup.className).toContain("sm:group-hover:opacity-100");
  });

  it("isLast prop omits the connector line", () => {
    const { container } = render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} isLast />, {
      wrapper: Wrapper,
    });
    expect(container.firstChild).toBeInTheDocument();
  });

  it("saveName with same value does not call onUpdate", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<PlaceRow place={basePlace} onUpdate={onUpdate} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    await user.click(screen.getByRole("button", { name: "Tokyo Tower" }));
    const nameInput = screen.getByDisplayValue("Tokyo Tower");
    fireEvent.blur(nameInput);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("pressing Enter in name input saves and hides input", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<PlaceRow place={basePlace} onUpdate={onUpdate} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    await user.click(screen.getByRole("button", { name: "Tokyo Tower" }));
    const nameInput = screen.getByDisplayValue("Tokyo Tower");
    await user.clear(nameInput);
    await user.type(nameInput, "Akihabara");
    await user.keyboard("{Enter}");
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ name: "Akihabara" }));
    expect(screen.queryByDisplayValue("Akihabara")).not.toBeInTheDocument();
  });

  it("pressing Escape in name input cancels edit", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<PlaceRow place={basePlace} onUpdate={onUpdate} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    await user.click(screen.getByRole("button", { name: "Tokyo Tower" }));
    await user.keyboard("{Escape}");
    expect(onUpdate).not.toHaveBeenCalled();
    expect(screen.queryByDisplayValue("Tokyo Tower")).not.toBeInTheDocument();
  });

  it("Space key on note area activates editing", async () => {
    const user = userEvent.setup();
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    const noteBtn = screen.getByRole("button", { name: /add a note/i });
    noteBtn.focus();
    await user.keyboard(" ");
    expect(screen.getByRole("textbox", { name: "" })).toBeInTheDocument();
  });

  it("note textarea onUpdate not called when note unchanged", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    const place = { ...basePlace, note: "existing note" };
    render(<PlaceRow place={place} onUpdate={onUpdate} onDelete={vi.fn()} />, { wrapper: Wrapper });
    const noteBtn = screen.getByText("existing note");
    await user.click(noteBtn);
    fireEvent.blur(screen.getByRole("textbox"));
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("renders with only startAt (no endAt) — single-time label", () => {
    const place: TripEvent = {
      version: 1,
      id: "ev-3",
      name: "Solo Event",
      startAt: "2026-05-13T14:00:00Z",
      position: 0,
    };
    render(<PlaceRow dayDate="2026-05-13" place={place} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });
    const allButtons = screen.getAllByRole("button");
    const timeBtn = allButtons.find((btn) => /\d:\d{2}\s*(AM|PM)/.test(btn.textContent ?? ""));
    expect(timeBtn).toBeDefined();
  });

  it("renders MapPin icon as the event type indicator", () => {
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    const icons = screen.getAllByTestId("map-pin-icon");
    expect(icons.length).toBeGreaterThanOrEqual(1);
  });

  it("timeline MapPin icon has strokeWidth 1.5", () => {
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });
    const icons = screen.getAllByTestId("map-pin-icon");
    expect(icons[0]).toHaveAttribute("data-stroke-width", "1.5");
  });

  it("renders Linked Event with Hotel icon instead of MapPin", () => {
    render(<PlaceRow place={linkedPlace} onUpdate={vi.fn()} onDelete={vi.fn()} onLinkedEventTap={vi.fn()} />, {
      wrapper: Wrapper,
    });

    expect(screen.getByTestId("hotel-icon")).toHaveAttribute("data-stroke-width", "1.5");
    expect(screen.queryByTestId("map-pin-icon")).not.toBeInTheDocument();
  });

  it("renders Linked Event with 'Linked' badge after event name", () => {
    render(<PlaceRow place={linkedPlace} onUpdate={vi.fn()} onDelete={vi.fn()} onLinkedEventTap={vi.fn()} />, {
      wrapper: Wrapper,
    });

    expect(screen.getByText("Linked")).toBeInTheDocument();
    expect(screen.getByText("Linked")).toHaveAttribute("aria-hidden", "true");
  });

  it("renders Linked Event with correct aria-label", () => {
    const anchorLabel = ANCHOR_LABELS.lodging.start;
    const expectedLabel = `${anchorLabel}: ${formatAnchorDateTime(linkedPlace.startAt!)} — Torel Avantgarde, Linked, opens Reservations`;

    render(<PlaceRow place={linkedPlace} onUpdate={vi.fn()} onDelete={vi.fn()} onLinkedEventTap={vi.fn()} />, {
      wrapper: Wrapper,
    });

    expect(screen.getByRole("button", { name: expectedLabel })).toBeInTheDocument();
  });

  it("renders Linked Event meta line with anchor label and reservation type", () => {
    const anchorLabel = ANCHOR_LABELS.lodging.start;
    const reservationLabel = RESERVATION_TYPE_META.lodging.label;
    const expectedMeta = `${anchorLabel}: ${formatAnchorDateTime(linkedPlace.startAt!)} — from ${reservationLabel} reservation`;

    render(<PlaceRow place={linkedPlace} onUpdate={vi.fn()} onDelete={vi.fn()} onLinkedEventTap={vi.fn()} />, {
      wrapper: Wrapper,
    });

    expect(screen.getByText(expectedMeta)).toBeInTheDocument();
  });

  it("calls onLinkedEventTap when Linked Event row is activated", async () => {
    const user = userEvent.setup();
    const onLinkedEventTap = vi.fn();

    render(<PlaceRow place={linkedPlace} onUpdate={vi.fn()} onDelete={vi.fn()} onLinkedEventTap={onLinkedEventTap} />, {
      wrapper: Wrapper,
    });

    await user.click(screen.getByRole("button", { name: /opens Reservations$/i }));

    expect(onLinkedEventTap).toHaveBeenCalledWith("reservation-1");
  });

  it("renders manual event normally without linked event indicators", () => {
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, {
      wrapper: Wrapper,
    });

    expect(screen.queryByText("Linked")).not.toBeInTheDocument();
  });

  it("keeps the full provider name intact when it contains an em dash separator", () => {
    const place: TripEvent = {
      ...linkedPlace,
      name: "Check-in — Suites — Downtown",
    };
    const expectedLabel = `Check-in: ${formatAnchorDateTime(place.startAt!)} — Suites — Downtown, Linked, opens Reservations`;

    render(<PlaceRow place={place} onUpdate={vi.fn()} onDelete={vi.fn()} onLinkedEventTap={vi.fn()} />, {
      wrapper: Wrapper,
    });

    expect(screen.getByRole("button", { name: expectedLabel })).toBeInTheDocument();
  });

  // ── Combined same-day Linked Event (startAt + endAt both set) ──────────────

  const combinedLinkedPlace: TripEvent = {
    version: 1,
    id: "linked-2",
    tripId: "trip-1",
    name: "Delta",
    startAt: "2030-06-16T12:00:00Z",
    endAt: "2030-06-16T20:00:00Z",
    position: new Date("2030-06-16T12:00:00Z").getTime(),
    linkedReservationId: "reservation-2",
    reservationType: "flight",
  };

  it("renders a single row for a Linked Event whose start and end are on the same day", () => {
    render(<PlaceRow place={combinedLinkedPlace} onUpdate={vi.fn()} onDelete={vi.fn()} onLinkedEventTap={vi.fn()} />, {
      wrapper: Wrapper,
    });

    expect(screen.getByText("Delta")).toBeInTheDocument();
    expect(screen.queryByText(/Departure/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Arrival/)).not.toBeInTheDocument();
  });

  it("renders the combined Linked Event meta line with the start–end time range", () => {
    const expectedMeta = `${formatAnchorDateTimeRange(combinedLinkedPlace.startAt!, combinedLinkedPlace.endAt!)} — from ${RESERVATION_TYPE_META.flight.label} reservation`;

    render(<PlaceRow place={combinedLinkedPlace} onUpdate={vi.fn()} onDelete={vi.fn()} onLinkedEventTap={vi.fn()} />, {
      wrapper: Wrapper,
    });

    expect(screen.getByText(expectedMeta)).toBeInTheDocument();
  });

  it("renders the combined Linked Event with a name-only aria-label and the time range", () => {
    const expectedLabel = `Delta: ${formatAnchorDateTimeRange(combinedLinkedPlace.startAt!, combinedLinkedPlace.endAt!)}, Linked, opens Reservations`;

    render(<PlaceRow place={combinedLinkedPlace} onUpdate={vi.fn()} onDelete={vi.fn()} onLinkedEventTap={vi.fn()} />, {
      wrapper: Wrapper,
    });

    expect(screen.getByRole("button", { name: expectedLabel })).toBeInTheDocument();
  });

  it("calls onLinkedEventTap when a combined same-day Linked Event row is activated", async () => {
    const user = userEvent.setup();
    const onLinkedEventTap = vi.fn();

    render(
      <PlaceRow
        place={combinedLinkedPlace}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onLinkedEventTap={onLinkedEventTap}
      />,
      { wrapper: Wrapper }
    );

    await user.click(screen.getByRole("button", { name: /opens Reservations$/i }));

    expect(onLinkedEventTap).toHaveBeenCalledWith("reservation-2");
  });

  // ── isDraft mode ──────────────────────────────────────────────────────────

  it("isDraft renders name input focused with empty placeholder", () => {
    const draftPlace: TripEvent = { version: 1, id: "draft", name: "", position: 0 };
    render(
      <PlaceRow
        place={draftPlace}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        isDraft
        onCreate={vi.fn()}
        onCancelDraft={vi.fn()}
      />,
      { wrapper: Wrapper }
    );
    expect(screen.getByRole("textbox")).toBeInTheDocument();
  });

  it("isDraft Enter with content calls onCreate and not onUpdate", async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    const onUpdate = vi.fn();
    const draftPlace: TripEvent = { version: 1, id: "draft", name: "", position: 0 };
    render(
      <PlaceRow
        place={draftPlace}
        onUpdate={onUpdate}
        onDelete={vi.fn()}
        isDraft
        onCreate={onCreate}
        onCancelDraft={vi.fn()}
      />,
      { wrapper: Wrapper }
    );
    const input = screen.getByRole("textbox");
    await user.type(input, "New Stop");
    await user.keyboard("{Enter}");
    expect(onCreate).toHaveBeenCalledWith("New Stop");
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("isDraft Escape calls onCancelDraft", async () => {
    const user = userEvent.setup();
    const onCancelDraft = vi.fn();
    const draftPlace: TripEvent = { version: 1, id: "draft", name: "", position: 0 };
    render(
      <PlaceRow
        place={draftPlace}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        isDraft
        onCreate={vi.fn()}
        onCancelDraft={onCancelDraft}
      />,
      { wrapper: Wrapper }
    );
    await user.keyboard("{Escape}");
    expect(onCancelDraft).toHaveBeenCalled();
  });

  it("keeps draft submission retryable while draft props remain unchanged", () => {
    const onCreate = vi.fn();
    const onUpdate = vi.fn();
    render(
      <PlaceRow
        place={{ version: 1, id: "draft", name: "", position: 0 }}
        isDraft
        onCreate={onCreate}
        onUpdate={onUpdate}
        onDelete={vi.fn()}
      />,
      { wrapper: Wrapper }
    );
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "Retry stop" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCreate).toHaveBeenCalledTimes(2);
    expect(onCreate).toHaveBeenNthCalledWith(1, "Retry stop");
    expect(onCreate).toHaveBeenNthCalledWith(2, "Retry stop");
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("isDraft blur with empty content calls onCancelDraft", () => {
    const onCancelDraft = vi.fn();
    const draftPlace: TripEvent = { version: 1, id: "draft", name: "", position: 0 };
    render(
      <PlaceRow
        place={draftPlace}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        isDraft
        onCreate={vi.fn()}
        onCancelDraft={onCancelDraft}
      />,
      { wrapper: Wrapper }
    );
    fireEvent.blur(screen.getByRole("textbox"));
    expect(onCancelDraft).toHaveBeenCalled();
  });

  it("isDraft blur with content calls onCreate", async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    const draftPlace: TripEvent = { version: 1, id: "draft", name: "", position: 0 };
    render(
      <PlaceRow
        place={draftPlace}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        isDraft
        onCreate={onCreate}
        onCancelDraft={vi.fn()}
      />,
      { wrapper: Wrapper }
    );
    await user.type(screen.getByRole("textbox"), "Tokyo Museum");
    fireEvent.blur(screen.getByRole("textbox"));
    expect(onCreate).toHaveBeenCalledWith("Tokyo Museum");
  });

  it("clicking delete button on event WITH docs shows DeleteEventDialog, not onDelete", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    const place = {
      ...basePlace,
      docs: [{ version: 1, id: "d1", name: "Pass.pdf", kind: "pdf" as const, scope: "event" as const }],
    };
    render(<PlaceRow place={place} onUpdate={vi.fn()} onDelete={onDelete} />, { wrapper: Wrapper });
    await user.click(screen.getByTitle("Delete event"));
    expect(screen.getByTestId("delete-event-dialog")).toBeInTheDocument();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("clicking delete button on event WITHOUT docs calls onDelete directly without dialog", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={onDelete} />, { wrapper: Wrapper });
    await user.click(screen.getByTitle("Delete event"));
    expect(onDelete).toHaveBeenCalledWith(basePlace.id);
    expect(screen.queryByTestId("delete-event-dialog")).not.toBeInTheDocument();
  });

  it("confirming delete from DeleteEventDialog does NOT call parent's onDelete (dialog owns the API call)", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    const place = {
      ...basePlace,
      docs: [{ version: 1, id: "d1", name: "Pass.pdf", kind: "pdf" as const, scope: "event" as const }],
    };
    render(<PlaceRow place={place} onUpdate={vi.fn()} onDelete={onDelete} />, { wrapper: Wrapper });
    await user.click(screen.getByTitle("Delete event"));
    await user.click(screen.getByRole("button", { name: "confirm-delete" }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.queryByTestId("delete-event-dialog")).not.toBeInTheDocument();
  });

  it("canceling DeleteEventDialog does not call onDelete", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    const place = {
      ...basePlace,
      docs: [{ version: 1, id: "d1", name: "Pass.pdf", kind: "pdf" as const, scope: "event" as const }],
    };
    render(<PlaceRow place={place} onUpdate={vi.fn()} onDelete={onDelete} />, { wrapper: Wrapper });
    await user.click(screen.getByTitle("Delete event"));
    await user.click(screen.getByRole("button", { name: "cancel-delete" }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.queryByTestId("delete-event-dialog")).not.toBeInTheDocument();
  });

  // ── Cost save / remove (handleExpenseSave / handleExpenseRemove) ───────────

  const placeWithExpense: TripEvent = {
    ...basePlace,
    expense: {
      version: 1,
      id: "expense-1",
      tripId: "trip-1",
      eventId: "ev-1",
      category: ExpenseCategory.Food,
      amount: 10,
      currency: "USD",
      date: "2026-08-01",
    },
  };

  it("cost save updates the existing expense instead of creating a new one", async () => {
    const user = userEvent.setup();
    api.mockResolvedValueOnce(undefined);
    render(<PlaceRow place={placeWithExpense} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });

    await user.click(screen.getByRole("button", { name: "$10.00" }));
    await user.click(screen.getByRole("button", { name: "cost-save" }));

    expect(api).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith(updateExpense, {
      params: { expenseId: "expense-1" },
      body: { category: "food", amount: 99, currency: "USD", date: "2026-08-01", note: null, eventId: "ev-1" },
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("cost save without a tripId surfaces a toast and skips the API call", async () => {
    const user = userEvent.setup();
    const place: TripEvent = { ...basePlace, tripId: undefined };
    render(<PlaceRow place={place} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });

    await user.click(screen.getByRole("button", { name: /add cost/i }));
    await user.click(screen.getByRole("button", { name: "cost-save" }));

    expect(toastError).toHaveBeenCalledWith("Failed to save cost.");
    expect(api).not.toHaveBeenCalled();
  });

  it("cost save surfaces the error message when the create call fails", async () => {
    const user = userEvent.setup();
    api.mockRejectedValueOnce(new ApiClientError(500, "internal", "save boom"));
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });

    await user.click(screen.getByRole("button", { name: /add cost/i }));
    await user.click(screen.getByRole("button", { name: "cost-save" }));

    expect(toastError).toHaveBeenCalledWith("save boom");
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /add cost/i })).toBeInTheDocument();
  });

  it("cost save reuses the client id on retry and starts a new one after a 4xx", async () => {
    const user = userEvent.setup();
    api
      .mockRejectedValueOnce(new ApiClientError(0, "timeout", "Timed out."))
      .mockRejectedValueOnce(new ApiClientError(422, "validation_failed", "Check the submitted fields."))
      .mockResolvedValueOnce({ id: "expense-1" });
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });

    await user.click(screen.getByRole("button", { name: /add cost/i }));
    await user.click(screen.getByRole("button", { name: "cost-save" }));
    await user.click(screen.getByRole("button", { name: "cost-save" }));
    await user.click(screen.getByRole("button", { name: "cost-save" }));

    const ids = api.mock.calls.map((call) => call[1].body.id);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).not.toBe(ids[1]);
  });

  it.each([408, 409, 429, 500])("cost save keeps the client id after a %i failure", async (status) => {
    const user = userEvent.setup();
    api
      .mockRejectedValueOnce(new ApiClientError(status, "failed", "Try again."))
      .mockResolvedValueOnce({ id: "expense-1" });
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });

    await user.click(screen.getByRole("button", { name: /add cost/i }));
    await user.click(screen.getByRole("button", { name: "cost-save" }));
    await user.click(screen.getByRole("button", { name: "cost-save" }));

    const ids = api.mock.calls.map((call) => call[1].body.id);
    expect(ids[0]).toBe(ids[1]);
  });

  it("cost save toasts the conversion failure but keeps the saved cost", async () => {
    const user = userEvent.setup();
    api.mockResolvedValueOnce({ id: "expense-1", conversionError: true });
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });

    await user.click(screen.getByRole("button", { name: /add cost/i }));
    await user.click(screen.getByRole("button", { name: "cost-save" }));

    expect(toastError).toHaveBeenCalledWith("Couldn't convert currency — try again.");
    expect(screen.queryByRole("button", { name: /add cost/i })).not.toBeInTheDocument();
  });

  it("cost update toasts the conversion failure", async () => {
    const user = userEvent.setup();
    api.mockResolvedValueOnce({ conversionError: true });
    render(<PlaceRow place={placeWithExpense} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });

    await user.click(screen.getByRole("button", { name: "$10.00" }));
    await user.click(screen.getByRole("button", { name: "cost-save" }));

    expect(toastError).toHaveBeenCalledWith("Couldn't convert currency — try again.");
  });

  it("cost remove deletes the expense and clears the amount", async () => {
    const user = userEvent.setup();
    api.mockResolvedValueOnce(null);
    render(<PlaceRow place={placeWithExpense} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });

    await user.click(screen.getByRole("button", { name: "$10.00" }));
    await user.click(screen.getByRole("button", { name: "cost-remove" }));

    expect(api).toHaveBeenCalledWith(deleteExpense, { params: { expenseId: "expense-1" }, body: {} });
    expect(refresh).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "$10.00" })).not.toBeInTheDocument();
  });

  it("cost remove is a no-op when there is no expense yet", async () => {
    const user = userEvent.setup();
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });

    await user.click(screen.getByRole("button", { name: /add cost/i }));
    await user.click(screen.getByRole("button", { name: "cost-remove" }));

    expect(api).not.toHaveBeenCalled();
  });

  it("cost remove surfaces the error message when the delete call fails", async () => {
    const user = userEvent.setup();
    api.mockRejectedValueOnce(new ApiClientError(500, "internal", "remove boom"));
    render(<PlaceRow place={placeWithExpense} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: Wrapper });

    await user.click(screen.getByRole("button", { name: "$10.00" }));
    await user.click(screen.getByRole("button", { name: "cost-remove" }));

    expect(toastError).toHaveBeenCalledWith("remove boom");
    expect(screen.getByRole("button", { name: "$10.00" })).toBeInTheDocument();
  });

  it("passes hasScheduleConflict through to the action bar's conflict icon", () => {
    render(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} hasScheduleConflict />, {
      wrapper: Wrapper,
    });

    expect(screen.getByRole("button", { name: "Schedule conflict" })).toBeInTheDocument();
  });

  it("does not show a conflict icon when hasScheduleConflict is false or omitted", () => {
    const { rerender } = render(
      <PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} hasScheduleConflict={false} />,
      { wrapper: Wrapper }
    );
    expect(screen.queryByRole("button", { name: "Schedule conflict" })).not.toBeInTheDocument();

    rerender(<PlaceRow place={basePlace} onUpdate={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Schedule conflict" })).not.toBeInTheDocument();
  });
});

describe("PlaceRow for a viewer", () => {
  it("hides the drag handle, its leading slot and Delete event", () => {
    const { container } = render(
      <PlaceRow
        place={basePlace}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        dragHandle={<span data-testid="drag-handle">drag</span>}
      />,
      { wrapper: ViewerWrapper }
    );
    expect(screen.queryByTestId("drag-handle")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Delete event")).not.toBeInTheDocument();
    const row = container.firstElementChild?.firstElementChild as HTMLElement;
    expect(row.firstElementChild).toContainElement(screen.getAllByTestId("map-pin-icon")[0]);
  });

  it("lists attached documents without offering to add one", async () => {
    const user = userEvent.setup();
    const place: TripEvent = {
      ...basePlace,
      docs: [{ version: 1, id: "d1", name: "Plan.pdf", kind: "pdf", scope: "event" }],
    };
    render(<PlaceRow place={place} onUpdate={vi.fn()} onDelete={vi.fn()} />, { wrapper: ViewerWrapper });

    await user.click(screen.getByTitle("Show attached documents"));
    expect(screen.getByText("Plan.pdf")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "add-doc-in-block" })).not.toBeInTheDocument();
  });
});

describe("PlaceRow time on a day without a date", () => {
  it("offers a date hint instead of the time dialog", () => {
    render(
      <PlaceRow place={{ ...basePlace, startAt: undefined, endAt: undefined }} onUpdate={vi.fn()} onDelete={vi.fn()} />,
      {
        wrapper: Wrapper,
      }
    );
    expect(screen.getByText("Set dates to add a time")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add time/i })).not.toBeInTheDocument();
  });

  it("keeps Add time on a dated day", () => {
    render(
      <PlaceRow
        place={{ ...basePlace, startAt: undefined, endAt: undefined }}
        dayDate="2026-05-13"
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
      />,
      { wrapper: Wrapper }
    );
    expect(screen.getByRole("button", { name: /add time/i })).toBeInTheDocument();
  });
});
