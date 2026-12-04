"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy } from "lucide-react";
import { Field } from "@/components/arrivo/form-section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { MfaEnrollmentStart } from "@/data/types";
import { authRedirectPath, sessionEndedPath } from "@/lib/api/auth-redirect";
import { api, ApiClientError } from "@/lib/api/client";
import { confirmMfaEnrollment, startMfaEnrollment } from "@/lib/api/contract/account-security";
import { copyToClipboard } from "@/lib/clipboard";

interface MfaEnrollmentProps {
  /** `signInPath` is where the server says to go once the codes are saved: confirm has already ended the session. */
  onEnrolled: (recoveryCodes: string[], signInPath: string) => void;
}

function failureMessage(failure: unknown): string {
  if (!(failure instanceof ApiClientError)) return "Something went wrong.";
  return failure.fields?.code?.[0] ?? failure.message;
}

const HINT_STYLE: React.CSSProperties = { fontSize: "calc(13px * var(--font-scale))", color: "var(--fg-2)" };

export function MfaEnrollment({ onEnrolled }: MfaEnrollmentProps) {
  // Kept after closing so the dialog doesn't empty out while it animates shut; the next start replaces it.
  const [setup, setSetup] = useState<MfaEnrollmentStart | null>(null);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const startRef = useRef<HTMLButtonElement>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);

  function handleStart() {
    setError(null);
    startTransition(async () => {
      try {
        setSetup(await api(startMfaEnrollment, { params: {}, body: {} }));
        setOpen(true);
      } catch (failure) {
        const authPath = authRedirectPath(failure);
        if (authPath) {
          router.push(authPath);
          return;
        }
        setError(failureMessage(failure));
      }
    });
  }

  // Not `useApiMutation`: confirm ends the session, and that hook would navigate before the codes are shown.
  function handleConfirm() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await api(confirmMfaEnrollment, { params: {}, body: { code } });
        // Closed first, so it's never open together with the recovery codes dialog. The session is already gone, so
        // there is nothing to refresh: the consumer navigates to the server's redirect once the codes are saved.
        setOpen(false);
        onEnrolled(result.recoveryCodes, sessionEndedPath(result) ?? "/sign-in");
      } catch (failure) {
        const authPath = authRedirectPath(failure);
        if (authPath) {
          setOpen(false);
          router.push(authPath);
          return;
        }
        setError(failureMessage(failure));
      }
    });
  }

  function handleOpenChange(nextOpen: boolean) {
    // A code check in flight finishes enrollment either way; keep the dialog until it lands.
    if (!nextOpen && !isPending) handleCancel();
  }

  function handleCancel() {
    setOpen(false);
    setCode("");
    setError(null);
    requestAnimationFrame(() => startRef.current?.focus());
  }

  async function handleCopyKey() {
    await copyToClipboard(setup!.secret, "Couldn't copy. Select the key and copy it yourself.");
  }

  const errorMessage = error && (
    <p role="alert" style={{ fontSize: "calc(12px * var(--font-scale))", color: "var(--destructive)" }}>
      {error}
    </p>
  );

  // Setup opens in a dialog so the QR code and code field don't push the rest of the page down.
  return (
    <div className="flex flex-col items-start gap-3">
      <p style={HINT_STYLE}>
        Add a code from an authenticator app (such as 1Password, Google Authenticator or Authy) to every sign-in.
      </p>
      {!open && errorMessage}
      <Button ref={startRef} className="h-11" onClick={handleStart} disabled={isPending && !open}>
        {isPending && !open ? "Preparing…" : "Set up two-factor authentication"}
      </Button>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent initialFocus={codeInputRef}>
          <DialogHeader>
            <DialogTitle>Set up two-factor authentication</DialogTitle>
            <DialogDescription>
              Scan this QR code with your authenticator app, then enter the 6-digit code it shows.
            </DialogDescription>
          </DialogHeader>
          {setup && (
            <div className="flex flex-col gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element -- a generated data URL; next/image adds nothing here */}
              <img
                src={setup.qrDataUrl}
                alt="QR code for your authenticator app"
                width={200}
                height={200}
                className="self-center"
              />
              <div className="flex flex-col gap-1" style={HINT_STYLE}>
                <span>Can&apos;t scan it? Enter this key:</span>
                <div className="flex items-center gap-2">
                  <code
                    data-testid="mfa-setup-key"
                    className="min-w-0 flex-1"
                    style={{
                      fontFamily: "var(--font-mono-family, ui-monospace)",
                      color: "var(--fg)",
                      wordBreak: "break-all",
                    }}
                  >
                    {setup.secret}
                  </code>
                  <Button variant="ghost" size="icon-lg" title="Copy key" aria-label="Copy key" onClick={handleCopyKey}>
                    <Copy strokeWidth={1.5} />
                  </Button>
                </div>
              </div>
              <Field label="Code from your app" htmlFor="mfa-enroll-code">
                <Input
                  ref={codeInputRef}
                  id="mfa-enroll-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  aria-invalid={!!error || undefined}
                />
              </Field>
              {errorMessage}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" className="h-11" onClick={handleCancel} disabled={isPending}>
              Cancel
            </Button>
            <Button
              className="h-11"
              onClick={handleConfirm}
              loading={isPending}
              disabled={!/^\d{6}$/.test(code.replace(/\s/g, ""))}
            >
              Turn on
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
