"use client";

import { useMemo, useRef, useState, type ReactElement } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import type { PackingItem } from "@/data/types";
import { PackingRow, SortablePackingRow } from "./packing-list-row";
import { ContextualAddForm } from "./packing-contextual-add-form";
import { useCanEditTrip } from "./trip-edit-access";
import { DroppablePackingSection } from "./droppable-packing-section";
import {
  collisionDetection,
  computeReorder,
  containerDomId,
  groupPackingItems,
  flatten,
  resolveContainerKey,
  sameOrder,
  UNGROUPED_KEY,
} from "./packing-sort-utils";

export interface PackingListSortableProps {
  items: PackingItem[];
  pendingItemIds: Set<string>;
  collapsedLabels?: Set<string>;
  onToggleCollapse?: (labelId: string) => void;
  onRemoveItem: (item: PackingItem) => Promise<void>;
  onToggleItem?: (item: PackingItem) => Promise<void>;
  onOptimisticReorder: (reorderedItems: PackingItem[] | null) => void;
  onReorderItems: (ordered: { id: string; labelId: string | null; position: number }[], onError?: () => void) => void;
  onEditItem?: (id: string, name: string) => void;
  onAddItem?: (
    name: string,
    isLabel?: boolean,
    afterItemId?: string,
    beforeItemId?: string,
    labelId?: string | null
  ) => Promise<void>;
  onAnnounceMove?: (message: string) => void;
  reorderDisabled?: boolean;
  isAdding?: boolean;
}

interface PackingSectionsProps {
  sections: { label: PackingItem; items: PackingItem[] }[];
  completeLabelIds: Set<string | undefined>;
  activeId: string | null;
  pendingItemIds: Set<string>;
  collapsedLabels?: Set<string>;
  onToggleCollapse?: (labelId: string) => void;
  onRemoveItem: (item: PackingItem) => Promise<void>;
  onToggleItem?: (item: PackingItem) => Promise<void>;
  onEditItem?: (id: string, name: string) => void;
  onAddItem?: (
    name: string,
    isLabel?: boolean,
    afterItemId?: string,
    beforeItemId?: string,
    labelId?: string | null
  ) => Promise<void>;
  reorderDisabled?: boolean;
  isAdding?: boolean;
}

function PackingSections({
  sections,
  completeLabelIds,
  activeId,
  pendingItemIds,
  collapsedLabels,
  onToggleCollapse,
  onRemoveItem,
  onToggleItem,
  onEditItem,
  onAddItem,
  reorderDisabled,
  isAdding,
}: PackingSectionsProps): ReactElement {
  return (
    <>
      {sections.map((section) => (
        <DroppablePackingSection
          key={section.label.id}
          containerId={containerDomId(section.label.id!)}
          sortableIds={section.items.map((item) => item.id!)}
          collapsed={collapsedLabels?.has(section.label.id!)}
          header={
            <PackingRow
              item={section.label}
              isLabel
              isComplete={completeLabelIds.has(section.label.id!)}
              collapsed={collapsedLabels?.has(section.label.id!)}
              itemCount={section.items.length}
              packedCount={onToggleItem ? section.items.filter((item) => item.done).length : undefined}
              onToggleCollapse={onToggleCollapse ? () => onToggleCollapse(section.label.id!) : undefined}
              onRemove={() => onRemoveItem(section.label)}
              onEdit={
                section.label.id && onEditItem ? (name) => onEditItem(section.label.id as string, name) : undefined
              }
            />
          }
        >
          {section.items.length > 0 || onAddItem ? (
            <div className="ml-3 flex flex-col gap-2 border-l pl-3" style={{ borderColor: "var(--line)" }}>
              {section.items.map((item) => (
                <SortablePackingRow
                  key={item.id}
                  id={item.id!}
                  item={item}
                  reorderDisabled={reorderDisabled}
                  isActiveDragSource={activeId === item.id}
                  isPending={item.id ? pendingItemIds.has(item.id) : false}
                  onRemove={() => onRemoveItem(item)}
                  onToggle={onToggleItem ? () => void onToggleItem(item) : undefined}
                  onEdit={item.id && onEditItem ? (name) => onEditItem(item.id as string, name) : undefined}
                />
              ))}
              {onAddItem ? (
                <ContextualAddForm
                  placeholder={`add to ${section.label.name}`}
                  afterItemId={section.items.at(-1)?.id ?? section.label.id}
                  labelId={section.label.id}
                  isAdding={isAdding}
                  onAddItem={onAddItem}
                />
              ) : null}
            </div>
          ) : null}
        </DroppablePackingSection>
      ))}
    </>
  );
}

