import type { ReactNode } from "react";
import * as React from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const useSortableMock = vi.hoisted(() =>
  vi.fn(() => ({
    attributes: { "aria-roledescription": "sortable" },
    listeners: {},
    setNodeRef: vi.fn(),
    transform: null,
    transition: undefined,
    isDragging: false,
  }))
);

const dndContextState = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));

vi.mock("sonner", () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }));

vi.mock("@dnd-kit/core", () => ({
  DndContext: (props: { children: ReactNode }) => {
    dndContextState.props = props;
    return <>{props.children}</>;
  },
  DragOverlay: ({ children }: { children: ReactNode }) => <>{children}</>,
  closestCenter: vi.fn(() => []),
  pointerWithin: vi.fn(() => []),
  rectIntersection: vi.fn(() => []),
  PointerSensor: class {},
  KeyboardSensor: class {},
  useSensor: vi.fn(),
  useSensors: vi.fn(() => []),
  useDroppable: vi.fn(() => ({ setNodeRef: vi.fn() })),
}));

vi.mock("@dnd-kit/sortable", () => ({
  SortableContext: ({ children }: { children: ReactNode }) => <>{children}</>,
  useSortable: useSortableMock,
  verticalListSortingStrategy: {},
  sortableKeyboardCoordinates: vi.fn(),
}));

vi.mock("@dnd-kit/utilities", () => ({
  CSS: { Transform: { toString: vi.fn(() => undefined) } },
}));

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: ReactNode; asChild?: boolean }) => <>{children}</>,
  DropdownMenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: { children: ReactNode; onClick?: React.MouseEventHandler }) => (
    <button onClick={onClick}>{children}</button>
  ),
  DropdownMenuSeparator: () => <hr />,
}));

import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PackingListView } from "./packing-list-view";
import { TripEditAccessProvider } from "./trip-edit-access";
import { RemovePackingSectionMode, type PackingItem, type PackingTemplate } from "@/data/types";

vi.mock("./template-pull-dialog", () => ({
  TemplatePullDialog: ({
    open,
    templates,
    onOpenChange,
    onPull,
  }: {
    open: boolean;
    templates: PackingTemplate[];
    onOpenChange: (v: boolean) => void;
    onPull: (ids: string[]) => Promise<unknown>;
  }) =>
    open ? (
      <div role="dialog" aria-label="Pull from templates">
        {templates.map((template) => (
          <span key={template.id}>{template.name}</span>
        ))}
        <button onClick={() => void onPull(["t1"])}>Trigger pull</button>
        <button onClick={() => onOpenChange(false)}>Close dialog</button>
      </div>
    ) : null,
}));

vi.mock("./save-as-template-dialog", () => ({
  SaveAsTemplateDialog: ({
    open,
    onClose,
    onSave,
  }: {
    open: boolean;
    onClose: () => void;
    onSave: (name: string) => Promise<string | undefined>;
    itemCount: number;
  }) =>
    open ? (
      <div role="dialog" aria-label="Save as template">
        <button onClick={() => void onSave("Test Template")}>Trigger save</button>
        <button onClick={onClose}>Close save dialog</button>
      </div>
    ) : null,
}));

vi.mock("./delete-packing-section-alert-dialog", () => ({
  DeletePackingSectionAlertDialog: ({
    open,
    sectionName,
    itemCount,
    onOpenChange,
    onMoveItems,
    onDeleteItems,
  }: {
    open: boolean;
    sectionName: string;
    itemCount: number;
    onOpenChange: (open: boolean) => void;
    onMoveItems: () => Promise<void>;
    onDeleteItems: () => Promise<void>;
    isDeleting?: boolean;
  }) =>
    open ? (
      <div role="dialog" aria-label={`Delete ${sectionName}`}>
        <span>{itemCount} items</span>
        <button onClick={() => void onMoveItems()}>Move items to Ungrouped</button>
        <button onClick={() => void onDeleteItems()}>Delete section and items</button>
        <button onClick={() => onOpenChange(false)}>Cancel</button>
      </div>
    ) : null,
}));

const groupedItems: PackingItem[] = [
  { version: 1, id: "ungrouped-1", name: "Passport", done: false, position: 0, labelId: null },
  { version: 1, id: "label-1", name: "Documents", done: false, position: 1, isLabel: true, labelId: null },
  { version: 1, id: "item-1", name: "Phone charger", done: false, position: 2, labelId: "label-1" },
  { version: 1, id: "label-2", name: "Clothes", done: false, position: 3, isLabel: true, labelId: null },
  { version: 1, id: "item-2", name: "Socks", done: false, position: 4, labelId: "label-2" },
];

function createToggleItemHandler() {
  return vi.fn(async () => undefined);
}

function createAddItemHandler() {
  return vi.fn(async () => undefined as void);
}

function createRemoveItemHandler() {
  return vi.fn(async () => undefined as void);
}

function createRemoveSectionHandler() {
  return vi.fn(async () => undefined as void);
}

function expectMinimumTouchTarget(element: HTMLElement, options?: { requireMinWidth?: boolean }): void {
  const styles = window.getComputedStyle(element);
  expect(styles.minHeight).toBe("44px");
  if (options?.requireMinWidth !== false) {
    expect(styles.minWidth).toBe("44px");
  }
}

