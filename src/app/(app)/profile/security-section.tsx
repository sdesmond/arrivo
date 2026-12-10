"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { SecondFactorDialog } from "./second-factor-dialog";
import { Section } from "@/components/arrivo/form-section";
import { Button } from "@/components/ui/button";
import { type MfaStatus, type SecondFactorInput, type TrustedDeviceSummary } from "@/data/types";
import { MfaEnrollment } from "./mfa-enrollment";
import { RecoveryCodesDialog } from "./recovery-codes-dialog";
import { TrustedDevicesList } from "./trusted-devices-list";
import { api, ApiClientError } from "@/lib/api/client";
import { authRedirectPath, sessionEndedPath } from "@/lib/api/auth-redirect";
import { disableMfa, regenerateRecoveryCodes, signOutEverywhere } from "@/lib/api/contract/account-security";
import { useApiMutation } from "@/lib/api/use-api-mutation";

interface ProfileSecuritySectionProps {
  status: MfaStatus;
  mfaRequired?: boolean;
  devices: TrustedDeviceSummary[];
  encryptionConfigured: boolean;
}

type ConfirmKind = "regenerate" | "disable";

const TEXT_STYLE: React.CSSProperties = { fontSize: "calc(13px * var(--font-scale))", color: "var(--fg-2)" };

export function ProfileSecuritySection({
  status,
  devices,
  encryptionConfigured,
  mfaRequired,
}: ProfileSecuritySectionProps) {
  const router = useRouter();
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  // Set while showing the codes enrollment returned: where to sign in again once they are saved.
  const [enrollmentSignInPath, setEnrollmentSignInPath] = useState<string | null>(null);
  const [confirmKind, setConfirmKind] = useState<ConfirmKind | null>(null);
  const signingOut = useApiMutation(signOutEverywhere);
  const regenerateRef = useRef<HTMLButtonElement>(null);
  const disableRef = useRef<HTMLButtonElement>(null);

  function handleEnrolled(codes: string[], signInPath: string) {
    setEnrollmentSignInPath(signInPath);
    setRecoveryCodes(codes);
  }

  function handleCodesSaved() {
    setRecoveryCodes(null);
    // Turning two-factor on already signed out every session, this one included; sign in again with a code.
    if (enrollmentSignInPath) router.push(enrollmentSignInPath);
    else router.refresh();
  }

  function closeConfirm() {
    const trigger = confirmKind === "regenerate" ? regenerateRef : disableRef;
    setConfirmKind(null);
    requestAnimationFrame(() => trigger.current?.focus());
  }

  // Not `useApiMutation`: the dialog shows the failure text, and disable navigates itself once the session has ended.
  async function handleConfirm(input: SecondFactorInput): Promise<string | undefined> {
    try {
      if (confirmKind === "disable") {
        // A 200 means two-factor is off and the session is over, whatever the body says.
        router.push(sessionEndedPath(await api(disableMfa, { params: {}, body: input })) ?? "/sign-in");
        return undefined;
      }
      const result = await api(regenerateRecoveryCodes, { params: {}, body: input });
      setConfirmKind(null);
      setEnrollmentSignInPath(null);
      setRecoveryCodes(result.recoveryCodes);
      return undefined;
    } catch (failure) {
      // A disable answered 200 with a body that is not JSON throws, but two-factor is off all the same.
      const disabled = confirmKind === "disable" && failure instanceof ApiClientError && failure.status === 200;
      const signInPath = disabled ? "/sign-in" : authRedirectPath(failure);
      if (signInPath) {
        router.push(signInPath);
        return undefined;
      }
      if (!(failure instanceof ApiClientError)) return "Something went wrong.";
      return failure.fields?.code?.[0] ?? failure.message;
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <Section title="Two-factor authentication">
        {mfaRequired && <p style={TEXT_STYLE}>Two-factor authentication is required for your account.</p>}
        {status.enabled ? (
          <>
            <p role="status" style={TEXT_STYLE}>
              Two-factor authentication is on
              {status.enabledAt ? ` (since ${format(parseISO(status.enabledAt), "MMM d, yyyy")})` : ""}.{" "}
              {status.recoveryCodesRemaining} recovery {status.recoveryCodesRemaining === 1 ? "code" : "codes"} left.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button
                ref={regenerateRef}
                variant="outline"
                className="h-11"
                onClick={() => setConfirmKind("regenerate")}
              >
                Regenerate recovery codes
              </Button>
              <Button
                ref={disableRef}
                disabled={mfaRequired}
                variant="destructive"
                className="h-11"
                onClick={() => setConfirmKind("disable")}
              >
                Turn off two-factor authentication
              </Button>
            </div>
          </>
        ) : (
          <>
            <p role="status" style={TEXT_STYLE}>
              Two-factor authentication is off.
            </p>
            {encryptionConfigured ? (
              <MfaEnrollment onEnrolled={handleEnrolled} />
            ) : (
              <p style={TEXT_STYLE}>
                Setting it up needs DATA_ENCRYPTION_KEY set on the server. Ask whoever runs this Arrivo install.
              </p>
            )}
          </>
        )}
      </Section>

      <Section title="Your browsers">
        <p style={TEXT_STYLE}>
          Browsers you&apos;ve signed in from. Failed sign-ins elsewhere never lock you out of these. Remove any you
          don&apos;t recognize; removing one signs it out.
        </p>
        <TrustedDevicesList devices={devices} />
      </Section>

      <Section title="Sessions">
        <p style={TEXT_STYLE}>Signed in somewhere you no longer use? Sign out everywhere, including here.</p>
        <div>
          <Button
            variant="outline"
            className="h-11"
            loading={signingOut.isPending}
            onClick={() => void signingOut.mutate({ params: {}, body: {} })}
          >
            Sign out all devices
          </Button>
        </div>
      </Section>

      <SecondFactorDialog kind={confirmKind} onCancel={closeConfirm} onConfirm={handleConfirm} />
      <RecoveryCodesDialog codes={recoveryCodes} onDone={handleCodesSaved} />
    </div>
  );
}