export function PackingListSortable({
  items,
  pendingItemIds,
  collapsedLabels,
  onToggleCollapse,
  onRemoveItem,
  onToggleItem,
  onOptimisticReorder,
  onReorderItems,
  onEditItem,
  onAddItem,
  onAnnounceMove,
  reorderDisabled,
  isAdding,
}: PackingListSortableProps): ReactElement {
  const canEdit = useCanEditTrip();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [localItems, setLocalItems] = useState<PackingItem[] | null>(null);
  const workingItems = localItems ?? items;
  // When localItems is set (drag in progress), preserve array order rather than re-sorting by
  // position — flatten() now preserves original DB positions, so position-based sorting would
  // undo the intended preview order.
  const { sections, ungroupedItems } = useMemo(
    () => groupPackingItems(workingItems, localItems !== null),
    [workingItems, localItems]
  );
  const completeLabelIds = useMemo(
    () =>
      new Set(
        sections
          .filter((section) => section.items.length > 0 && section.items.every((item) => item.done))
          .map((section) => section.label.id)
      ),
    [sections]
  );
  const activeItem = activeId !== null ? workingItems.find((item) => item.id === activeId) : undefined;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const expandTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastOverIdRef = useRef<string | null>(null);

  function clearExpandTimeout(): void {
    if (expandTimeoutRef.current !== null) {
      clearTimeout(expandTimeoutRef.current);
      expandTimeoutRef.current = null;
    }
  }

  function handleDragStart({ active }: DragStartEvent): void {
    if (reorderDisabled) return;
    setActiveId(String(active.id));
    lastOverIdRef.current = null;
  }

  function handleDragCancel(): void {
    clearExpandTimeout();
    lastOverIdRef.current = null;
    setActiveId(null);
    setLocalItems(null);
  }

  function handleDragOver({ active, over }: DragOverEvent): void {
    if (!over) {
      clearExpandTimeout();
      lastOverIdRef.current = null;
      return;
    }
    const overId = String(over.id);
    if (overId === lastOverIdRef.current) return;
    lastOverIdRef.current = overId;

    const base = localItems ?? items;
    const grouped = groupPackingItems(base);
    const overKey = resolveContainerKey(grouped, overId);
    const activeKey = resolveContainerKey(grouped, String(active.id));

    clearExpandTimeout();
    if (
      collapsedLabels &&
      onToggleCollapse &&
      overKey &&
      overKey !== UNGROUPED_KEY &&
      collapsedLabels.has(overKey) &&
      activeKey !== overKey
    ) {
      expandTimeoutRef.current = setTimeout(() => {
        onToggleCollapse(overKey);
        expandTimeoutRef.current = null;
      }, 700);
    }

    if (!activeKey || !overKey || activeKey === overKey) return;
    if (collapsedLabels?.has(overKey)) return;
    const moved = computeReorder(base, String(active.id), overId);
    if (moved) setLocalItems(moved);
  }

  function handleDragEnd({ active, over }: DragEndEvent): void {
    if (reorderDisabled) {
      handleDragCancel();
      return;
    }
    const fallbackOverId = over ? String(over.id) : lastOverIdRef.current;
    clearExpandTimeout();
    lastOverIdRef.current = null;
    setActiveId(null);
    const working = localItems ?? items;
    setLocalItems(null);
    if (!fallbackOverId) return;

    // AC7: provide feedback when a label drag is attempted (labels are non-draggable)
    const draggedItem = working.find((item) => item.id === String(active.id));
    if (draggedItem?.isLabel) {
      onAnnounceMove?.("Labels cannot be reordered.");
      return;
    }
    // `working` already reflects the live cross-container preview from
    // handleDragOver. Apply any final within-container move implied by `over`,
    // falling back to the preview itself when `over` resolves to the slot the
    // item already occupies (e.g. dropping over the container as the last item).
    const moved = computeReorder(working, String(active.id), fallbackOverId) ?? working;
    // The no-op decision must compare against the original props order, not the
    // live preview — otherwise a cross-container drop whose final slot matches
    // the preview is discarded and the item snaps back.
    // Bug #4: filter out items with undefined id before invoking callbacks to prevent
    // server-server mismatches and silent data corruption.
    const movedWithIds = moved.filter((item): item is PackingItem & { id: string } => item.id !== undefined);
    if (movedWithIds.length === 0) return;

    // Bug #1: compare `movedWithIds` directly (not via groupPackingItems+flatten) because
    // flatten now preserves original position values; re-grouping would re-sort by
    // position and produce the original order, making every reorder look like a no-op.
    if (sameOrder(flatten(groupPackingItems(items)), movedWithIds)) return;
    const optimisticItems = movedWithIds.map((item, index) => ({ ...item, position: index }));
    onOptimisticReorder(optimisticItems);

    const movedActive = movedWithIds.find((item) => item.id === String(active.id));
    if (movedActive && onAnnounceMove) {
      const destination = movedActive.labelId
        ? (movedWithIds.find((item) => item.id === movedActive.labelId)?.name ?? "a section")
        : "Ungrouped";
      onAnnounceMove(`Moved ${movedActive.name} to ${destination}.`);
    }

    // Give the optimistic items the same final positions sent to the server so
    // position-based grouping keeps the dropped order while revalidation runs.
    onReorderItems(
      optimisticItems.map((item) => ({ id: item.id, labelId: item.labelId ?? null, position: item.position })),
      () => onOptimisticReorder(null)
    );
  }

  const canAdd = canEdit && !!onAddItem;
  const showUngrouped = ungroupedItems.length > 0 || (canEdit && sections.length > 0) || canAdd;

  return (
    <DndContext
      id="packing-list"
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragCancel={handleDragCancel}
      onDragEnd={handleDragEnd}
    >
      <section className="flex flex-col gap-4" aria-label="Packing list">
        <PackingSections
          reorderDisabled={reorderDisabled}
          sections={sections}
          completeLabelIds={completeLabelIds}
          activeId={activeId}
          pendingItemIds={pendingItemIds}
          collapsedLabels={collapsedLabels}
          onToggleCollapse={onToggleCollapse}
          onRemoveItem={onRemoveItem}
          onToggleItem={onToggleItem}
          onEditItem={onEditItem}
          onAddItem={canAdd ? onAddItem : undefined}
          isAdding={isAdding}
        />

        {showUngrouped ? (
          <DroppablePackingSection
            containerId={containerDomId(UNGROUPED_KEY)}
            sortableIds={ungroupedItems.map((item) => item.id!)}
          >
            {ungroupedItems.length === 0 && canEdit ? (
              <div
                data-packing-empty-dropzone
                className="flex min-h-20 items-center justify-center rounded-xl border border-dashed px-4 py-3 text-sm"
                style={{ borderColor: "var(--line)", color: "var(--muted-foreground)" }}
              >
                Drag items here to ungroup them
              </div>
            ) : null}
            {ungroupedItems.map((item) => (
              <SortablePackingRow
                key={item.id}
                id={item.id!}
                item={item}
                reorderDisabled={reorderDisabled}
                isActiveDragSource={activeId === item.id}
                isPending={item.id ? pendingItemIds.has(item.id) : false}
                onRemove={() => onRemoveItem(item)}
                onToggle={onToggleItem ? () => void onToggleItem(item) : undefined}
                onEdit={item.id && onEditItem ? (name) => onEditItem(item.id as string, name) : undefined}
              />
            ))}
            {canAdd ? (
              <div className="mt-1">
                <ContextualAddForm
                  placeholder="Add item…"
                  afterItemId={ungroupedItems.length > 0 ? ungroupedItems[ungroupedItems.length - 1].id : undefined}
                  beforeItemId={undefined}
                  labelId={null}
                  isAdding={isAdding}
                  onAddItem={onAddItem}
                />
              </div>
            ) : null}
          </DroppablePackingSection>
        ) : null}
      </section>
      <DragOverlay dropAnimation={null}>
        {activeItem ? (
          <PackingRow item={activeItem} isLabel={activeItem.isLabel} onRemove={() => {}} onToggle={undefined} />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
