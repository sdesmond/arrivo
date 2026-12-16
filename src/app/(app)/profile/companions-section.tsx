"use client";

import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Section } from "@/components/arrivo/form-section";
import { Button } from "@/components/ui/button";
import { addCompanion } from "@/lib/api/contract/profile";
import { useApiMutation } from "@/lib/api/use-api-mutation";
import { createRandomId } from "@/lib/utils";
import { CompanionRow } from "./companion-row";
import type { Companion } from "@/data/types";
import { FIELD_LIMITS, overLimitMessage } from "@/lib/validation-limits";

export interface CompanionsSectionProps {
  companions: Companion[];
}

const INPUT_STYLE: React.CSSProperties = {
  background: "var(--surface-2)",
  color: "var(--fg)",
  border: "1px solid var(--line)",
  fontSize: "calc(13px * var(--font-scale))",
};

export function CompanionsSection({ companions }: CompanionsSectionProps) {
  const [name, setName] = useState("");
  const adding = useApiMutation(addCompanion);
  const draftId = useRef<{ name: string; id: string } | null>(null);

  const nameError =
    name.trim().length > FIELD_LIMITS.companionName
      ? overLimitMessage("Companion name", FIELD_LIMITS.companionName)
      : null;

  function handleAdd() {
    const trimmed = name.trim();
    if (!trimmed || nameError || adding.isPending) return;
    if (draftId.current?.name !== trimmed) draftId.current = { name: trimmed, id: createRandomId() };
    void adding.mutate(
      { params: {}, body: { id: draftId.current.id, name: trimmed } },
      {
        onSuccess: () => {
          draftId.current = null;
          setName("");
        },
      }
    );
  }

  return (
    <Section>
      {companions.length === 0 ? (
        <p style={{ fontSize: "calc(13px * var(--font-scale))", color: "var(--fg-3)" }}>No companions saved yet.</p>
      ) : (
        <div className="flex flex-col">
          {companions.map((companion) => (
            <CompanionRow key={companion.id} companion={companion} />
          ))}
        </div>
      )}

      <div className="flex gap-2 pt-2">
        <div className="flex-1">
          <label htmlFor="companion-name" className="sr-only">
            Companion name
          </label>
          <input
            id="companion-name"
            type="text"
            placeholder="Name"
            value={name}
            readOnly={adding.isPending}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") handleAdd();
            }}
            aria-describedby={nameError ? "companion-name-error" : "companion-name-hint"}
            aria-invalid={!!nameError || undefined}
            className="h-11 w-full rounded-md px-2.5 py-1.5 outline-none transition-colors"
            style={INPUT_STYLE}
          />
          {nameError ? (
            <p
              id="companion-name-error"
              role="status"
              aria-live="polite"
              style={{ fontSize: "calc(11px * var(--font-scale))", color: "var(--destructive)", marginTop: 4 }}
            >
              {nameError}
            </p>
          ) : (
            <span id="companion-name-hint" className="sr-only">
              Enter a name to add a companion
            </span>
          )}
        </div>
        <Button size="sm" onClick={handleAdd} disabled={adding.isPending || !name.trim() || !!nameError}>
          <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
          Add
        </Button>
      </div>
    </Section>
  );
}
