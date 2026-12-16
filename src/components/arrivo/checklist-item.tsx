"use client";

import { useState, useRef, useEffect } from "react";
import { cn, pluralize } from "@/lib/utils";
import { ListChecks, Trash2, ChevronDown, CheckCheck } from "lucide-react";
import type { Checklist } from "@/data/types";
import { ChecklistItemRow } from "./checklist-item-row";
import { useCanEditTrip } from "./trip-edit-access";
import { FIELD_LIMITS } from "@/lib/validation-limits";
import { IconSize } from "@/lib/size-tokens";

export interface ChecklistItemProps {
  checklist: Checklist;
  isDraft?: boolean;
  initiallyExpanded?: boolean;
  onCommitDraft?: (firstItemContent?: string) => void;
  onCancelDraft?: () => void;
  onTitleUpdate?: (id: string, title: string | undefined) => void;
  onDelete?: (id: string) => void;
  onAddItem?: (checklistId: string, content: string) => void;
  onUpdateItem?: (itemId: string, content: string) => void;
  onDeleteItem?: (itemId: string) => void;
  onToggleItem?: (itemId: string) => void;
  dragHandle?: React.ReactNode;
  displayOnly?: boolean;
}

export function ChecklistItem({
  checklist,
  isDraft,
  initiallyExpanded,
  onCommitDraft,
  onCancelDraft,
  onTitleUpdate,
  onDelete,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onToggleItem,
  dragHandle,
  displayOnly,
}: ChecklistItemProps) {
  const canEdit = useCanEditTrip();
  const [isExpanded, setIsExpanded] = useState(initiallyExpanded ?? !!isDraft);
  // The revalidated tree can mount a new checklist before it's marked newly created, so honor the
  // flag turning on after mount too; turning it off never collapses.
  const [prevInitiallyExpanded, setPrevInitiallyExpanded] = useState(initiallyExpanded);
  if (initiallyExpanded !== prevInitiallyExpanded) {
    setPrevInitiallyExpanded(initiallyExpanded);
    if (initiallyExpanded) setIsExpanded(true);
  }
  const showDragHandle = !!dragHandle && canEdit && !isDraft;
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(checklist.title ?? "");
  const [itemInput, setItemInput] = useState("");
  const wrapperRef = useRef<HTMLDivElement>(null);

  const itemCount = checklist.items.length;
  const checkedCount = checklist.items.filter((item) => item.isChecked).length;
  const isComplete = itemCount > 0 && checkedCount === itemCount;
  const prevCompleteRef = useRef(false);
  const [justCompleted, setJustCompleted] = useState(false);

  useEffect(() => {
    if (isComplete && !prevCompleteRef.current) {
      prevCompleteRef.current = true;
      setJustCompleted(true);
      const timer = setTimeout(() => {
        setJustCompleted(false);
        if (!isDraft) setIsExpanded(false);
      }, 600);
      return () => clearTimeout(timer);
    }
    if (!isComplete && prevCompleteRef.current) {
      prevCompleteRef.current = false;
      setJustCompleted(false);
    }
  }, [isComplete, isDraft]);

  const genericLabel = `Checklist · ${pluralize(itemCount, "item")}`;
  const headerLabel = isExpanded && checklist.title ? genericLabel : (checklist.title ?? genericLabel);

  function saveTitle() {
    const trimmed = draftTitle.trim() || undefined;
    if (trimmed !== checklist.title) {
      onTitleUpdate?.(checklist.id, trimmed);
    }
    setIsEditingTitle(false);
  }

  function commitNewItem() {
    const trimmed = itemInput.trim();
    if (trimmed) {
      onAddItem?.(checklist.id, trimmed);
      setItemInput("");
    }
  }

  function handleWrapperBlur(event: React.FocusEvent<HTMLDivElement>) {
    const relatedTarget = event.relatedTarget as Element | null;
    if (!canEdit || wrapperRef.current?.contains(relatedTarget)) return;
    if (isDraft) {
      const trimmed = itemInput.trim();
      if (trimmed) onCommitDraft?.(trimmed);
      else onCancelDraft?.();
    } else if (checklist.items.length === 0 && itemInput.trim() === "") {
      onDelete?.(checklist.id);
    }
  }

  function handleItemKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      const trimmed = itemInput.trim();
      if (isDraft) {
        if (trimmed) onCommitDraft?.(trimmed);
        else onCancelDraft?.();
      } else {
        if (trimmed) commitNewItem();
      }
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (isDraft) onCancelDraft?.();
      else setItemInput("");
    }
  }

  return (
    <div
      id={displayOnly ? undefined : `checklist-${checklist.id}`}
      ref={wrapperRef}
      onBlur={handleWrapperBlur}
      className="group relative"
      style={{ fontSize: "calc(13px * var(--font-scale))", color: "var(--fg-2)" }}
    >
      {/* Header. The grip sits beside the expand button, not inside it, so it never toggles. */}
      {showDragHandle && (
        <span className="absolute left-1 top-0 flex size-11" style={{ color: "var(--fg-3)" }}>
          {dragHandle}
        </span>
      )}
      <button
        className={cn(
          "w-full flex min-h-11 items-center gap-2.5 px-3 py-2.5 text-left",
          showDragHandle && "pl-13",
          !isDraft && canEdit && "pr-12"
        )}
        style={{ background: "none", border: "none", cursor: "pointer" }}
        aria-expanded={isDraft ? undefined : isExpanded}
        onClick={() => {
          if (!isDraft) setIsExpanded((prev) => !prev);
        }}
      >
        <span
          // Keeps the icon on the grip's line when a long title wraps.
          className={cn("flex items-center justify-center shrink-0", showDragHandle && "self-start")}
          style={{
            width: 22,
            height: 22,
            borderRadius: "50%",
            background: "var(--surface-2)",
            color: "var(--fg-3)",
          }}
        >
          <ListChecks size={12} strokeWidth={1.5} />
        </span>
        <span
          className="min-w-0 wrap-anywhere"
          style={{
            flex: 1,
            color: "var(--fg-2)",
            textDecoration: isComplete && !isDraft ? "line-through" : "none",
            display: "flex",
            alignItems: "center",
            gap: 5,
          }}
        >
          {headerLabel}
          {!isDraft && isComplete && (
            <CheckCheck
              size={13}
              strokeWidth={1.5}
              aria-label="Complete"
              style={{
                color: "var(--fg-3)",
                flexShrink: 0,
                animation: justCompleted ? "checklist-complete 0.4s ease-out" : undefined,
              }}
            />
          )}
        </span>
        {!isDraft && !isComplete && itemCount > 0 && (
          <span style={{ fontSize: "calc(11px * var(--font-scale))", color: "var(--fg-4)", flexShrink: 0 }}>
            {checkedCount}/{itemCount}
          </span>
        )}
        <ChevronDown
          size={13}
          strokeWidth={1.5}
          style={{
            color: "var(--fg-4)",
            transform: isExpanded ? "rotate(180deg)" : undefined,
            transition: "transform 0.15s",
            flexShrink: 0,
          }}
        />
      </button>

      {/* Expanded body */}
      {(isExpanded || isDraft) && (
        <div
          className="wrap-anywhere"
          style={{
            // 2.5rem is what the grip adds to the header's left padding (pl-3 to pl-13)
            paddingLeft: showDragHandle ? "calc(37px + 2.5rem)" : 37,
            paddingRight: 8,
            paddingBottom: 8,
          }}
        >
          {/* Title area */}
          {isEditingTitle ? (
            <input
              aria-label="Checklist title"
              className="min-h-11"
              autoFocus
              value={draftTitle}
              maxLength={FIELD_LIMITS.checklistTitle}
              placeholder="Add title..."
              onChange={(event) => setDraftTitle(event.target.value)}
              onBlur={saveTitle}
              onKeyDown={(event) => {
                if (event.key === "Enter") saveTitle();
                if (event.key === "Escape") {
                  setDraftTitle(checklist.title ?? "");
                  setIsEditingTitle(false);
                }
              }}
              style={{
                fontSize: "calc(13px * var(--font-scale))",
                fontWeight: 500,
                color: "var(--fg)",
                background: "transparent",
                border: "none",
                borderBottom: "1px solid var(--accent-brand)",
                outline: "none",
                width: "100%",
                fontFamily: "inherit",
                padding: "1px 0",
                marginBottom: 4,
                display: "block",
              }}
            />
          ) : !canEdit ? (
            checklist.title && (
              <div style={{ fontWeight: 500, color: "var(--fg)", padding: "1px 0", marginBottom: 4 }}>
                {checklist.title}
              </div>
            )
          ) : (
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                setDraftTitle(checklist.title ?? "");
                setIsEditingTitle(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setDraftTitle(checklist.title ?? "");
                  setIsEditingTitle(true);
                }
              }}
              style={{
                fontSize: "calc(13px * var(--font-scale))",
                fontWeight: checklist.title ? 500 : 400,
                color: checklist.title ? "var(--fg)" : "var(--fg-4)",
                cursor: "text",
                minHeight: 44,
                padding: "1px 0",
                marginBottom: 4,
              }}
            >
              {checklist.title ?? "Add title..."}
            </div>
          )}

          {/* Existing items */}
          {checklist.items.map((item) => (
            <ChecklistItemRow
              key={item.id}
              item={item}
              onToggle={onToggleItem}
              onUpdate={onUpdateItem}
              onDelete={onDeleteItem}
            />
          ))}

          {/* Persistent add-item row */}
          {canEdit && (
            <input
              aria-label="New checklist item"
              className="min-h-11"
              autoFocus={!!isDraft}
              value={itemInput}
              maxLength={FIELD_LIMITS.checklistItem}
              placeholder="Add an item…"
              onChange={(event) => setItemInput(event.target.value)}
              onKeyDown={handleItemKeyDown}
              onBlur={!isDraft ? commitNewItem : undefined}
              style={{
                fontSize: "calc(13px * var(--font-scale))",
                color: "var(--fg-2)",
                background: "transparent",
                border: "none",
                outline: "none",
                width: "100%",
                fontFamily: "inherit",
                padding: "2px 0",
              }}
            />
          )}
        </div>
      )}

      {/* Delete is always visible on mobile, revealed on hover or focus on desktop */}
      {canEdit && !isDraft && (
        <div
          className="absolute right-1 top-0 flex items-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity"
          style={{ color: "var(--fg-4)" }}
        >
          <button
            onClick={() => onDelete?.(checklist.id)}
            className="flex size-11 shrink-0 items-center justify-center rounded"
            title="Delete checklist"
            style={{ background: "none", border: "none", cursor: "pointer", color: "var(--fg-4)" }}
          >
            <Trash2 size={IconSize.rowAction} strokeWidth={1.5} />
          </button>
        </div>
      )}
    </div>
  );
}
