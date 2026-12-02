"use client";

import { useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Camera, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { ProfileAvatar } from "@/components/arrivo/profile-avatar";
import { Button } from "@/components/ui/button";
import { removeAvatar, uploadAvatar } from "@/lib/api/contract/profile";
import { useApiMutation } from "@/lib/api/use-api-mutation";
import {
  assertValidAvatarUpload,
  AVATAR_UPLOAD_ACCEPT,
  AVATAR_UPLOAD_HINT,
  AVATAR_UPLOAD_REJECTED_MESSAGE,
} from "@/lib/upload-policy";

// Diameter of the profile photo, in px.
const PHOTO_SIZE = 144;

interface ProfilePhotoEditorProps {
  initialImage: string | null;
  initials: string;
}

export function ProfilePhotoEditor({ initialImage, initials }: ProfilePhotoEditorProps) {
  const [image, setImage] = useState<string | null>(initialImage);
  const [photoOperation, setPhotoOperation] = useState<"upload" | "remove" | null>(null);
  const { mutate: sendAvatar } = useApiMutation(uploadAvatar);
  const { mutate: deleteAvatar } = useApiMutation(removeAvatar);
  const isPhotoPending = photoOperation !== null;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadButtonRef = useRef<HTMLButtonElement>(null);

  function handleChoosePhoto() {
    if (isPhotoPending) return;
    fileInputRef.current?.click();
  }

  function handlePhotoSelected(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    // Reset so choosing the same file again still fires a change event.
    input.value = "";
    if (!file || isPhotoPending) return;

    try {
      assertValidAvatarUpload(file);
    } catch {
      toast.error(AVATAR_UPLOAD_REJECTED_MESSAGE);
      return;
    }

    setPhotoOperation("upload");
    // The hook toasts the server's message and refreshes the page, so the sidebar avatar follows.
    void sendAvatar(
      { params: {}, body: {}, file },
      {
        onSuccess: (result) => setImage(result.image),
        onSettled: () => setPhotoOperation(null),
      }
    );
  }

  function handleRemovePhoto() {
    if (isPhotoPending) return;
    setPhotoOperation("remove");
    void deleteAvatar(
      { params: {}, body: {} },
      {
        onSuccess: (result) => {
          setImage(result.image);
          // The Remove button is about to unmount; keep keyboard focus inside the section.
          uploadButtonRef.current?.focus();
        },
        onSettled: () => setPhotoOperation(null),
      }
    );
  }

  return (
    <div className="flex flex-col items-center gap-2 mb-1" style={{ width: PHOTO_SIZE }}>
      <div className="relative shrink-0" style={{ width: PHOTO_SIZE, height: PHOTO_SIZE }}>
        <ProfileAvatar
          image={image}
          initials={initials}
          size={PHOTO_SIZE}
          tint={{ bg: "var(--surface-2)", color: "var(--fg)" }}
          fontSize="calc(52px * var(--font-scale))"
        />
        <button
          ref={uploadButtonRef}
          type="button"
          // aria-disabled, not disabled, so keyboard focus stays on the control while a photo is uploading.
          aria-disabled={isPhotoPending || undefined}
          aria-describedby="profile-photo-hint"
          onClick={handleChoosePhoto}
          className="peer absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-full opacity-0 outline-none transition-opacity hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 aria-disabled:opacity-100"
          style={{
            background: "color-mix(in oklab, var(--fg) 55%, transparent)",
            color: "var(--bg)",
            fontFamily: "var(--font-body, ui-sans-serif)",
            fontSize: "calc(13px * var(--font-scale))",
            fontWeight: 500,
          }}
        >
          {photoOperation === "upload" ? (
            <LoaderCircle
              size={26}
              strokeWidth={1.5}
              aria-hidden="true"
              className="animate-spin motion-reduce:animate-none"
            />
          ) : (
            <Camera size={26} strokeWidth={1.5} aria-hidden="true" />
          )}
          {image ? "Replace photo" : "Upload photo"}
        </button>
        {/* Resting affordance for touch and keyboard-free use; the hover overlay replaces it. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute flex items-center justify-center rounded-full transition-opacity peer-hover:opacity-0 peer-focus-visible:opacity-0 peer-aria-disabled:opacity-0"
          style={{
            right: 4,
            bottom: 4,
            width: 34,
            height: 34,
            background: "var(--surface)",
            color: "var(--fg-2)",
            border: "1px solid var(--line)",
          }}
        >
          <Camera size={18} strokeWidth={1.5} />
        </span>
      </div>
      <div className="flex flex-col items-center gap-0.5 text-center">
        {image ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-11"
            loading={photoOperation === "remove"}
            disabled={isPhotoPending}
            focusableWhenDisabled
            onClick={handleRemovePhoto}
          >
            Remove photo
          </Button>
        ) : null}
        <div
          className="whitespace-nowrap"
          id="profile-photo-hint"
          style={{ fontSize: "calc(12px * var(--font-scale))", color: "var(--fg-3)", lineHeight: 1.4 }}
        >
          {AVATAR_UPLOAD_HINT}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept={AVATAR_UPLOAD_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={handlePhotoSelected}
        />
      </div>
    </div>
  );
}