describe("PackingListView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders minimal empty state with Add item input but no New section form by default, no empty-state card", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={[]}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    expect(screen.queryByRole("heading", { name: "Your packing list is empty" })).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("New section…")).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("Add item…")).toBeInTheDocument();
  });

  it("reveals the New section form after clicking the New section overflow menu item", async () => {
    const user = userEvent.setup();
    render(
      <PackingListView
        tripId="trip-1"
        items={[]}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    expect(screen.queryByPlaceholderText("New section…")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "New section" }));
    expect(screen.getByPlaceholderText("New section…")).toBeInTheDocument();
  });

  it("hides the New section form after a successful section submit", async () => {
    const user = userEvent.setup();
    render(
      <PackingListView
        tripId="trip-1"
        items={[]}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "New section" }));
    await user.type(screen.getByPlaceholderText("New section…"), "Camping");
    await user.keyboard("{Enter}");
    expect(screen.queryByPlaceholderText("New section…")).not.toBeInTheDocument();
  });

  it("hides the New section form as soon as the new section arrives, without waiting for the save to settle", async () => {
    const user = userEvent.setup();
    let settleAdd: () => void = () => {};
    const onAddItem = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          settleAdd = resolve;
        })
    );
    const props = {
      tripId: "trip-1",
      onAddItem,
      onRemoveItem: createRemoveItemHandler(),
      onToggleItem: createToggleItemHandler(),
      onReorderItems: vi.fn(),
      onEditItem: vi.fn(),
    };
    const { rerender } = render(<PackingListView {...props} items={[]} />);

    await user.click(screen.getByRole("button", { name: "New section" }));
    await user.type(screen.getByPlaceholderText("New section…"), "Camping");
    await user.keyboard("{Enter}");
    expect(screen.getByPlaceholderText("New section…")).toBeDisabled();

    rerender(
      <PackingListView
        {...props}
        items={[{ version: 1, id: "label-new", name: "Camping", isLabel: true, done: false, position: 0 }]}
      />
    );
    expect(screen.getByText("Camping")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("New section…")).not.toBeInTheDocument();

    await act(async () => {
      settleAdd();
    });
  });

  it.each([
    { items: [...groupedItems].reverse(), beforeId: "label-1" },
    { items: [], beforeId: undefined },
  ])("places a new section before the first section, if present", async ({ items, beforeId }) => {
    const onAddItem = createAddItemHandler();
    const user = userEvent.setup();
    render(
      <PackingListView
        tripId="trip-1"
        items={items}
        onAddItem={onAddItem}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
      />
    );
    await user.click(screen.getByRole("button", { name: "New section" }));
    await user.type(screen.getByPlaceholderText("New section…"), "Camping{Enter}");
    expect(onAddItem).toHaveBeenCalledWith("Camping", true, undefined, beforeId, undefined);
  });

  it("renders section labels distinctly and keeps ungrouped items below labeled sections", () => {
    const { container } = render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    expect(screen.getByRole("heading", { name: "Documents" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Clothes" })).toBeInTheDocument();
    expect(screen.queryByText("Ungrouped")).not.toBeInTheDocument();

    const rowNames = Array.from(container.querySelectorAll("[data-packing-kind]")).map((row) =>
      row.querySelector("[data-packing-name]")?.textContent?.trim()
    );

    expect(rowNames).toEqual(["Documents", "Phone charger", "Clothes", "Socks", "Passport"]);
    expect(container.querySelectorAll('[data-packing-kind="label"]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-packing-kind="item"]')).toHaveLength(3);
  });

  it("announces a cross-section move via the aria-live region on drag end", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    act(() => {
      (
        dndContextState.props as {
          onDragEnd?: (event: { active: { id: string }; over: { id: string } }) => void;
        }
      ).onDragEnd?.({ active: { id: "item-1" }, over: { id: "container:__ungrouped__" } });
    });

    expect(screen.getByText("Moved Phone charger to Ungrouped.")).toBeInTheDocument();
  });

  it("removes an item when the remove button is clicked", async () => {
    const user = userEvent.setup();
    const onRemoveItem = createRemoveItemHandler();

    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={onRemoveItem}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "Remove Passport" }));

    expect(onRemoveItem).toHaveBeenCalledWith("ungrouped-1");
  });

  it("applies 44px minimum touch-target sizing to remove button", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    expectMinimumTouchTarget(screen.getByRole("button", { name: "Remove Passport" }));
  });

  it('renders checkbox button with aria-checked="false" for unchecked item', () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    const checkbox = screen.getByRole("checkbox", { name: "Pack Passport" });
    expect(checkbox).toBeInTheDocument();
    expect(checkbox).toHaveAttribute("aria-checked", "false");
  });

  it('renders checkbox button with aria-checked="true" for checked item', () => {
    const checkedItems: PackingItem[] = [{ version: 1, id: "item-1", name: "Sunscreen", done: true, position: 0 }];
    render(
      <PackingListView
        tripId="trip-1"
        items={checkedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    const checkbox = screen.getByRole("checkbox", { name: "Pack Sunscreen" });
    expect(checkbox).toBeInTheDocument();
    expect(checkbox).toHaveAttribute("aria-checked", "true");
  });

  it("calls onToggleItem with the item's id when checkbox is clicked", async () => {
    const user = userEvent.setup();
    const onToggleItem = createToggleItemHandler();

    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={onToggleItem}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("checkbox", { name: "Pack Passport" }));

    await waitFor(() => expect(onToggleItem).toHaveBeenCalledWith("ungrouped-1", true));
  });

  it("does not render a checkbox button for section labels", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    expect(screen.queryByRole("checkbox", { name: "Pack Documents" })).not.toBeInTheDocument();
  });

  it("announces toggle via aria-live region", async () => {
    const user = userEvent.setup();
    const onToggleItem = createToggleItemHandler();
    const { container } = render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={onToggleItem}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("checkbox", { name: "Pack Passport" }));

    await waitFor(() => {
      const liveRegion = container.querySelector("[aria-live=polite]");
      expect(liveRegion).toHaveTextContent("Passport checked.");
    });
  });

  it("announces uncheck via aria-live region", async () => {
    const user = userEvent.setup();
    const onToggleItem = createToggleItemHandler();
    const checkedItems: PackingItem[] = [{ version: 1, id: "item-1", name: "Sunscreen", done: true, position: 0 }];
    const { container } = render(
      <PackingListView
        tripId="trip-1"
        items={checkedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={onToggleItem}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("checkbox", { name: "Pack Sunscreen" }));

    await waitFor(() => {
      const liveRegion = container.querySelector("[aria-live=polite]");
      expect(liveRegion).toHaveTextContent("Sunscreen unchecked.");
    });
  });

  it("waits for toggle persistence before announcing success", async () => {
    const user = userEvent.setup();
    let resolveToggle: (() => void) | undefined;
    const onToggleItem = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveToggle = resolve;
        })
    );
    const { container } = render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={onToggleItem}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("checkbox", { name: "Pack Passport" }));

    const liveRegion = container.querySelector("[aria-live=polite]");
    expect(liveRegion).not.toHaveTextContent("Passport checked.");

    resolveToggle?.();

    await waitFor(() => expect(liveRegion).toHaveTextContent("Passport checked."));
  });

  it("announces toggle failures without reporting a packed-state change", async () => {
    const user = userEvent.setup();
    const onToggleItem = vi.fn(async () => {
      throw new Error("nope");
    });
    const { container } = render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={onToggleItem}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("checkbox", { name: "Pack Passport" }));

    await waitFor(() => {
      const liveRegion = container.querySelector("[aria-live=polite]");
      expect(liveRegion).toHaveTextContent("Failed to update Passport.");
    });
  });

  it("checkbox button preserves the minimum touch-target size", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    const checkbox = screen.getByRole("checkbox", { name: "Pack Passport" });
    const touchTarget = checkbox.closest("[data-packing-toggle]") as HTMLElement;
    expectMinimumTouchTarget(touchTarget);
  });

  it("renders a drag handle on item rows but not on label rows", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    expect(screen.getByTitle("Reorder Passport")).toBeInTheDocument();
    expect(screen.getByTitle("Reorder Phone charger")).toBeInTheDocument();
    expect(screen.getByTitle("Reorder Socks")).toBeInTheDocument();
    expect(screen.queryByTitle("Reorder Documents")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Reorder Clothes")).not.toBeInTheDocument();
  });

  it("drag handle button preserves the minimum touch-target size", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={[{ version: 1, id: "item-1", name: "Passport", done: false, position: 0 }]}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    const dragHandle = screen.getByTitle("Reorder Passport");
    expectMinimumTouchTarget(dragHandle);
  });

  it("does not call useSortable for section labels (labels render as plain PackingRow)", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    const sortableCalls = useSortableMock.mock.calls as unknown[][];
    const labelCalls = sortableCalls.filter((call) => {
      const options = call[0] as { disabled?: boolean } | undefined;
      return options?.disabled === true;
    });
    // Labels are now rendered as plain PackingRow, so useSortable is never
    // called with disabled:true — labels are fully outside dnd-kit's awareness.
    expect(labelCalls.length).toBe(0);
  });

  it("calls useSortable with animateLayoutChanges that returns false", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={[{ version: 1, id: "item-1", name: "Passport", done: false, position: 0 }]}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    const sortableCalls = useSortableMock.mock.calls as unknown[][];
    const itemCall = sortableCalls.find((call) => {
      const options = call[0] as { disabled?: boolean } | undefined;
      return options?.disabled !== true;
    });
    expect(itemCall).toBeDefined();
    const config = itemCall?.[0] as { animateLayoutChanges?: () => boolean } | undefined;
    expect(config?.animateLayoutChanges?.()).toBe(false);
  });

  // ── Story 1.4 — Label strikethrough ──────────────────────────────────────────

  it("renders strikethrough on label when all items beneath it are checked", () => {
    const allDoneItems: PackingItem[] = [
      { version: 1, id: "label-1", name: "Documents", done: false, position: 0, isLabel: true, labelId: null },
      { version: 1, id: "item-1", name: "Passport", done: true, position: 1, labelId: "label-1" },
      { version: 1, id: "item-2", name: "Visa", done: true, position: 2, labelId: "label-1" },
    ];

    render(
      <PackingListView
        tripId="trip-1"
        items={allDoneItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    expect(screen.getByRole("heading", { name: "Documents" }).className).toContain("line-through");
  });

  it("removes strikethrough from label when any item beneath it is unchecked", () => {
    const partialDoneItems: PackingItem[] = [
      { version: 1, id: "label-1", name: "Documents", done: false, position: 0, isLabel: true, labelId: null },
      { version: 1, id: "item-1", name: "Passport", done: true, position: 1, labelId: "label-1" },
      { version: 1, id: "item-2", name: "Visa", done: false, position: 2, labelId: "label-1" },
    ];

    render(
      <PackingListView
        tripId="trip-1"
        items={partialDoneItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    expect(screen.getByRole("heading", { name: "Documents" }).className).not.toContain("line-through");
  });

  it("does not render strikethrough on label with no items", () => {
    const emptySection: PackingItem[] = [
      { version: 1, id: "label-1", name: "Documents", done: false, position: 0, isLabel: true },
    ];

    render(
      <PackingListView
        tripId="trip-1"
        items={emptySection}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    expect(screen.getByRole("heading", { name: "Documents" }).className).not.toContain("line-through");
  });

  // ── Collapse toggle ───────────────────────────────────────────────────────────

  it("renders collapse button on section labels", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    expect(screen.getByRole("button", { name: "Collapse Documents" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Collapse Clothes" })).toBeInTheDocument();
  });

  it("toggling collapse hides section items and clicking again shows them", async () => {
    const user = userEvent.setup();

    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    expect(screen.getByText("Phone charger")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Collapse Documents" }));
    expect(screen.queryByText("Phone charger")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Expand Documents" }));
    expect(screen.getByText("Phone charger")).toBeInTheDocument();
  });

  // ── Story 1.4 — Inline editing ───────────────────────────────────────────────

  it("clicking item name enters edit mode with pre-filled input", async () => {
    const user = userEvent.setup();

    render(
      <PackingListView
        tripId="trip-1"
        items={[{ version: 1, id: "item-1", name: "Passport", done: false, position: 0 }]}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByText("Passport"));
    expect(screen.getByDisplayValue("Passport")).toBeInTheDocument();
  });

  it("pressing Enter in edit mode calls onEditItem with new name", async () => {
    const onEditItem = vi.fn();
    const user = userEvent.setup();

    render(
      <PackingListView
        tripId="trip-1"
        items={[{ version: 1, id: "item-1", name: "Passport", done: false, position: 0 }]}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={onEditItem}
      />
    );

    await user.click(screen.getByText("Passport"));
    const editInput = screen.getAllByRole("textbox").find((el) => (el as HTMLInputElement).value === "Passport");
    await user.clear(editInput!);
    await user.type(editInput!, "Passport (renewed)");
    await user.keyboard("{Enter}");

    expect(onEditItem).toHaveBeenCalledWith("item-1", "Passport (renewed)");
  });

  it("pressing Escape in edit mode cancels and reverts name without calling onEditItem", async () => {
    const onEditItem = vi.fn();
    const user = userEvent.setup();

    render(
      <PackingListView
        tripId="trip-1"
        items={[{ version: 1, id: "item-1", name: "Passport", done: false, position: 0 }]}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={onEditItem}
      />
    );

    await user.click(screen.getByText("Passport"));
    const inputs = screen.getAllByRole("textbox");
    const editInput = inputs.find((el) => (el as HTMLInputElement).value === "Passport");
    await user.clear(editInput!);
    await user.type(editInput!, "Something else");
    await user.keyboard("{Escape}");

    expect(onEditItem).not.toHaveBeenCalled();
    expect(screen.getByText("Passport")).toBeInTheDocument();
  });

  it("label in edit mode shows delete button", async () => {
    const user = userEvent.setup();

    render(
      <PackingListView
        tripId="trip-1"
        items={[{ version: 1, id: "label-1", name: "Documents", done: false, position: 0, isLabel: true }]}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("heading", { name: "Documents" }));
    expect(screen.getByRole("button", { name: "Delete label" })).toBeInTheDocument();
  });

  it("clicking delete label button in edit mode calls onRemoveItem", async () => {
    const onRemoveItem = createRemoveItemHandler();
    const user = userEvent.setup();

    render(
      <PackingListView
        tripId="trip-1"
        items={[{ version: 1, id: "label-1", name: "Documents", done: false, position: 0, isLabel: true }]}
        onAddItem={createAddItemHandler()}
        onRemoveItem={onRemoveItem}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("heading", { name: "Documents" }));
    await user.click(screen.getByRole("button", { name: "Delete label" }));
    expect(onRemoveItem).toHaveBeenCalledWith("label-1");
  });

  // ── Story 1.4 — Contextual add ───────────────────────────────────────────────

  it("contextual add form appears after section items", () => {
    const sectionItems: PackingItem[] = [
      { version: 1, id: "label-1", name: "Documents", done: false, position: 0, isLabel: true, labelId: null },
      { version: 1, id: "item-1", name: "Passport", done: false, position: 1, labelId: "label-1" },
    ];

    render(
      <PackingListView
        tripId="trip-1"
        items={sectionItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    expect(screen.getByPlaceholderText("add to Documents")).toBeInTheDocument();
  });

  it("submitting contextual add form under a section passes afterItemId", async () => {
    const onAddItem = createAddItemHandler();
    const user = userEvent.setup();
    const sectionItems: PackingItem[] = [
      { version: 1, id: "label-1", name: "Documents", done: false, position: 0, isLabel: true, labelId: null },
      { version: 1, id: "item-1", name: "Passport", done: false, position: 1, labelId: "label-1" },
    ];

    render(
      <PackingListView
        tripId="trip-1"
        items={sectionItems}
        onAddItem={onAddItem}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    const contextInput = screen.getByPlaceholderText("add to Documents");
    await user.type(contextInput, "Visa");
    await user.keyboard("{Enter}");

    expect(onAddItem).toHaveBeenCalledWith("Visa", false, "item-1", undefined, "label-1");
  });

  it("contextual add form shares the add pending guard after submit", async () => {
    const onAddItem = createAddItemHandler();
    const user = userEvent.setup();
    const sectionItems: PackingItem[] = [
      { version: 1, id: "label-1", name: "Documents", done: false, position: 0, isLabel: true, labelId: null },
      { version: 1, id: "item-1", name: "Passport", done: false, position: 1, labelId: "label-1" },
    ];

    render(
      <PackingListView
        tripId="trip-1"
        items={sectionItems}
        onAddItem={onAddItem}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    const contextInput = screen.getByPlaceholderText("add to Documents");
    await user.type(contextInput, "Visa");
    await user.keyboard("{Enter}");

    const contextualForm = contextInput.closest("form");
    expect(contextualForm).not.toBeNull();
    expect(onAddItem).toHaveBeenCalledWith("Visa", false, "item-1", undefined, "label-1");
    expect(contextInput).toBeDisabled();
    expect(within(contextualForm!).getByRole("button", { name: "Add item here" })).toBeDisabled();
  });

  it("contextual add form appears in ungrouped area", () => {
    const ungroupedItems: PackingItem[] = [
      { version: 1, id: "item-1", name: "Passport", done: false, position: 0 },
      { version: 1, id: "item-2", name: "Sunscreen", done: false, position: 1 },
    ];

    render(
      <PackingListView
        tripId="trip-1"
        items={ungroupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    expect(screen.getByPlaceholderText("Add item…")).toBeInTheDocument();
  });

  it("inline edit input has maxLength=30", async () => {
    const user = userEvent.setup();

    render(
      <PackingListView
        tripId="trip-1"
        items={[{ version: 1, id: "item-1", name: "Passport", done: false, position: 0 }]}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByText("Passport"));
    const inputs = screen.getAllByRole("textbox");
    const editInput = inputs.find((el) => (el as HTMLInputElement).value === "Passport");
    expect(editInput).toHaveAttribute("maxLength", "30");
  });

  // ── Story 2.3 — Pull from template ───────────────────────────────────────────

  it("shows Pull templates in the overflow menu on an empty list when onPullTemplates is provided", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={[]}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
        templates={[]}
        onPullTemplates={vi.fn()}
      />
    );

    expect(screen.getByRole("button", { name: "Pull templates" })).toBeInTheDocument();
  });

  it("shows Pull templates in the overflow menu on a populated list when onPullTemplates is provided", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
        templates={[]}
        onPullTemplates={vi.fn()}
      />
    );

    expect(screen.getByRole("button", { name: "Pull templates" })).toBeInTheDocument();
  });

  it("opens the pull dialog when the populated-state pull button is clicked", async () => {
    const user = userEvent.setup();

    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
        templates={[{ id: "t1", name: "Beach Weekend" }]}
        onPullTemplates={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "Pull templates" }));

    expect(screen.getByRole("dialog", { name: "Pull from templates" })).toBeInTheDocument();
  });

  it("closes the dialog and toasts the skipped duplicates after a pull", async () => {
    const user = userEvent.setup();
    const onPullTemplates = vi.fn().mockResolvedValue({ added: 3, skipped: 1 });

    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
        templates={[{ id: "t1", name: "Beach Weekend" }]}
        onPullTemplates={onPullTemplates}
      />
    );

    await user.click(screen.getByRole("button", { name: "Pull templates" }));
    await user.click(screen.getByRole("button", { name: "Trigger pull" }));

    await waitFor(() => expect(toast.info).toHaveBeenCalledWith("1 duplicate item skipped"));
    expect(screen.queryByRole("dialog", { name: "Pull from templates" })).not.toBeInTheDocument();
    // The added items are visible in the list, so there is no "items added" banner.
    expect(screen.queryByText(/item\(s\) added/)).not.toBeInTheDocument();
  });

  it("pluralizes the skipped-duplicates toast", async () => {
    const user = userEvent.setup();
    const onPullTemplates = vi.fn().mockResolvedValue({ added: 1, skipped: 4 });

    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
        templates={[{ id: "t1", name: "Beach Weekend" }]}
        onPullTemplates={onPullTemplates}
      />
    );

    await user.click(screen.getByRole("button", { name: "Pull templates" }));
    await user.click(screen.getByRole("button", { name: "Trigger pull" }));

    await waitFor(() => expect(toast.info).toHaveBeenCalledWith("4 duplicate items skipped"));
  });

  it("shows no toast when a pull skips nothing", async () => {
    const user = userEvent.setup();
    const onPullTemplates = vi.fn().mockResolvedValue({ added: 3, skipped: 0 });

    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
        templates={[{ id: "t1", name: "Beach Weekend" }]}
        onPullTemplates={onPullTemplates}
      />
    );

    await user.click(screen.getByRole("button", { name: "Pull templates" }));
    await user.click(screen.getByRole("button", { name: "Trigger pull" }));

    await waitFor(() => expect(onPullTemplates).toHaveBeenCalledWith(["t1"]));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Pull from templates" })).not.toBeInTheDocument());
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("shows no toast and keeps the dialog open when pull returns undefined", async () => {
    const user = userEvent.setup();
    const onPullTemplates = vi.fn().mockResolvedValue(undefined);

    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
        templates={[{ id: "t1", name: "Beach Weekend" }]}
        onPullTemplates={onPullTemplates}
      />
    );

    await user.click(screen.getByRole("button", { name: "Pull templates" }));
    await user.click(screen.getByRole("button", { name: "Trigger pull" }));

    await waitFor(() => expect(onPullTemplates).toHaveBeenCalledWith(["t1"]));
    expect(toast.info).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Pull from templates" })).toBeInTheDocument();
  });

  // ── Story 3.3 — AC #1: Announcement rollback on failure ──────────────────────

  it("rolls back the add form state when onAddItem rejects", async () => {
    const user = userEvent.setup();
    const onAddItem = vi.fn(async () => {
      throw new Error("Server error");
    });
    const { container } = render(
      <PackingListView
        tripId="trip-1"
        items={[]}
        onAddItem={onAddItem}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
      />
    );

    const addItemInput = screen.getByPlaceholderText("Add item…");
    await user.type(addItemInput, "Passport");
    await user.keyboard("{Enter}");

    await waitFor(() => {
      const liveRegion = container.querySelector("[aria-live=polite]");
      expect(liveRegion).toHaveTextContent("Failed to add item.");
    });

    expect(addItemInput).toHaveValue("Passport");
    expect(screen.getByPlaceholderText("Add item…")).not.toBeDisabled();
  });

  it("keeps the item rendered when onRemoveItem rejects", async () => {
    const user = userEvent.setup();
    const onRemoveItem = vi.fn(async () => {
      throw new Error("Remove failed");
    });
    const { container } = render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={onRemoveItem}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "Remove Passport" }));

    await waitFor(() => {
      const liveRegion = container.querySelector("[aria-live=polite]");
      expect(liveRegion).toHaveTextContent("Failed to remove item.");
    });

    expect(screen.getByText("Passport")).toBeInTheDocument();
  });

  // ── Story 3.3 — AC #2: Deferred announcement on success ──────────────────────

  it("waits for add persistence before announcing success", async () => {
    const user = userEvent.setup();
    let resolveAdd: (() => void) | undefined;
    const onAddItem = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveAdd = resolve;
        })
    );
    const { container } = render(
      <PackingListView
        tripId="trip-1"
        items={[]}
        onAddItem={onAddItem}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
      />
    );

    await user.type(screen.getByPlaceholderText("Add item…"), "Passport");
    await user.keyboard("{Enter}");

    const liveRegion = container.querySelector("[aria-live=polite]");
    expect(liveRegion).not.toHaveTextContent("Item Passport added.");

    expect(resolveAdd).toBeDefined();
    resolveAdd!();

    await waitFor(() => expect(liveRegion).toHaveTextContent("Item Passport added."));
  });

  it("waits for contextual add persistence before announcing success", async () => {
    const user = userEvent.setup();
    let resolveAdd: (() => void) | undefined;
    const onAddItem = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveAdd = resolve;
        })
    );
    const sectionItems: PackingItem[] = [
      { version: 1, id: "label-1", name: "Documents", done: false, position: 0, isLabel: true, labelId: null },
      { version: 1, id: "item-1", name: "Passport", done: false, position: 1, labelId: "label-1" },
    ];
    const { container } = render(
      <PackingListView
        tripId="trip-1"
        items={sectionItems}
        onAddItem={onAddItem}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    const contextInput = screen.getByPlaceholderText("add to Documents");
    await user.type(contextInput, "Visa");
    await user.keyboard("{Enter}");

    const liveRegion = container.querySelector("[aria-live=polite]");
    expect(liveRegion).not.toHaveTextContent("Visa added.");

    resolveAdd!();

    await waitFor(() => expect(liveRegion).toHaveTextContent("Item Visa added."));
  });

  it("waits for Add item form persistence before announcing success", async () => {
    const user = userEvent.setup();
    let resolveAdd: (() => void) | undefined;
    const onAddItem = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveAdd = resolve;
        })
    );
    const { container } = render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={onAddItem}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.type(screen.getByPlaceholderText("Add item…"), "Tent");
    await user.keyboard("{Enter}");

    const liveRegion = container.querySelector("[aria-live=polite]");
    expect(liveRegion).not.toHaveTextContent("Item Tent added.");

    resolveAdd!();

    await waitFor(() => expect(liveRegion).toHaveTextContent("Item Tent added."));
  });

  it("waits for New section form persistence before announcing success", async () => {
    const user = userEvent.setup();
    let resolveAdd: (() => void) | undefined;
    const onAddItem = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveAdd = resolve;
        })
    );
    const { container } = render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={onAddItem}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "New section" }));
    await user.type(screen.getByPlaceholderText("New section…"), "Camping");
    await user.keyboard("{Enter}");

    const liveRegion = container.querySelector("[aria-live=polite]");
    expect(liveRegion).not.toHaveTextContent("Section Camping added.");

    resolveAdd!();

    await waitFor(() => expect(liveRegion).toHaveTextContent("Section Camping added."));
  });

  // ── Story 3.3 — AC #3: Server-triggered re-render detection ──────────────────

  it("resets isSubmitting when items prop changes by content (ID-based detection)", async () => {
    const user = userEvent.setup();
    let resolveAdd: (() => void) | undefined;
    const onAddItem = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveAdd = resolve;
        })
    );

    const { rerender } = render(
      <PackingListView
        tripId="trip-1"
        items={[]}
        onAddItem={onAddItem}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
      />
    );

    await user.type(screen.getByPlaceholderText("Add item…"), "Passport");
    await user.keyboard("{Enter}");

    expect(screen.getByPlaceholderText("Add item…")).toBeDisabled();

    rerender(
      <PackingListView
        tripId="trip-1"
        items={[{ version: 1, id: "new-item", name: "Passport", done: false, position: 0 }]}
        onAddItem={onAddItem}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getByPlaceholderText("Add item…")).not.toBeDisabled());
    resolveAdd!();
  });

  // ── Story 3.3 — AC #4: Concurrent mutation protection ────────────────────────

  it("keeps a same-section optimistic reorder visible before server props refresh", () => {
    const sameSectionItems: PackingItem[] = [
      { version: 1, id: "label-1", name: "Documents", done: false, position: 0, isLabel: true, labelId: null },
      { version: 1, id: "item-1", name: "Passport", done: false, position: 1, labelId: "label-1" },
      { version: 1, id: "item-2", name: "Phone charger", done: false, position: 2, labelId: "label-1" },
    ];
    const { container } = render(
      <PackingListView
        tripId="trip-1"
        items={sameSectionItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    act(() => {
      (
        dndContextState.props as { onDragEnd?: (event: { active: { id: string }; over: { id: string } }) => void }
      ).onDragEnd?.({ active: { id: "item-1" }, over: { id: "item-2" } });
    });

    expect(
      Array.from(container.querySelectorAll("[data-packing-name]")).map((node) => node.textContent?.trim())
    ).toEqual(["Documents", "Phone charger", "Passport"]);
  });

  it("keeps the optimistic order when the parent re-renders with an equal items array until the server order arrives", () => {
    const stored = (): PackingItem[] => [
      { version: 1, id: "label-1", name: "Documents", done: false, position: 0, isLabel: true, labelId: null },
      { version: 1, id: "item-1", name: "Passport", done: false, position: 1, labelId: "label-1" },
      { version: 1, id: "item-2", name: "Phone charger", done: false, position: 2, labelId: "label-1" },
    ];
    const renderView = (items: PackingItem[]) => (
      <PackingListView
        tripId="trip-1"
        items={items}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );
    const { container, rerender } = render(renderView(stored()));
    const rowNames = () =>
      Array.from(container.querySelectorAll("[data-packing-name]")).map((node) => node.textContent?.trim());

    act(() => {
      (
        dndContextState.props as { onDragEnd?: (event: { active: { id: string }; over: { id: string } }) => void }
      ).onDragEnd?.({ active: { id: "item-1" }, over: { id: "item-2" } });
    });
    // A parent re-render (the PUT starting) hands over a fresh array with the same stored content.
    rerender(renderView(stored()));
    expect(rowNames()).toEqual(["Documents", "Phone charger", "Passport"]);

    rerender(
      renderView([
        { version: 1, id: "label-1", name: "Documents", done: false, position: 0, isLabel: true, labelId: null },
        { version: 1, id: "item-2", name: "Phone charger", done: false, position: 1, labelId: "label-1" },
        { version: 1, id: "item-1", name: "Passport", done: false, position: 2, labelId: "label-1" },
      ])
    );
    expect(rowNames()).toEqual(["Documents", "Phone charger", "Passport"]);
  });

  it("stale optimistic rollback is ignored when a newer reorder has started", () => {
    // Uses cross-section drags so labelId changes are reflected in the DOM
    // (position-based sorting would mask within-section reorders).
    const capturedErrors: Array<() => void> = [];
    const onReorderItems = vi.fn(
      (_ordered: { id: string; labelId: string | null; position: number }[], onError?: () => void) => {
        if (onError) capturedErrors.push(onError);
      }
    );

    const { container } = render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={onReorderItems}
        onEditItem={vi.fn()}
      />
    );

    const getRowNames = () =>
      Array.from(container.querySelectorAll("[data-packing-name]")).map((el) => el.textContent?.trim());

    const originalOrder = ["Documents", "Phone charger", "Clothes", "Socks", "Passport"];
    expect(getRowNames()).toEqual(originalOrder);

    // First drag: move Phone charger (item-1) from Documents → Ungrouped
    act(() => {
      (
        dndContextState.props as { onDragEnd?: (ev: { active: { id: string }; over: { id: string } }) => void }
      ).onDragEnd?.({ active: { id: "item-1" }, over: { id: "container:__ungrouped__" } });
    });

    // Second drag: move Socks (item-2) from Clothes → Ungrouped (newer mutation, seq=2)
    act(() => {
      (
        dndContextState.props as { onDragEnd?: (ev: { active: { id: string }; over: { id: string } }) => void }
      ).onDragEnd?.({ active: { id: "item-2" }, over: { id: "container:__ungrouped__" } });
    });

    expect(capturedErrors).toHaveLength(2);

    // After drag2, both items are in Ungrouped (visible: sections are empty)
    const optimisticOrder = getRowNames();
    expect(optimisticOrder).not.toEqual(originalOrder);

    // Fire the first (stale) error callback — seq=1 ≠ current seq=2 → ignored
    act(() => capturedErrors[0]?.());

    // Items should still be in the optimistic (drag2) state, not reverted
    expect(getRowNames()).toEqual(optimisticOrder);

    // Fire the second (valid) error callback — seq=2 === current seq=2 → fires rollback
    act(() => capturedErrors[1]?.());

    // After valid rollback localItems=null → effectiveItems = original prop order
    expect(getRowNames()).toEqual(originalOrder);
  });

  it("mutation sequence increments on each optimistic reorder", () => {
    let reorderCallCount = 0;
    const onReorderItems = vi.fn(() => {
      reorderCallCount += 1;
    });

    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={onReorderItems}
        onEditItem={vi.fn()}
      />
    );

    // Two distinct cross-section drags → two onReorderItems calls
    act(() => {
      (
        dndContextState.props as { onDragEnd?: (ev: { active: { id: string }; over: { id: string } }) => void }
      ).onDragEnd?.({ active: { id: "item-1" }, over: { id: "container:__ungrouped__" } });
    });

    act(() => {
      (
        dndContextState.props as { onDragEnd?: (ev: { active: { id: string }; over: { id: string } }) => void }
      ).onDragEnd?.({ active: { id: "item-2" }, over: { id: "container:__ungrouped__" } });
    });

    expect(reorderCallCount).toBe(2);
  });
  it("opens a warning dialog instead of deleting a populated section immediately", async () => {
    const user = userEvent.setup();
    const onRemoveItem = createRemoveItemHandler();
    const onRemoveSection = createRemoveSectionHandler();

    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={onRemoveItem}
        onRemoveSection={onRemoveSection}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "Remove Documents" }));

    expect(screen.getByRole("dialog", { name: "Delete Documents" })).toBeInTheDocument();
    expect(onRemoveItem).not.toHaveBeenCalled();
    expect(onRemoveSection).not.toHaveBeenCalled();
  });

  it("moves populated section items to Ungrouped when that option is chosen", async () => {
    const user = userEvent.setup();
    const onRemoveSection = createRemoveSectionHandler();

    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onRemoveSection={onRemoveSection}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "Remove Documents" }));
    await user.click(screen.getByRole("button", { name: "Move items to Ungrouped" }));

    await waitFor(() =>
      expect(onRemoveSection).toHaveBeenCalledWith("label-1", {
        mode: RemovePackingSectionMode.MoveItemsToUngrouped,
      })
    );
    expect(screen.getByText("Section Documents removed. 1 item moved to Ungrouped.")).toBeInTheDocument();
  });

  it("deletes populated section items when the destructive option is chosen", async () => {
    const user = userEvent.setup();
    const onRemoveSection = createRemoveSectionHandler();

    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onRemoveSection={onRemoveSection}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "Remove Documents" }));
    await user.click(screen.getByRole("button", { name: "Delete section and items" }));

    await waitFor(() =>
      expect(onRemoveSection).toHaveBeenCalledWith("label-1", {
        mode: RemovePackingSectionMode.DeleteItems,
      })
    );
    expect(screen.getByText("Section Documents and 1 item removed.")).toBeInTheDocument();
  });

  it("removes an empty section without opening the warning dialog", async () => {
    const user = userEvent.setup();
    const onRemoveItem = createRemoveItemHandler();
    const onRemoveSection = createRemoveSectionHandler();

    render(
      <PackingListView
        tripId="trip-1"
        items={[
          { version: 1, id: "label-1", name: "Documents", done: false, position: 0, isLabel: true, labelId: null },
        ]}
        onAddItem={createAddItemHandler()}
        onRemoveItem={onRemoveItem}
        onRemoveSection={onRemoveSection}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "Remove Documents" }));

    await waitFor(() => expect(onRemoveItem).toHaveBeenCalledWith("label-1"));
    expect(screen.queryByRole("dialog", { name: "Delete Documents" })).not.toBeInTheDocument();
    expect(onRemoveSection).not.toHaveBeenCalled();
  });
});

