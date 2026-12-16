"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { SessionClient } from "@/data/types";
import { api, ApiClientError } from "@/lib/api/client";
import { completeMfaSession } from "@/lib/api/contract/auth";
import { AuthSubmitButton } from "./auth-submit-button";

interface MfaCodeFormProps {
  onSignedIn: () => void;
  onBack: () => void;
}

interface CodeStepFailure {
  message: string;
  /** The ticket is gone, so only starting over can help. */
  expired: boolean;
}

const LINK_BUTTON_STYLE: React.CSSProperties = { color: "var(--accent-brand)" };

// Shared with the password step. A proxy's error page reads as a failed save in the API client, which would be odd here.
export function signInError(error: unknown): string {
  if (error instanceof ApiClientError && error.code !== "server_error") return error.message;
  return "Something went wrong. Try again.";
}

export function MfaCodeForm({ onSignedIn, onBack }: MfaCodeFormProps) {
  const [failure, setFailure] = useState<CodeStepFailure>();
  const [pending, setPending] = useState(false);
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const hasError = !!failure;
  const expired = !!failure?.expired;

  useEffect(() => {
    (expired ? backRef.current : inputRef.current)?.focus();
  }, [expired, useRecoveryCode]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setPending(true);
    try {
      await api(completeMfaSession, {
        params: {},
        body: {
          client: SessionClient.Web,
          code: String(formData.get("code") ?? ""),
          remember: formData.get("remember") === "on",
        },
      });
      // Signed in: the button stays busy until the browser has left the page.
      return onSignedIn();
    } catch (error) {
      form.reset();
      setFailure({
        message: signInError(error),
        expired: error instanceof ApiClientError && error.code === "sign_in_expired",
      });
    }
    setPending(false);
  }

  return (
    <form method="post" onSubmit={handleSubmit} className="flex flex-col gap-4">
      <p id="mfa-instructions" style={{ color: "var(--fg-2)" }}>
        {useRecoveryCode
          ? "Enter one of the recovery codes you saved when you set up two-factor authentication."
          : "Enter the 6-digit code from your authenticator app."}
      </p>
      {hasError && (
        <p id="mfa-error" role="alert" aria-live="polite" style={{ color: "var(--destructive)" }}>
          {failure.message}
        </p>
      )}
      {!expired && (
        <>
          <div className="flex flex-col gap-1">
            <label htmlFor="code">{useRecoveryCode ? "Recovery code" : "Authentication code"}</label>
            <input
              key={useRecoveryCode ? "recovery" : "totp"}
              ref={inputRef}
              id="code"
              name="code"
              type="text"
              required
              inputMode={useRecoveryCode ? "text" : "numeric"}
              autoComplete={useRecoveryCode ? "off" : "one-time-code"}
              className="h-11 rounded-lg border px-3"
              style={{ borderColor: "var(--line)", background: "var(--surface)" }}
              aria-invalid={hasError || undefined}
              aria-describedby={hasError ? "mfa-instructions mfa-error" : "mfa-instructions"}
            />
          </div>
          <label className="flex min-h-11 items-center gap-2 self-start">
            <input type="checkbox" name="remember" className="size-5" style={{ accentColor: "var(--accent-brand)" }} />
            Don&apos;t ask for a code on this browser for 30 days
          </label>
          <AuthSubmitButton label="Verify" pending={pending} />
          <button
            type="button"
            onClick={() => setUseRecoveryCode((current) => !current)}
            className="h-11 px-3 text-sm underline"
            style={LINK_BUTTON_STYLE}
          >
            {useRecoveryCode ? "Use your authenticator app instead" : "Use a recovery code"}
          </button>
        </>
      )}
      <button ref={backRef} type="button" onClick={onBack} className="h-11 px-3 text-sm" style={LINK_BUTTON_STYLE}>
        Back to sign in
      </button>
    </form>
  );
}
