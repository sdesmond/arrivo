"use client";

import { useRef, useState } from "react";
import { CurrencyPicker } from "@/components/arrivo/currency-picker";
import { Section, Field } from "@/components/arrivo/form-section";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listSupportedCurrencies } from "@/lib/currencies";
import { updateProfile } from "@/lib/api/contract/profile";
import { useApiMutation } from "@/lib/api/use-api-mutation";
import type { z } from "zod";
import { Car, Footprints, TrainFront } from "lucide-react";
import { CoverType, TransitMode } from "@/data/types";
import type { UserProfile } from "@/data/types";

const THRESHOLD_OPTIONS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
const THRESHOLD_FIELDS = [
  { key: "warningThreshold", id: "pref-warning", label: "Warning %", options: THRESHOLD_OPTIONS.slice(0, -1) },
  { key: "dangerThreshold", id: "pref-danger", label: "Danger %", options: THRESHOLD_OPTIONS },
] as const;
const METERS_PER_FOOT = 0.3048;
const IMPERIAL_WALK_THRESHOLDS = [200, 400, 800, 1600].map((feet) => ({
  label: `${feet} ft`,
  meters: Math.round(feet * METERS_PER_FOOT),
}));
const METRIC_WALK_THRESHOLDS = [100, 200, 500, 1000].map((meters) => ({
  label: `${meters} m`,
  meters,
}));

const TRANSIT_MODE_OPTIONS = [
  { value: TransitMode.Walk, label: "Walk", Icon: Footprints },
  { value: TransitMode.Drive, label: "Drive", Icon: Car },
  { value: TransitMode.Transit, label: "Transit", Icon: TrainFront },
] as const;
const DATE_FORMAT_OPTIONS = [
  { value: "MM/DD/YYYY", label: "Month/Day" },
  { value: "DD/MM/YYYY", label: "Day/Month" },
] as const;
const COVER_TYPE_OPTIONS = [
  { value: CoverType.Photo, label: "Photo" },
  { value: CoverType.Map, label: "Map" },
  { value: CoverType.Graphic, label: "Graphic" },
] as const;
const CURRENCY_OPTIONS = listSupportedCurrencies();

interface ProfilePreferencesSectionProps {
  user: UserProfile;
  onDirtyChange?: (dirty: boolean) => void;
}

type ProfilePatch = z.input<typeof updateProfile.body>;
type PreferenceDraft = ReturnType<typeof savedPreferences>;

function savedPreferences(user: UserProfile) {
  return {
    dateFormat: user.dateFormat ?? "MM/DD/YYYY",
    currency: user.currency ?? "USD",
    distanceUnit: user.distanceUnit ?? "imperial",
    transitMode: user.transitMode ?? TransitMode.Drive,
    walkThresholdMeters: user.walkThresholdMeters ?? null,
    defaultCoverType: user.defaultCoverType ?? CoverType.Photo,
    warningThreshold: user.warningThreshold ?? 80,
    dangerThreshold: user.dangerThreshold ?? 90,
  };
}

function buildPreferencePatch(saved: PreferenceDraft, draft: PreferenceDraft): ProfilePatch {
  const patch: ProfilePatch = {};
  if (draft.dateFormat !== saved.dateFormat) patch.dateFormat = draft.dateFormat as ProfilePatch["dateFormat"];
  if (draft.currency !== saved.currency) patch.currency = draft.currency;
  if (draft.distanceUnit !== saved.distanceUnit)
    patch.distanceUnit = draft.distanceUnit as ProfilePatch["distanceUnit"];
  if (draft.transitMode !== saved.transitMode) patch.transitMode = draft.transitMode;
  if (draft.walkThresholdMeters !== saved.walkThresholdMeters) patch.walkThresholdMeters = draft.walkThresholdMeters;
  if (draft.defaultCoverType !== saved.defaultCoverType) patch.defaultCoverType = draft.defaultCoverType;
  if (draft.warningThreshold !== saved.warningThreshold || draft.dangerThreshold !== saved.dangerThreshold) {
    patch.warningThreshold = draft.warningThreshold;
    patch.dangerThreshold = draft.dangerThreshold;
  }
  return patch;
}

