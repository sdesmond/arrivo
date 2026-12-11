"use client";

import { useState } from "react";
import {
  DndContext,
  DragOverlay,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  arrayMove,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { PlaceRow } from "./place-row";
import { NoteItem } from "./note-item";
import { ChecklistItem } from "./checklist-item";
import {
  SortablePlaceRow,
  SortableNoteItem,
  SortableChecklistItem,
  DragGripPreview,
  getRowLabel,
} from "./day-card-sortables";
import { GapZone, type GapZoneProps } from "./gap-zone";
import {
  type Checklist,
  type DayItemType,
  type Document,
  type ItineraryNote,
  ItineraryItemType,
  type TripEvent,
  type EventUpdateIntent,
} from "@/data/types";

export type TimelineItem =
  | { kind: "event"; data: TripEvent; position: number }
  | { kind: "note"; data: ItineraryNote; position: number }
  | { kind: "checklist"; data: Checklist; position: number };

export type RenderEntry =
  { type: "timeline"; item: TimelineItem; idx: number } | { type: "draft"; draftKind: ItineraryItemType };

export interface DayCardDndProps {
  dayNumber: number;
  dayId?: string;
  dayDate?: string;
  defaultExpenseCurrency?: string;
  timelineItems: TimelineItem[];
  renderEntries: RenderEntry[];
  tripDocs?: Document[];
  newlyCreatedChecklistId?: string;
  highlightedEventId?: string | null;
  draftInsertAtPosition?: number;
  conflictingEventIds?: Set<string>;
  makeGapProps: (gapKey: string, insertAtPosition: number) => GapZoneProps;
  commitDraft: (content: string) => Promise<void>;
  cancelDraft: () => void;
  setOptimisticOrder: (order: string[]) => void;
  onReorderDayItems: (dayNumber: number, orderedItems: { type: DayItemType; id: string }[]) => void;
  onUpdateEvent: (event: EventUpdateIntent) => void;
  onDeleteEvent: (id: string) => void;
  onLinkedEventTap?: (linkedReservationId: string) => void;
  onUpdateNote?: (noteId: string, content: string) => void;
  onDeleteNote?: (noteId: string) => void;
  onUpdateChecklistTitle?: (checklistId: string, title: string | undefined) => void;
  onDeleteChecklist?: (checklistId: string) => void;
  onAddChecklistItem?: (checklistId: string, content: string) => void;
  onUpdateChecklistItem?: (itemId: string, content: string) => void;
  onDeleteChecklistItem?: (itemId: string) => void;
  onToggleChecklistItem?: (itemId: string) => void;
}

export function DayCardDnd({
  dayNumber,
  dayId,
  dayDate,
  defaultExpenseCurrency,
  timelineItems,
  renderEntries,
  tripDocs,
  newlyCreatedChecklistId,
  highlightedEventId,
  draftInsertAtPosition,
  conflictingEventIds,
  makeGapProps,
  commitDraft,
  cancelDraft,
  setOptimisticOrder,
  onReorderDayItems,
  onUpdateEvent,
  onDeleteEvent,
  onLinkedEventTap,
  onUpdateNote,
  onDeleteNote,
  onUpdateChecklistTitle,
  onDeleteChecklist,
  onAddChecklistItem,
  onUpdateChecklistItem,
  onDeleteChecklistItem,
  onToggleChecklistItem,
}: DayCardDndProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  function handleDragStart({ active }: DragStartEvent) {
    setActiveId(String(active.id));
  }

  function handleDragCancel() {
    setActiveId(null);
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    setActiveId(null);
    if (!over || active.id === over.id) return;
    const oldIdx = timelineItems.findIndex((item) => item.data.id === active.id);
    const newIdx = timelineItems.findIndex((item) => item.data.id === over.id);
    if (oldIdx === -1 || newIdx === -1) return;
    const reordered = arrayMove(timelineItems, oldIdx, newIdx);
    setOptimisticOrder(reordered.map((item) => item.data.id));
    onReorderDayItems(
      dayNumber,
      reordered.filter((item) => !isLinkedTimelineEvent(item)).map((item) => ({ type: item.kind, id: item.data.id }))
    );
  }

  const activeItem = activeId !== null ? timelineItems.find((item) => item.data.id === activeId) : undefined;

  function isLinkedTimelineEvent(item: TimelineItem): boolean {
    return item.kind === "event" && !!item.data.linkedReservationId;
  }

  const sortableIds = timelineItems.filter((item) => !isLinkedTimelineEvent(item)).map((item) => item.data.id);

  function labelFor(id: string | number): string {
    const item = timelineItems.find((candidate) => candidate.data.id === id);
    if (item?.kind === "event") return getRowLabel(item.data.name, "event");
    if (item?.kind === "note") return getRowLabel(item.data.content, "note");
    return getRowLabel(item?.data.title, "checklist");
  }

  function positionOf(id: string | number): string {
    return `position ${sortableIds.indexOf(String(id)) + 1} of ${sortableIds.length}`;
  }

  // dnd-kit's default announcements read out raw row ids
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${labelFor(active.id)}, ${positionOf(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over
        ? `${labelFor(active.id)} moved to ${positionOf(over.id)}.`
        : `${labelFor(active.id)} is not over a position.`,
    onDragEnd: ({ active, over }) =>
      over
        ? `${labelFor(active.id)} dropped at ${positionOf(over.id)}.`
        : `${labelFor(active.id)} returned to ${positionOf(active.id)}.`,
    onDragCancel: ({ active }) => `Reorder cancelled. ${labelFor(active.id)} returned to ${positionOf(active.id)}.`,
  };

  function insertPositionAfter(idx: number): number {
    for (let index = idx; index >= 0; index--) {
      const candidate = timelineItems[index];
      if (!isLinkedTimelineEvent(candidate)) return candidate.position + 1;
    }
    return 0;
  }

  return (
    <DndContext
      id={`day-${dayNumber}`}
      sensors={sensors}
      accessibility={{ announcements }}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragCancel={handleDragCancel}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
        {renderEntries.map((entry, renderIdx) => {
          const isLast = renderIdx === renderEntries.length - 1;
          const key = entry.type === "draft" ? "draft" : entry.item.data.id;

          return (
            <div key={key}>
              {entry.type === "draft" ? (
                entry.draftKind === ItineraryItemType.Checklist ? (
                  <ChecklistItem
                    checklist={{
                      version: 1,
                      id: "draft",
                      tripDayId: dayId ?? "",
                      position: draftInsertAtPosition ?? 0,
                      items: [],
                    }}
                    isDraft
                    onCommitDraft={(firstItemContent) => commitDraft(firstItemContent ?? "")}
                    onCancelDraft={cancelDraft}
                  />
                ) : entry.draftKind === ItineraryItemType.Note ? (
                  <NoteItem
                    note={{ id: "draft", content: "", position: draftInsertAtPosition ?? 0 }}
                    isDraft
                    onCreate={commitDraft}
                    onCancelDraft={cancelDraft}
                  />
                ) : (
                  <PlaceRow
                    place={{ version: 1, id: "draft", name: "", position: 0 }}
                    defaultCurrency={defaultExpenseCurrency}
                    dayDate={dayDate}
                    isDraft
                    onCreate={commitDraft}
                    onCancelDraft={cancelDraft}
                    onUpdate={() => {}}
                    onDelete={cancelDraft}
                  />
                )
              ) : entry.item.kind === "checklist" ? (
                <SortableChecklistItem
                  checklist={entry.item.data}
                  initiallyExpanded={entry.item.data.id === newlyCreatedChecklistId}
                  onTitleUpdate={onUpdateChecklistTitle}
                  onDelete={onDeleteChecklist}
                  onAddItem={onAddChecklistItem}
                  onUpdateItem={onUpdateChecklistItem}
                  onDeleteItem={onDeleteChecklistItem}
                  onToggleItem={onToggleChecklistItem}
                />
              ) : entry.item.kind === "event" ? (
                entry.item.data.linkedReservationId ? (
                  <PlaceRow
                    place={entry.item.data}
                    defaultCurrency={defaultExpenseCurrency}
                    dayDate={dayDate}
                    isLast={isLast}
                    onUpdate={onUpdateEvent}
                    onDelete={onDeleteEvent}
                    tripDocs={tripDocs}
                    onLinkedEventTap={onLinkedEventTap}
                    hasScheduleConflict={conflictingEventIds?.has(entry.item.data.id) ?? false}
                  />
                ) : (
                  <SortablePlaceRow
                    id={`event-${entry.item.data.id}`}
                    place={entry.item.data}
                    defaultCurrency={defaultExpenseCurrency}
                    dayDate={dayDate}
                    isLast={isLast}
                    onUpdate={onUpdateEvent}
                    onDelete={onDeleteEvent}
                    tripDocs={tripDocs}
                    isHighlighted={entry.item.data.id === highlightedEventId}
                    hasScheduleConflict={conflictingEventIds?.has(entry.item.data.id) ?? false}
                  />
                )
              ) : (
                <SortableNoteItem note={entry.item.data} onUpdate={onUpdateNote} onDelete={onDeleteNote} />
              )}
              {!isLast && entry.type === "timeline" && (
                <GapZone {...makeGapProps(`ti-${entry.idx}`, insertPositionAfter(entry.idx))} />
              )}
              {!isLast && entry.type === "draft" && <div style={{ height: 28 }} />}
            </div>
          );
        })}
      </SortableContext>
      <DragOverlay dropAnimation={null}>
        {activeItem ? (
          activeItem.kind === "event" ? (
            <PlaceRow
              place={activeItem.data}
              defaultCurrency={defaultExpenseCurrency}
              dayDate={dayDate}
              onUpdate={() => {}}
              onDelete={() => {}}
              dragHandle={<DragGripPreview />}
            />
          ) : activeItem.kind === "note" ? (
            <NoteItem note={activeItem.data} displayOnly dragHandle={<DragGripPreview />} />
          ) : (
            <ChecklistItem checklist={activeItem.data} displayOnly dragHandle={<DragGripPreview />} />
          )
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
