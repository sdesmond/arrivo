"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { isHttpUrl, MAX_URL_LENGTH } from "@/lib/url-policy";

export interface CoverImagePickerUrlProps {
  onImageSelected: (url: string) => void;
  onClose: () => void;
}

export function CoverImagePickerUrl({ onImageSelected, onClose }: CoverImagePickerUrlProps) {
  const [urlInput, setUrlInput] = useState("");

  function handleApplyUrl() {
    const url = urlInput.trim();
    if (!isHttpUrl(url)) {
      toast.error("Please enter a valid URL.");
      return;
    }

    onImageSelected(url);
    onClose();
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "8px 0" }}>
      <label htmlFor="cover-url-input" className="sr-only">
        Image URL
      </label>
      <input
        id="cover-url-input"
        type="url"
        placeholder="https://..."
        value={urlInput}
        maxLength={MAX_URL_LENGTH}
        onChange={(event) => setUrlInput(event.target.value)}
        style={{
          border: "1px solid var(--line)",
          borderRadius: 6,
          padding: "8px 12px",
          width: "100%",
          fontSize: "var(--fs-14)",
          background: "var(--surface)",
          color: "var(--fg)",
        }}
      />
      <Button type="button" onClick={handleApplyUrl} disabled={!urlInput.trim()}>
        Apply
      </Button>
    </div>
  );
}