// ── Story 2.4 — Save as template ─────────────────────────────────────────────

describe("PackingListView save-as-template", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows 'Save as template' button in populated state when onSaveAsTemplate is provided", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
        onSaveAsTemplate={vi.fn()}
      />
    );

    expect(screen.getByRole("button", { name: "Save as template" })).toBeInTheDocument();
  });

  it("does not show 'Save as template' button in populated state when onSaveAsTemplate is absent", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
      />
    );

    expect(screen.queryByRole("button", { name: "Save as template" })).not.toBeInTheDocument();
  });

  it("does not show 'Save as template' button in empty state", () => {
    render(
      <PackingListView
        tripId="trip-1"
        items={[]}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
        onSaveAsTemplate={vi.fn()}
      />
    );

    expect(screen.queryByRole("button", { name: "Save as template" })).not.toBeInTheDocument();
  });

  it("clicking 'Save as template' button opens the save dialog", async () => {
    const user = userEvent.setup();

    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
        onSaveAsTemplate={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "Save as template" }));

    expect(screen.getByRole("dialog", { name: "Save as template" })).toBeInTheDocument();
  });

  it("closes the save dialog when the close action is triggered", async () => {
    const user = userEvent.setup();

    render(
      <PackingListView
        tripId="trip-1"
        items={groupedItems}
        onAddItem={createAddItemHandler()}
        onRemoveItem={createRemoveItemHandler()}
        onToggleItem={createToggleItemHandler()}
        onReorderItems={vi.fn()}
        onEditItem={vi.fn()}
        onSaveAsTemplate={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "Save as template" }));
    await user.click(screen.getByRole("button", { name: "Close save dialog" }));

    expect(screen.queryByRole("dialog", { name: "Save as template" })).not.toBeInTheDocument();
  });
});

