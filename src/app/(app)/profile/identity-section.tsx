"use client";

import { useState } from "react";
import { Section, Field } from "@/components/arrivo/form-section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { ApiClientError } from "@/lib/api/client";
import { updateProfile } from "@/lib/api/contract/profile";
import { useApiMutation } from "@/lib/api/use-api-mutation";
import type { UserProfile } from "@/data/types";
import { normalizeUsername, validateUsername } from "@/lib/username";
import { FIELD_LIMITS, overLimitMessage } from "@/lib/validation-limits";
import { ProfilePhotoEditor } from "./profile-photo-editor";

interface ProfileIdentitySectionProps {
  user: UserProfile;
  onDirtyChange?: (dirty: boolean) => void;
}

function getInitials(user: UserProfile): string {
  const trimmedName = user.name?.trim();
  if (trimmedName) {
    const parts = trimmedName.split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    return parts[0][0].toUpperCase();
  }
  return user.username[0].toUpperCase();
}

export function ProfileIdentitySection({ user, onDirtyChange }: ProfileIdentitySectionProps) {
  const [name, setName] = useState(user.name ?? "");
  const [username, setUsername] = useState(user.username);
  const { mutate: saveProfile, isPending } = useApiMutation(updateProfile);
  const initials = getInitials({ ...user, name: name || null });

  const isNameDirty = name !== (user.name ?? "");
  const isUsernameDirty = normalizeUsername(username) !== user.username;

  function handleNameChange(next: string) {
    if (next === name) return;
    setName(next);
    onDirtyChange?.(next !== (user.name ?? "") || isUsernameDirty);
  }

  function handleUsernameChange(next: string) {
    if (next === username) return;
    setUsername(next);
    onDirtyChange?.(isNameDirty || normalizeUsername(next) !== user.username);
  }

  const nameError = name.length > FIELD_LIMITS.profileName ? overLimitMessage("Name", FIELD_LIMITS.profileName) : null;
  const usernameError = validateUsername(username);

  function handleSave() {
    void saveProfile(
      { params: {}, body: { name, ...(isUsernameDirty ? { username } : {}) } },
      {
        expectedCodes: ["conflict"],
        onSuccess: () => onDirtyChange?.(false),
        onError: (error) => {
          if (error instanceof ApiClientError && error.code === "conflict") toast.error(error.message);
        },
      }
    );
  }

  const isDirty = isNameDirty || isUsernameDirty;

  return (
    <Section>
      <ProfilePhotoEditor initialImage={user.image ?? null} initials={initials} />

      <Field label="Name" htmlFor="profile-name" error={nameError ?? undefined}>
        <Input
          id="profile-name"
          type="text"
          value={name}
          onChange={(event) => handleNameChange(event.target.value)}
          placeholder="Your name"
          aria-invalid={!!nameError || undefined}
          aria-describedby={nameError ? "profile-name-error" : undefined}
        />
      </Field>

      <Field label="Username" htmlFor="profile-username" error={usernameError ?? undefined}>
        <Input
          id="profile-username"
          type="text"
          value={username}
          onChange={(event) => handleUsernameChange(event.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={!!usernameError || undefined}
          aria-describedby={usernameError ? "profile-username-error" : undefined}
        />
      </Field>

      <div className="flex items-center justify-end gap-3">
        <Button
          size="sm"
          onClick={handleSave}
          loading={isPending}
          disabled={!isDirty || !!nameError || !!usernameError}
        >
          Save
        </Button>
      </div>
    </Section>
  );
}
