"use client";

import { useEffect, useRef, useState, type FormEvent, type Ref } from "react";
import { Copy } from "lucide-react";
import { SessionClient, type AdminRecoveryCompletion, type PasswordPolicy } from "@/data/types";
import { AuthSubmitButton } from "@/components/arrivo/auth-submit-button";
import { PasswordRequirements } from "@/components/arrivo/password-requirements";
import { RecoveryCodesStep } from "./codes-step";
import { api, ApiClientError } from "@/lib/api/client";
import { completeAdminRecovery } from "@/lib/api/contract/admin-recovery";
import { copyToClipboard } from "@/lib/clipboard";

interface AdminRecoveryFormProps {
  onUnavailable: () => void;
  headingRef?: Ref<HTMLHeadingElement>;
  secret: string;
  qrDataUrl: string;
  /** Rules read by the status endpoint; a failed submission returns the current ones. */
  policy: PasswordPolicy;
}

interface RecoveryFormError {
  message: string;
  field?: "password" | "confirmPassword" | "code";
}

const INPUT_CLASS = "h-11 rounded-lg border px-3";
const INPUT_STYLE = { borderColor: "var(--line)", background: "var(--surface)" };

export function AdminRecoveryForm({ onUnavailable, headingRef, secret, qrDataUrl, policy }: AdminRecoveryFormProps) {
  const [completion, setCompletion] = useState<AdminRecoveryCompletion>();
  const [failure, setFailure] = useState<RecoveryFormError>();
  const [rules, setRules] = useState(policy);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const [newPassword, setNewPassword] = useState("");
  const password = useRef<HTMLInputElement>(null);
  const confirmation = useRef<HTMLInputElement>(null);
  const code = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!failure?.field) return;
    const refs = { password, confirmPassword: confirmation, code };
    refs[failure.field].current?.focus();
  }, [failure]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    const fields = new FormData(event.currentTarget);
    setPending(true);
    setFailure(undefined);
    try {
      const result = await api(completeAdminRecovery, {
        params: {},
        body: {
          client: SessionClient.Web,
          password: String(fields.get("password") ?? ""),
          confirmPassword: String(fields.get("confirmPassword") ?? ""),
          code: String(fields.get("code") ?? ""),
        },
      });
      setNewPassword("");
      setCompletion(result);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 404) {
        onUnavailable();
        return;
      }
      if (error instanceof ApiClientError) {
        if (error.policy) setRules(error.policy);
        const field = (["password", "confirmPassword", "code"] as const).find((name) => error.fields?.[name]);
        setFailure({ message: (field && error.fields?.[field]?.[0]) || error.message, field });
      } else {
        setFailure({ message: "Something went wrong. Try again." });
      }
      submitting.current = false;
      setPending(false);
    }
  }

  if (completion) return <RecoveryCodesStep codes={completion.recoveryCodes} />;

  async function handleCopyKey() {
    await copyToClipboard(secret, "Couldn't copy. Select the key and copy it yourself.");
  }
  const describedBy = (field: string) => (failure?.field === field ? "recovery-error" : undefined);
  const invalid = (field: string) => (failure?.field === field ? true : undefined);

  const fieldError = (field: string) =>
    failure?.field === field && (
      <p id="recovery-error" role="alert" style={{ color: "var(--destructive)" }}>
        {failure.message}
      </p>
    );

  return (
    <>
      <h1 ref={headingRef} tabIndex={-1} className="mb-2 text-xl font-semibold">
        Recover account
      </h1>
      <p className="mb-4" style={{ color: "var(--fg-2)" }}>
        Choose a new password and set up a new authenticator. Your old password and two-factor sign-in stop working when
        you finish.
      </p>
      <form method="post" onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {failure && !failure.field && (
          <p role="alert" style={{ color: "var(--destructive)" }}>
            {failure.message}
          </p>
        )}
        <div className="flex flex-col gap-1">
          <label htmlFor="recovery-password">Password</label>
          <input
            ref={password}
            id="recovery-password"
            name="password"
            type="password"
            required
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            autoComplete="new-password"
            className={INPUT_CLASS}
            style={INPUT_STYLE}
            aria-invalid={invalid("password")}
            aria-describedby={[describedBy("password"), "recovery-requirements"].filter(Boolean).join(" ")}
          />
          {fieldError("password")}
          <PasswordRequirements id="recovery-requirements" password={newPassword} policy={rules} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="recovery-confirm">Confirm password</label>
          <input
            ref={confirmation}
            id="recovery-confirm"
            name="confirmPassword"
            type="password"
            required
            autoComplete="new-password"
            className={INPUT_CLASS}
            style={INPUT_STYLE}
            aria-invalid={invalid("confirmPassword")}
            aria-describedby={describedBy("confirmPassword")}
          />
          {fieldError("confirmPassword")}
        </div>
        <div className="flex flex-col gap-2">
          <p>Scan this QR code with your authenticator app, then enter the 6-digit code it shows.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- a generated data URL; next/image adds nothing here */}
          <img
            src={qrDataUrl}
            alt="QR code for your authenticator app"
            width={200}
            height={200}
            className="self-center"
          />
          <div className="flex flex-col gap-1" style={{ color: "var(--fg-2)" }}>
            <span>Can&apos;t scan it? Enter this key:</span>
            <div className="flex items-center gap-2">
              <code
                data-testid="recovery-setup-key"
                className="min-w-0 flex-1"
                style={{
                  fontFamily: "var(--font-mono-family, ui-monospace)",
                  color: "var(--fg)",
                  wordBreak: "break-all",
                }}
              >
                {secret}
              </code>
              <button
                type="button"
                title="Copy key"
                aria-label="Copy key"
                onClick={handleCopyKey}
                className="inline-flex size-11 items-center justify-center rounded-lg"
              >
                <Copy strokeWidth={1.5} />
              </button>
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="recovery-code">Code from your app</label>
          <input
            ref={code}
            id="recovery-code"
            name="code"
            inputMode="numeric"
            required
            autoComplete="one-time-code"
            className={INPUT_CLASS}
            style={INPUT_STYLE}
            aria-invalid={invalid("code")}
            aria-describedby={describedBy("code")}
          />
          {fieldError("code")}
        </div>
        <AuthSubmitButton label="Recover account" pending={pending} disabled={pending} />
      </form>
    </>
  );
}
