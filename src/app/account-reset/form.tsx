"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { SessionClient, type PasswordPolicy } from "@/data/types";
import { AuthSubmitButton } from "@/components/arrivo/auth-submit-button";
import { PasswordRequirements } from "@/components/arrivo/password-requirements";
import { api, ApiClientError } from "@/lib/api/client";
import { completePasswordReset } from "@/lib/api/contract/password-reset";

interface PasswordResetFormProps {
  policy: PasswordPolicy;
  onUnavailable: () => void;
}

interface ResetFormError {
  error: string;
  field: "password" | "confirmPassword";
}

export function PasswordResetForm({ policy, onUnavailable }: PasswordResetFormProps) {
  const router = useRouter();
  const [state, setState] = useState<ResetFormError>();
  const [rules, setRules] = useState(policy);
  const [pending, setPending] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const password = useRef<HTMLInputElement>(null);
  const confirmation = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (state) (state.field === "password" ? password : confirmation).current?.focus();
  }, [state]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    setPending(true);
    try {
      await api(completePasswordReset, {
        params: {},
        body: {
          client: SessionClient.Web,
          password: String(fields.get("password") ?? ""),
          confirmPassword: String(fields.get("confirmPassword") ?? ""),
        },
      });
      router.replace("/sign-in");
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 404) {
        onUnavailable();
        return;
      }
      if (error instanceof ApiClientError && error.policy) setRules(error.policy);
      setState({
        error: error instanceof ApiClientError ? error.message : "Something went wrong. Try again.",
        field: error instanceof ApiClientError && error.fields?.confirmPassword ? "confirmPassword" : "password",
      });
      setPending(false);
    }
  }
  const inputClass = "h-11 rounded-lg border px-3";
  const style = { borderColor: "var(--line)", background: "var(--surface)" };
  return (
    <form method="post" onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      {state && (
        <p id="reset-error" role="alert" style={{ color: "var(--destructive)" }}>
          {state.error}
        </p>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor="reset-password">Password</label>
        <input
          ref={password}
          id="reset-password"
          name="password"
          type="password"
          required
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          autoComplete="new-password"
          className={inputClass}
          style={style}
          aria-invalid={state?.field === "password" || undefined}
          aria-describedby={state?.field === "password" ? "reset-error reset-requirements" : "reset-requirements"}
        />
        <PasswordRequirements id="reset-requirements" password={newPassword} policy={rules} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="reset-confirm">Confirm password</label>
        <input
          ref={confirmation}
          id="reset-confirm"
          name="confirmPassword"
          type="password"
          required
          autoComplete="new-password"
          className={inputClass}
          style={style}
          aria-invalid={state?.field === "confirmPassword" || undefined}
          aria-describedby={state?.field === "confirmPassword" ? "reset-error" : undefined}
        />
      </div>
      <AuthSubmitButton label="Reset password" pending={pending} disabled={pending} />
    </form>
  );
}
