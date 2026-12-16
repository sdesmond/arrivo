"use client";

import { useRef, useState } from "react";
import { X, Plus } from "lucide-react";
import { Section } from "@/components/arrivo/form-section";
import { Button } from "@/components/ui/button";
import { addWishlistDestination, deleteWishlistDestination } from "@/lib/api/contract/profile";
import { useApiMutation } from "@/lib/api/use-api-mutation";
import type { WishlistDestination } from "@/data/types";
import { createRandomId } from "@/lib/utils";
import { FIELD_LIMITS } from "@/lib/validation-limits";

interface WishlistSectionProps {
  wishlistDestinations: WishlistDestination[];
}

export function WishlistSection({ wishlistDestinations }: WishlistSectionProps) {
  const [name, setName] = useState("");
  const adding = useApiMutation(addWishlistDestination);
  const removing = useApiMutation(deleteWishlistDestination);
  const isAdding = adding.isPending || removing.isPending;
  // A retry of the same draft reuses its id, so the server sees one row however many times it is sent.
  const draftId = useRef<{ name: string; id: string } | null>(null);

  function handleAdd() {
    const destination = name.trim();
    if (isAdding || !destination) return;
    if (draftId.current?.name !== destination) draftId.current = { name: destination, id: createRandomId() };
    void adding.mutate(
      { params: {}, body: { id: draftId.current.id, name: destination } },
      {
        onSuccess: () => {
          draftId.current = null;
          setName("");
        },
      }
    );
  }

  function handleDelete(id: string) {
    void removing.mutate({ params: { id }, body: {} });
  }

  return (
    <Section title="Destination Wishlist">
      {wishlistDestinations.length > 0 && (
        <div className="flex flex-col gap-2">
          {wishlistDestinations.map((dest) => (
            <div key={dest.id} className="flex items-center gap-2">
              <span style={{ flex: 1, fontSize: "calc(13px * var(--font-scale))", color: "var(--fg)" }}>
                {dest.name}
              </span>
              <Button
                variant="ghost"
                size="icon-lg"
                type="button"
                onClick={() => handleDelete(dest.id)}
                title="Remove"
                aria-label={`Remove ${dest.name}`}
                style={{ color: "var(--fg-4)" }}
              >
                <X size={14} strokeWidth={1.5} />
              </Button>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <input
          type="text"
          placeholder="e.g. Kyoto, Japan"
          value={name}
          maxLength={FIELD_LIMITS.wishlistDestination}
          readOnly={isAdding}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") handleAdd();
          }}
          className="flex-1 rounded-[6px] px-2.5 py-1.5 outline-none transition-colors"
          style={{
            background: "var(--surface-2)",
            color: "var(--fg)",
            border: "1px solid var(--line)",
            fontSize: "calc(13px * var(--font-scale))",
          }}
        />
        <Button size="sm" onClick={handleAdd} disabled={isAdding || !name.trim()}>
          <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
          Add
        </Button>
      </div>
    </Section>
  );
}
