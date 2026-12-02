"use client";

import { useState, useRef, useEffect } from "react";
import { ChevronDown, ChevronUp, X, Copy } from "lucide-react";
import { Field } from "@/components/arrivo/form-section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { updateCompanion, deleteCompanion } from "@/lib/api/contract/profile";
import { useApiMutation } from "@/lib/api/use-api-mutation";
import type { Companion } from "@/data/types";
import { copyToClipboard } from "@/lib/clipboard";
import { FIELD_LIMITS, MAX_COMPANION_AGE, overLimitMessage } from "@/lib/validation-limits";

export interface CompanionRowProps {
  companion: Companion;
}

export function CompanionRow({ companion }: CompanionRowProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const updating = useApiMutation(updateCompanion);
  const removing = useApiMutation(deleteCompanion);
  const isPending = updating.isPending || removing.isPending;
  const [startingValues, setStartingValues] = useState(companion);

  const [name, setName] = useState(companion.name);
  const [age, setAge] = useState(companion.age?.toString() ?? "");
  const [passportNumber, setPassportNumber] = useState(companion.passportNumber ?? "");
  const [passportExpiry, setPassportExpiry] = useState<string | undefined>(companion.passportExpiry ?? undefined);
  const [passportNationality, setPassportNationality] = useState(companion.passportNationality ?? "");
  const [knownTravelerNumber, setKnownTravelerNumber] = useState(companion.knownTravelerNumber ?? "");
  const [username, setUsername] = useState(companion.username ?? "");

  const editButtonRef = useRef<HTMLButtonElement>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isExpanded) {
      firstFieldRef.current?.focus();
    }
  }, [isExpanded]);

  function handleExpand() {
    if (isPending) return;
    setStartingValues(companion);
    setName(companion.name);
    setAge(companion.age?.toString() ?? "");
    setPassportNumber(companion.passportNumber ?? "");
    setPassportExpiry(companion.passportExpiry);
    setPassportNationality(companion.passportNationality ?? "");
    setKnownTravelerNumber(companion.knownTravelerNumber ?? "");
    setUsername(companion.username ?? "");
    setIsExpanded(true);
  }

  function handleCollapse() {
    setIsExpanded(false);
    editButtonRef.current?.focus();
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      handleCollapse();
    }
  }

  const parsedAge = age === "" ? null : Number(age);
  const patch = {
    ...(name.trim() !== startingValues.name.trim() && { name: name.trim() }),
    ...(parsedAge !== (startingValues.age ?? null) && { age: parsedAge }),
    ...(passportNumber.trim() !== (startingValues.passportNumber?.trim() ?? "") && {
      passportNumber: passportNumber.trim() || null,
    }),
    ...(passportExpiry !== startingValues.passportExpiry && { passportExpiry: passportExpiry ?? null }),
    ...(passportNationality.trim() !== (startingValues.passportNationality?.trim() ?? "") && {
      passportNationality: passportNationality.trim() || null,
    }),
    ...(knownTravelerNumber.trim() !== (startingValues.knownTravelerNumber?.trim() ?? "") && {
      knownTravelerNumber: knownTravelerNumber.trim() || null,
    }),
    ...(username.trim() !== (startingValues.username?.trim() ?? "") && { username: username.trim() || null }),
  };
  const nameError =
    patch.name === ""
      ? "Companion name is required."
      : patch.name !== undefined && patch.name.length > FIELD_LIMITS.companionName
        ? overLimitMessage("Companion name", FIELD_LIMITS.companionName)
        : null;
  const ageError =
    patch.age != null && (!Number.isInteger(patch.age) || patch.age < 0 || patch.age > MAX_COMPANION_AGE)
      ? `Age must be between 0 and ${MAX_COMPANION_AGE}.`
      : null;
  const passportNumberError =
    patch.passportNumber && patch.passportNumber.length > FIELD_LIMITS.passportNumber
      ? overLimitMessage("Passport number", FIELD_LIMITS.passportNumber)
      : null;
  const passportNationalityError =
    patch.passportNationality && patch.passportNationality.length > FIELD_LIMITS.passportNationality
      ? overLimitMessage("Nationality", FIELD_LIMITS.passportNationality)
      : null;
  const ktnError =
    patch.knownTravelerNumber && patch.knownTravelerNumber.length > FIELD_LIMITS.knownTravelerNumber
      ? overLimitMessage("Known traveler number", FIELD_LIMITS.knownTravelerNumber)
      : null;
  const hasError = !!(nameError || ageError || passportNumberError || passportNationalityError || ktnError);
  const isDirty = Object.keys(patch).length > 0;

  function handleSave() {
    void updating.mutate({ params: { id: companion.id }, body: patch }, { onSuccess: handleCollapse });
  }

  function handleDelete() {
    void removing.mutate({ params: { id: companion.id }, body: {} });
  }

  return (
    <div
      style={{ borderBottom: "1px solid var(--line)", paddingBottom: 8 }}
      onKeyDown={isExpanded ? handleKeyDown : undefined}
    >
      <div className="flex items-center gap-2 py-2">
        <span style={{ flex: 1, fontSize: "calc(13px * var(--font-scale))", fontWeight: 500, color: "var(--fg)" }}>
          {companion.name}
          {companion.age != null && (
            <span style={{ fontSize: "calc(12px * var(--font-scale))", color: "var(--fg-3)", marginLeft: 6 }}>
              ({companion.age})
            </span>
          )}
        </span>
        <Button
          variant="ghost"
          size="icon-lg"
          ref={editButtonRef}
          type="button"
          onClick={isExpanded ? handleCollapse : handleExpand}
          aria-label={isExpanded ? `Collapse ${companion.name}` : `Edit ${companion.name}`}
          title={isExpanded ? `Collapse ${companion.name}` : `Edit ${companion.name}`}
          aria-expanded={isExpanded}
          style={{ color: "var(--fg-4)" }}
        >
          {isExpanded ? <ChevronUp size={14} strokeWidth={1.5} /> : <ChevronDown size={14} strokeWidth={1.5} />}
        </Button>
        <Button
          variant="ghost"
          size="icon-lg"
          type="button"
          onClick={handleDelete}
          disabled={isPending}
          aria-label={`Remove ${companion.name}`}
          title={`Remove ${companion.name}`}
          style={{ color: "var(--fg-4)" }}
        >
          <X size={14} strokeWidth={1.5} />
        </Button>
      </div>

      {isExpanded && (
        <fieldset disabled={isPending} className="min-w-0 pb-3 flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Name" htmlFor={`companion-name-${companion.id}`} error={nameError ?? undefined}>
              <Input
                ref={firstFieldRef}
                id={`companion-name-${companion.id}`}
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="off"
                aria-invalid={!!nameError || undefined}
                aria-describedby={nameError ? `companion-name-${companion.id}-error` : undefined}
              />
            </Field>

            <Field label="Age" htmlFor={`companion-age-${companion.id}`} error={ageError ?? undefined}>
              <Input
                id={`companion-age-${companion.id}`}
                type="number"
                min={0}
                max={MAX_COMPANION_AGE}
                value={age}
                onChange={(event) => setAge(event.target.value)}
                aria-invalid={!!ageError || undefined}
                aria-describedby={ageError ? `companion-age-${companion.id}-error` : undefined}
              />
            </Field>

            <Field
              label="Passport number"
              htmlFor={`companion-passport-${companion.id}`}
              error={passportNumberError ?? undefined}
            >
              <div className="flex items-center gap-2">
                <Input
                  className="min-w-0 flex-1"
                  id={`companion-passport-${companion.id}`}
                  type="text"
                  value={passportNumber}
                  onChange={(event) => setPassportNumber(event.target.value)}
                  placeholder="e.g. A12345678"
                  autoComplete="off"
                  aria-invalid={!!passportNumberError || undefined}
                  aria-describedby={passportNumberError ? `companion-passport-${companion.id}-error` : undefined}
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

            <Field label="Passport expiry">
              <DatePicker
                value={passportExpiry}
                onChange={(value) => setPassportExpiry(value)}
                placeholder="Passport expiry"
                disabled={isPending}
              />
            </Field>

            <Field
              label="Nationality"
              htmlFor={`companion-nationality-${companion.id}`}
              error={passportNationalityError ?? undefined}
            >
              <Input
                id={`companion-nationality-${companion.id}`}
                type="text"
                value={passportNationality}
                onChange={(event) => setPassportNationality(event.target.value)}
                placeholder="e.g. American"
                aria-invalid={!!passportNationalityError || undefined}
                aria-describedby={passportNationalityError ? `companion-nationality-${companion.id}-error` : undefined}
              />
            </Field>

            <Field
              label="Known traveler number (TSA PreCheck / Global Entry)"
              htmlFor={`companion-ktn-${companion.id}`}
              error={ktnError ?? undefined}
            >
              <div className="flex items-center gap-2">
                <Input
                  className="min-w-0 flex-1"
                  id={`companion-ktn-${companion.id}`}
                  type="text"
                  value={knownTravelerNumber}
                  onChange={(event) => setKnownTravelerNumber(event.target.value)}
                  placeholder="e.g. 123456789"
                  autoComplete="off"
                  aria-invalid={!!ktnError || undefined}
                  aria-describedby={ktnError ? `companion-ktn-${companion.id}-error` : undefined}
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
          </div>

          <Field label="Username (optional)" htmlFor={`companion-username-${companion.id}`}>
            <Input
              id={`companion-username-${companion.id}`}
              type="text"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="@username"
              autoComplete="off"
            />
            <span
              style={{
                fontSize: "calc(11px * var(--font-scale))",
                color: "var(--fg-4)",
                marginTop: 3,
                display: "block",
              }}
            >
              Used for future trip sharing
            </span>
          </Field>

          <div className="flex items-center justify-end gap-3">
            <Button size="sm" variant="ghost" onClick={handleCollapse} disabled={isPending}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSave}
              loading={updating.isPending}
              disabled={isPending || !isDirty || hasError}
            >
              Save
            </Button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
