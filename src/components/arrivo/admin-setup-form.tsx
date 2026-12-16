"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { SessionClient, type PasswordPolicy } from "@/data/types";
import { api, ApiClientError } from "@/lib/api/client";
import { createFirstAdmin } from "@/lib/api/contract/auth";
import { USERNAME_MAX_LENGTH, USERNAME_MIN_LENGTH } from "@/lib/username";
import { loadTrips, useHydrated } from "./auth-form-support";
import { AuthSubmitButton } from "./auth-submit-button";
import { signInError } from "./mfa-code-form";
import { PasswordRequirements } from "./password-requirements";

interface AdminSetupFormProps {
  /** Rules read by the server page; a refused password returns the current ones. */
  policy: PasswordPolicy;
  /** Defaults to a full load of /trips, so nothing rendered while signed out is kept. */
  onCreated?: () => void;
}

interface SetupFailure {
  error: string;
  policy?: PasswordPolicy;
}

export function AdminSetupForm({ policy, onCreated = loadTrips }: AdminSetupFormProps) {
  const [failure, setFailure] = useState<SetupFailure>();
  const [pending, setPending] = useState(false);
  const [password, setPassword] = useState("");
  const hydrated = useHydrated();
  const activePolicy = failure?.policy ?? policy;
  const hasError = !!failure;
  const usernameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    usernameRef.current?.focus();
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setFailure(undefined);
    setPending(true);
    try {
      await api(createFirstAdmin, {
        params: {},
        body: {
          client: SessionClient.Web,
          username: String(formData.get("username") ?? ""),
          name: String(formData.get("name") ?? ""),
          password: String(formData.get("password") ?? ""),
          confirmPassword: String(formData.get("confirmPassword") ?? ""),
        },
      });
      // Signed in: the button stays busy until the browser has left the page.
      return onCreated();
    } catch (error) {
      setFailure({ error: signInError(error), policy: error instanceof ApiClientError ? error.policy : undefined });
    }
    setPending(false);
  }

  return (
    // `method="post"`: a native submit must never put the password in the URL.
    <form method="post" onSubmit={handleSubmit} className="flex flex-col gap-4">
      {hasError && (
        <p id="form-error" role="alert" aria-live="polite" style={{ color: "var(--destructive)" }}>
          {failure.error}
        </p>
      )}
      {[
        { name: "username", label: "Username", type: "text", autoComplete: "username" },
        { name: "name", label: "Name", type: "text", autoComplete: "name" },
        { name: "password", label: "Password", type: "password", autoComplete: "new-password" },
        { name: "confirmPassword", label: "Confirm password", type: "password", autoComplete: "new-password" },
      ].map((field) => (
        <div key={field.name} className="flex flex-col gap-1">
          <label htmlFor={field.name}>{field.label}</label>
          <input
            ref={field.name === "username" ? usernameRef : undefined}
            id={field.name}
            name={field.name}
            type={field.type}
            required
            // No native length constraints on passwords: they count UTF-16 units, the rules count code points.
            minLength={field.name === "username" ? USERNAME_MIN_LENGTH : undefined}
            maxLength={field.name === "username" ? USERNAME_MAX_LENGTH : undefined}
            autoComplete={field.autoComplete}
            autoCapitalize={field.name === "username" ? "none" : undefined}
            spellCheck={field.name === "username" ? false : undefined}
            className="h-11 rounded-lg border px-3"
            style={{ borderColor: "var(--line)", background: "var(--surface)" }}
            {...(field.name === "password"
              ? { value: password, onChange: (event) => setPassword(event.target.value) }
              : {})}
            aria-invalid={hasError || undefined}
            aria-describedby={
              [
                hasError ? "form-error" : undefined,
                field.name === "password" ? "setup-password-requirements" : undefined,
              ]
                .filter(Boolean)
                .join(" ") || undefined
            }
          />
          {field.name === "password" && (
            <PasswordRequirements id="setup-password-requirements" password={password} policy={activePolicy} />
          )}
        </div>
      ))}
      <AuthSubmitButton label="Create admin account" pending={pending} disabled={!hydrated} />
    </form>
  );
}
