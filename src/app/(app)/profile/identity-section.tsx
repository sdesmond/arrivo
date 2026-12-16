"use client";

import { useRef, useState } from "react";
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

interface IdentityValues {
  name: string;
  username: string;
}

function savedIdentity(user: UserProfile): IdentityValues {
  return { name: user.name ?? "", username: user.username };
}

/** Surrounding spaces are not an edit: the server trims the name, and the username compares normalized. */
function identityDirty(saved: IdentityValues, draft: IdentityValues): boolean {
  return draft.name.trim() !== saved.name || normalizeUsername(draft.username) !== saved.username;
}

export function ProfileIdentitySection({ user, onDirtyChange }: ProfileIdentitySectionProps) {
  const [name, setName] = useState(user.name ?? "");
  const [username, setUsername] = useState(user.username);
  // What the last save wrote, until the page hands this section a refreshed user.
  const [confirmed, setConfirmed] = useState<{ user: UserProfile; values: IdentityValues }>();
  const saved = confirmed?.user === user ? confirmed.values : savedIdentity(user);
  // Edits typed while a save is in flight must still count against what that save wrote.
  const latest = useRef<IdentityValues>({ name, username });
  const { mutate: saveProfile, isPending } = useApiMutation(updateProfile);
  const initials = getInitials({ ...user, name: name || null });

  const isNameDirty = name.trim() !== saved.name;
  const isUsernameDirty = normalizeUsername(username) !== saved.username;

  function handleNameChange(next: string) {
    if (next === name) return;
    setName(next);
    latest.current = { ...latest.current, name: next };
    onDirtyChange?.(identityDirty(saved, latest.current));
  }

  function handleUsernameChange(next: string) {
    if (next === username) return;
    setUsername(next);
    latest.current = { ...latest.current, username: next };
    onDirtyChange?.(identityDirty(saved, latest.current));
  }

  const nameError = name.length > FIELD_LIMITS.profileName ? overLimitMessage("Name", FIELD_LIMITS.profileName) : null;
  const usernameError = validateUsername(username);

  function handleSave() {
    const sentName = name.trim();
    const sentUsername = isUsernameDirty ? username : undefined;
    void saveProfile(
      { params: {}, body: { name: sentName, ...(sentUsername === undefined ? {} : { username: sentUsername }) } },
      {
        expectedCodes: ["conflict"],
        onSuccess: () => {
          const values = { name: sentName, username: sentUsername ? normalizeUsername(sentUsername) : saved.username };
          setConfirmed({ user, values });
          onDirtyChange?.(identityDirty(values, latest.current));
        },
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
