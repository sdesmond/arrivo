"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { Switch } from "@/components/ui/switch";
import type { MfaPolicySaveResult } from "@/data/types";
import { adminFailure } from "@/lib/api/admin-failure";
import { api } from "@/lib/api/client";
import { saveMfaPolicy } from "@/lib/api/contract/admin";

/** What a save answers the control: the store's result, or that the page is already leaving to sign in or enroll. */
export type MfaControlResult = MfaPolicySaveResult | { status: "redirecting" };

interface MfaRequirementControlProps {
  required: boolean;
  label: string;
  inherited?: boolean;
  unavailable?: boolean;
  explainTiming?: boolean;
  onSave: (required: boolean, expected: boolean) => Promise<MfaControlResult>;
}

const ERRORS = {
  stale: "Policy changed. Reload before saving again.",
  forbidden: "Your admin access changed. Reload before saving again.",
  unavailable: "Two-factor policy is unavailable. Try again.",
  invalid: "Invalid policy change.",
  "app-unavailable": "Arrivo isn't set up yet. Nothing was changed.",
  "not-found": "That user no longer exists. Reload before saving again.",
  "key-unavailable": "Set DATA_ENCRYPTION_KEY on the server before requiring two-factor authentication.",
};

export function MfaRequirementControl({
  required,
  label,
  inherited,
  unavailable,
  explainTiming,
  onSave,
}: MfaRequirementControlProps) {
  const router = useRouter();
  const tooltipId = useId();
  const [saved, setSaved] = useState(required);
  const [authoritative, setAuthoritative] = useState(required);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (required !== authoritative) {
    setAuthoritative(required);
    setSaved(required);
    setError(null);
  }
  const control = (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <Switch
        checked={inherited || saved}
        disabled={pending || unavailable || inherited}
        onCheckedChange={(checked) => {
          if (pending || unavailable || inherited) return;
          setError(null);
          startTransition(async () => {
            try {
              const result = await onSave(checked === true, saved);
              if (result.status === "ok") {
                setSaved(result.required);
                router.refresh();
              } else if (result.status !== "redirecting") setError(ERRORS[result.status]);
            } catch {
              setError(ERRORS.unavailable);
            }
          });
        }}
      />
      <span>{label}</span>
    </label>
  );
  return (
    <div className="flex flex-col gap-2" style={{ color: "var(--fg)" }}>
      {inherited ? (
        <Tooltip>
          <TooltipTrigger
            render={<span tabIndex={0} className="inline-flex min-h-11" />}
            aria-label="2FA requirement managed by Security"
            aria-describedby={tooltipId}
          >
            {control}
          </TooltipTrigger>
          <TooltipContent id={tooltipId} role="tooltip">
            2FA is turned on for everyone in the Security tab
          </TooltipContent>
        </Tooltip>
      ) : (
        control
      )}
      {explainTiming && (
        <p style={{ color: "var(--fg-2)" }}>
          {saved
            ? "Turning this off will not remove 2FA from users currently enrolled"
            : "Turning this on will enforce 2FA enrollment at next sign-in"}
        </p>
      )}
      {(error || unavailable) && (
        <p role="alert" style={{ color: "var(--destructive)" }}>
          {error ?? ERRORS.unavailable}
        </p>
      )}
    </div>
  );
}

/**
 * Runs a requirement save and answers the control in the statuses it already understands; a failure the API names is
 * mapped, anything else is unavailable. Shared by the instance policy and the per-user switch.
 */
export async function saveRequirement(
  request: () => Promise<{ required: boolean }>,
  signIn: (path: string) => void
): Promise<MfaControlResult> {
  try {
    const result = await request();
    return { status: "ok", required: result.required };
  } catch (error) {
    const failure = adminFailure(error);
    if (failure.kind === "unexpected") throw error;
    // A lost session or owed enrollment is not a policy refusal: send the admin where the app sends everyone.
    if (failure.kind === "signed-out") {
      signIn(failure.path);
      return { status: "redirecting" };
    }
    if (failure.kind === "forbidden") return { status: "forbidden" };
    if (failure.kind === "stale") return { status: "stale" };
    if (failure.kind === "invalid") return { status: "invalid" };
    if (failure.kind === "not-found") return { status: "not-found" };
    if (failure.error.code === "app_unavailable") return { status: "app-unavailable" };
    if (failure.error.code === "key_unavailable") return { status: "key-unavailable" };
    return { status: "unavailable" };
  }
}

interface MfaPolicySettingsProps {
  required?: boolean;
}

export function MfaPolicySettings({ required }: MfaPolicySettingsProps) {
  const router = useRouter();
  return (
    <div className="mt-6 flex flex-col gap-2">
      <h3 className="font-semibold">Two-factor authentication</h3>
      <MfaRequirementControl
        explainTiming
        required={required ?? false}
        unavailable={required === undefined}
        label="Require two-factor authentication for everyone"
        onSave={(next, expected) =>
          saveRequirement(
            () => api(saveMfaPolicy, { params: {}, body: { required: next, expected } }),
            (path) => router.push(path)
          )
        }
      />
    </div>
  );
}
