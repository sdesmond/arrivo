"use client";

import { useRef, useState } from "react";
import type { z } from "zod";
import { Copy } from "lucide-react";
import { Section, Field } from "@/components/arrivo/form-section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { updateProfile } from "@/lib/api/contract/profile";
import { useApiMutation } from "@/lib/api/use-api-mutation";
import type { UserProfile } from "@/data/types";
import { copyToClipboard } from "@/lib/clipboard";
import { FIELD_LIMITS, overLimitMessage } from "@/lib/validation-limits";

interface PassportSectionProps {
  user: UserProfile;
  onDirtyChange?: (dirty: boolean) => void;
}

interface PassportDraft {
  passportNumber: string;
  passportExpiry: string | undefined;
  passportNationality: string;
  knownTravelerNumber: string;
}

type ProfilePatch = z.input<typeof updateProfile.body>;

function savedPassport(user: UserProfile): PassportDraft {
  return {
    passportNumber: user.passportNumber ?? "",
    passportExpiry: user.passportExpiry ?? undefined,
    passportNationality: user.passportNationality ?? "",
    knownTravelerNumber: user.knownTravelerNumber ?? "",
  };
}

/** Only the fields that differ from what is saved, so a save never overwrites a field changed elsewhere. */
function buildPassportPatch(saved: PassportDraft, draft: PassportDraft): ProfilePatch {
  const patch: ProfilePatch = {};
  if (draft.passportNumber !== saved.passportNumber) patch.passportNumber = draft.passportNumber || null;
  if (draft.passportExpiry !== saved.passportExpiry) patch.passportExpiry = draft.passportExpiry ?? null;
  if (draft.passportNationality !== saved.passportNationality)
    patch.passportNationality = draft.passportNationality || null;
  if (draft.knownTravelerNumber !== saved.knownTravelerNumber)
    patch.knownTravelerNumber = draft.knownTravelerNumber || null;
  return patch;
}

export function PassportSection({ user, onDirtyChange }: PassportSectionProps) {
  const [confirmed, setConfirmed] = useState<{ user: UserProfile; draft: PassportDraft }>();
  const saved = confirmed?.user === user ? confirmed.draft : savedPassport(user);
  const [draft, setDraft] = useState(saved);
  // Edits typed while a save is in flight must still count against what that save wrote.
  const latestDraft = useRef(draft);
  const { mutate: saveProfile, isPending } = useApiMutation(updateProfile);
  const { passportNumber, passportExpiry, passportNationality, knownTravelerNumber } = draft;
  const patch = buildPassportPatch(saved, draft);

  function updateDraft(changes: Partial<PassportDraft>) {
    const next = { ...latestDraft.current, ...changes };
    if (Object.keys(buildPassportPatch(latestDraft.current, next)).length === 0) return;
    latestDraft.current = next;
    setDraft(next);
    onDirtyChange?.(Object.keys(buildPassportPatch(saved, next)).length > 0);
  }

  const passportNumberError =
    passportNumber.length > FIELD_LIMITS.passportNumber
      ? overLimitMessage("Passport number", FIELD_LIMITS.passportNumber)
      : null;
  const nationalityError =
    passportNationality.length > FIELD_LIMITS.passportNationality
      ? overLimitMessage("Nationality", FIELD_LIMITS.passportNationality)
      : null;
  const ktnError =
    knownTravelerNumber.length > FIELD_LIMITS.knownTravelerNumber
      ? overLimitMessage("Known traveler number", FIELD_LIMITS.knownTravelerNumber)
      : null;
  const hasError = !!(passportNumberError || nationalityError || ktnError);

  function handleSave() {
    const sent = draft;
    void saveProfile(
      { params: {}, body: patch },
      {
        onSuccess: () => {
          setConfirmed({ user, draft: sent });
          onDirtyChange?.(Object.keys(buildPassportPatch(sent, latestDraft.current)).length > 0);
        },
      }
    );
  }

  const isDirty = Object.keys(patch).length > 0;

  return (
    <Section title="Passport & Travel Documents">
      <Field label="Passport number" htmlFor="passport-number" error={passportNumberError ?? undefined}>
        <div className="flex items-center gap-2">
          <Input
            className="min-w-0 flex-1"
            id="passport-number"
            type="text"
            value={passportNumber}
            onChange={(event) => updateDraft({ passportNumber: event.target.value })}
            placeholder="e.g. A12345678"
            autoComplete="off"
            aria-invalid={!!passportNumberError || undefined}
            aria-describedby={passportNumberError ? "passport-number-error" : undefined}
          />
          {passportNumber.trim() && (
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              title="Copy passport number"
              aria-label="Copy passport number"
              onClick={() => {
                void copyToClipboard(passportNumber, "Could not copy passport number.");
              }}
            >
              <Copy strokeWidth={1.5} aria-hidden="true" />
            </Button>
          )}
        </div>
      </Field>

      <Field label="Expiry date">
        <DatePicker
          value={passportExpiry}
          onChange={(value) => updateDraft({ passportExpiry: value })}
          placeholder="Expiry date"
        />
      </Field>

      <Field label="Nationality" htmlFor="passport-nationality" error={nationalityError ?? undefined}>
        <Input
          id="passport-nationality"
          type="text"
          value={passportNationality}
          onChange={(event) => updateDraft({ passportNationality: event.target.value })}
          placeholder="e.g. American"
          aria-invalid={!!nationalityError || undefined}
          aria-describedby={nationalityError ? "passport-nationality-error" : undefined}
        />
      </Field>

      <Field label="Known traveler number (TSA PreCheck / Global Entry)" htmlFor="ktn" error={ktnError ?? undefined}>
        <div className="flex items-center gap-2">
          <Input
            className="min-w-0 flex-1"
            id="ktn"
            type="text"
            value={knownTravelerNumber}
            onChange={(event) => updateDraft({ knownTravelerNumber: event.target.value })}
            placeholder="e.g. 123456789"
            autoComplete="off"
            aria-invalid={!!ktnError || undefined}
            aria-describedby={ktnError ? "ktn-error" : undefined}
          />
          {knownTravelerNumber.trim() && (
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              title="Copy known traveler number"
              aria-label="Copy known traveler number"
              onClick={() => {
                void copyToClipboard(knownTravelerNumber, "Could not copy known traveler number.");
              }}
            >
              <Copy strokeWidth={1.5} aria-hidden="true" />
            </Button>
          )}
        </div>
      </Field>

      <div className="flex items-center justify-end gap-3">
        <Button size="sm" onClick={handleSave} loading={isPending} disabled={!isDirty || hasError}>
          Save
        </Button>
      </div>
    </Section>
  );
}