it("keeps a toggle disabled when unrelated props refresh before its write settles", async () => {
  const user = userEvent.setup();
  let finish: () => void = () => {};
  const onToggleItem = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      })
  );
  const props = {
    tripId: "trip-1",
    items: groupedItems,
    onAddItem: createAddItemHandler(),
    onRemoveItem: createRemoveItemHandler(),
    onToggleItem,
    onReorderItems: vi.fn(),
  };
  const { rerender } = render(<PackingListView {...props} />);
  await user.click(screen.getByRole("checkbox", { name: "Pack Passport" }));
  rerender(<PackingListView {...props} items={groupedItems.map((item) => ({ ...item }))} />);
  await user.click(screen.getByRole("checkbox", { name: "Pack Passport" }));
  expect(onToggleItem).toHaveBeenCalledOnce();
  finish();
});

it("forgets completed toggles after matching props so later remote changes do not disable the item", async () => {
  const user = userEvent.setup();
  const onToggleItem = vi.fn(async () => {});
  const props = {
    tripId: "trip-1",
    items: groupedItems,
    onAddItem: createAddItemHandler(),
    onRemoveItem: createRemoveItemHandler(),
    onToggleItem,
    onReorderItems: vi.fn(),
  };
  const { rerender } = render(<PackingListView {...props} />);
  await user.click(screen.getByRole("checkbox", { name: "Pack Passport" }));
  rerender(
    <PackingListView
      {...props}
      items={groupedItems.map((item) => (item.id === "ungrouped-1" ? { ...item, done: true } : item))}
    />
  );
  rerender(<PackingListView {...props} items={groupedItems.map((item) => ({ ...item }))} />);
  await user.click(screen.getByRole("checkbox", { name: "Pack Passport" }));
  expect(onToggleItem).toHaveBeenCalledTimes(2);
});

describe("PackingListView — read-only", () => {
  it("hides the list options menu, new section form and add inputs for a viewer", () => {
    render(
      <TripEditAccessProvider canEdit={false}>
        <PackingListView
          tripId="trip-1"
          items={groupedItems}
          onAddItem={createAddItemHandler()}
          onRemoveItem={createRemoveItemHandler()}
          onToggleItem={createToggleItemHandler()}
          onReorderItems={vi.fn()}
          onEditItem={vi.fn()}
          onPullTemplates={vi.fn()}
          onSaveAsTemplate={vi.fn()}
        />
      </TripEditAccessProvider>
    );

    expect(screen.getByText("Passport")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "List options" })).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Add item…")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Reorder /)).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });
});