export function ProfilePreferencesSection({ user, onDirtyChange }: ProfilePreferencesSectionProps) {
  const [confirmed, setConfirmed] = useState<{ user: UserProfile; draft: PreferenceDraft }>();
  const saved = confirmed?.user === user ? confirmed.draft : savedPreferences(user);
  const [draft, setDraft] = useState(saved);
  const latestDraft = useRef(draft);
  const { mutate: saveProfile, isPending } = useApiMutation(updateProfile);
  const { distanceUnit, walkThresholdMeters, warningThreshold, dangerThreshold } = draft;
  const patch = buildPreferencePatch(saved, draft);

  function updateDraft(changes: Partial<PreferenceDraft>) {
    const next = { ...latestDraft.current, ...changes };
    if (Object.keys(buildPreferencePatch(latestDraft.current, next)).length === 0) return;
    latestDraft.current = next;
    setDraft(next);
    onDirtyChange?.(Object.keys(buildPreferencePatch(saved, next)).length > 0);
  }

  function handleThresholdChange(key: (typeof THRESHOLD_FIELDS)[number]["key"], next: number) {
    if (key === "dangerThreshold") return updateDraft({ dangerThreshold: next });
    if (next === warningThreshold) return;
    updateDraft({
      warningThreshold: next,
      dangerThreshold: dangerThreshold <= next ? Math.min(next + 10, 100) : dangerThreshold,
    });
  }

  function handleSave() {
    void saveProfile({ params: {}, body: patch }, { onSuccess: confirmSave });
  }

  function confirmSave() {
    setConfirmed({ user, draft });
    onDirtyChange?.(Object.keys(buildPreferencePatch(draft, latestDraft.current)).length > 0);
  }

  const walkThresholdOptions = distanceUnit === "imperial" ? IMPERIAL_WALK_THRESHOLDS : METRIC_WALK_THRESHOLDS;
  const selectedWalkThreshold = walkThresholdOptions.find((option) => option.meters === walkThresholdMeters);
  const meters = walkThresholdMeters ?? 0;
  const customWalkThresholdLabel =
    distanceUnit === "imperial" ? `${Math.round(meters / METERS_PER_FOOT)} ft` : `${meters} m`;
  const walkThresholdLabel = selectedWalkThreshold?.label ?? customWalkThresholdLabel;

  return (
    <Section>
      <Field label="Date format">
        <ToggleGroup
          aria-label="Date format"
          value={[draft.dateFormat]}
          onValueChange={([value]) => value && updateDraft({ dateFormat: value })}
        >
          {DATE_FORMAT_OPTIONS.map((opt) => (
            <ToggleGroupItem key={opt.value} value={opt.value}>
              {opt.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      <Field label="Currency">
        <CurrencyPicker
          currencyOptions={CURRENCY_OPTIONS}
          value={draft.currency}
          onChange={(value) => updateDraft({ currency: value })}
        />
      </Field>
      <Field label="Distance units">
        <ToggleGroup
          aria-label="Distance units"
          value={[distanceUnit]}
          onValueChange={([value]) => value && updateDraft({ distanceUnit: value })}
        >
          {(["imperial", "metric"] as const).map((unit) => (
            <ToggleGroupItem key={unit} value={unit} className="capitalize">
              {unit}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      <Field label="Default trip cover type">
        <ToggleGroup
          aria-label="Default trip cover type"
          value={[draft.defaultCoverType]}
          onValueChange={([value]) => value && updateDraft({ defaultCoverType: value as CoverType })}
        >
          {COVER_TYPE_OPTIONS.map((opt) => (
            <ToggleGroupItem key={opt.value} value={opt.value}>
              {opt.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      <Section title="Budget">
        <div className="flex gap-3">
          {THRESHOLD_FIELDS.map(({ key, id, label, options }) => (
            <Field key={id} label={label} htmlFor={id}>
              <Select value={String(draft[key])} onValueChange={(value) => handleThresholdChange(key, Number(value))}>
                <SelectTrigger id={id} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {options.map((value) => (
                    <SelectItem
                      key={value}
                      value={String(value)}
                      disabled={key === "dangerThreshold" && value <= warningThreshold}
                    >
                      {value}%
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ))}
        </div>
      </Section>
      <Section title="Getting Around">
        <Field label="Default transit mode">
          <ToggleGroup
            aria-label="Default transit mode"
            value={[draft.transitMode]}
            onValueChange={([value]) => {
              const mode = TRANSIT_MODE_OPTIONS.find((option) => option.value === value);
              if (mode) updateDraft({ transitMode: mode.value });
            }}
          >
            {TRANSIT_MODE_OPTIONS.map(({ value, label, Icon }) => (
              <ToggleGroupItem key={value} value={value} className="h-11 px-3.5">
                <Icon strokeWidth={1.5} />
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
        <Field label="Walk if closer than" htmlFor="pref-walk-threshold">
          <Select
            value={walkThresholdMeters === null ? "off" : String(walkThresholdMeters)}
            onValueChange={(value) =>
              updateDraft({ walkThresholdMeters: !value || value === "off" ? null : Number(value) })
            }
          >
            <SelectTrigger id="pref-walk-threshold" className="h-11 w-full">
              <SelectValue>{walkThresholdMeters === null ? "Off" : walkThresholdLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="off">Off</SelectItem>
              {walkThresholdMeters !== null && !selectedWalkThreshold && (
                <SelectItem value={String(walkThresholdMeters)}>{walkThresholdLabel}</SelectItem>
              )}
              {walkThresholdOptions.map((option) => (
                <SelectItem key={option.meters} value={String(option.meters)}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </Section>
      <div className="flex items-center justify-end gap-3">
        <Button size="sm" onClick={handleSave} loading={isPending} disabled={Object.keys(patch).length === 0}>
          Save
        </Button>
      </div>
    </Section>
  );
}
