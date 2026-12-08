"use client";

import { useActionState, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import {
  SessionClient,
  SignInNotice,
  type MfaActionState,
  type PasswordPolicy,
  type SignInActionState,
} from "@/data/types";
import { api, ApiClientError } from "@/lib/api/client";
import { createSession } from "@/lib/api/contract/auth";
import { USERNAME_MAX_LENGTH, USERNAME_MIN_LENGTH } from "@/lib/username";
import { clampSignInPassword } from "@/lib/validation-limits";
import { AuthSubmitButton } from "./auth-submit-button";
import { MfaCodeForm } from "./mfa-code-form";
import { PasswordRequirements } from "./password-requirements";

type ActionState = { error?: string; policy?: PasswordPolicy } | undefined;
interface SignInFormProps {
  mfaAction: (prev: MfaActionState, formData: FormData) => Promise<MfaActionState>;
  notice?: string;
  /** Defaults to a full load of /trips, so nothing rendered while signed out is kept. */
  onSignedIn?: () => void;
}
interface AdminSetupFormProps {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  /** Rules read by the server page; a failed submission returns the current ones. */
  policy: PasswordPolicy;
}

const NOTICE_TEXT: Record<SignInNotice, string> = {
  [SignInNotice.PasswordChanged]: "Password changed. Sign in with your new password.",
  [SignInNotice.MfaEnabled]: "Two-factor authentication is on. Sign in again with a code from your app.",
  [SignInNotice.MfaDisabled]: "Two-factor authentication is off. Sign in again.",
  [SignInNotice.SignedOutEverywhere]: "Signed out on all devices. Sign in again.",
};

function noticeText(notice: string | undefined): string | undefined {
  return notice && notice in NOTICE_TEXT ? NOTICE_TEXT[notice as SignInNotice] : undefined;
}

function loadTrips() {
  // A full load on purpose: the router cache holds what was rendered for a signed-out visitor.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/trips");
}

// A proxy's error page reads as a failed save in the API client, which would be odd here.
function signInError(error: unknown): string {
  if (error instanceof ApiClientError && error.code !== "server_error") return error.message;
  return "Something went wrong. Try again.";
}

const subscribeToNothing = () => () => {};

// False in the server render and until React has attached the form's handler.
function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false
  );
}

// "Back to sign in" from the code step remounts the password step, which resets its state.
export function SignInForm({ mfaAction, notice, onSignedIn = loadTrips }: SignInFormProps) {
  const [attempt, setAttempt] = useState(0);
  return (
    <SignInSteps
      key={attempt}
      mfaAction={mfaAction}
      onSignedIn={onSignedIn}
      notice={attempt === 0 ? notice : undefined}
      onRestart={() => setAttempt((current) => current + 1)}
    />
  );
}

interface SignInStepsProps extends SignInFormProps {
  onSignedIn: () => void;
  onRestart: () => void;
}

function SignInSteps({ mfaAction, notice, onSignedIn, onRestart }: SignInStepsProps) {
  const [state, setState] = useState<SignInActionState>(undefined);
  const [pending, setPending] = useState(false);
  const hydrated = useHydrated();
  const hasError = !!state?.error;
  const noticeMessage = noticeText(notice);

  useEffect(() => {
    const h1 = document.querySelector("h1");
    (h1 as HTMLElement)?.focus();
  }, []);

  if (state?.mfaRequired) return <MfaCodeForm action={mfaAction} onBack={onRestart} />;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setPending(true);
    try {
      const { mfaRequired } = await api(createSession, {
        params: {},
        body: {
          client: SessionClient.Web,
          username: String(formData.get("username") ?? ""),
          password: String(formData.get("password") ?? ""),
          keepSignedIn: formData.get("keepSignedIn") === "on",
        },
      });
      // Signed in: the button stays busy until the browser has left the page.
      if (!mfaRequired) return onSignedIn();
      setState({ mfaRequired: true });
    } catch (error) {
      form.reset();
      setState({ error: signInError(error) });
    }
    setPending(false);
  }

  return (
    // `method="post"`: a native submit must never put the password in the URL.
    <form method="post" onSubmit={handleSubmit} className="flex flex-col gap-4">
      {noticeMessage && !hasError && (
        <p role="status" style={{ color: "var(--fg-2)" }}>
          {noticeMessage}
        </p>
      )}
      {hasError && (
        <p id="form-error" role="alert" aria-live="polite" style={{ color: "var(--destructive)" }}>
          {state!.error}
        </p>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor="username">Username</label>
        <input
          id="username"
          name="username"
          type="text"
          required
          maxLength={USERNAME_MAX_LENGTH}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          className="h-11 rounded-lg border px-3"
          style={{ borderColor: "var(--line)", background: "var(--surface)" }}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError ? "form-error" : undefined}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="password">Password</label>
        <input
          id="password"
          name="password"
          type="password"
          required
          // `maxLength` counts UTF-16 units, the cap counts characters, so trim by character instead.
          onInput={(event) => {
            const clamped = clampSignInPassword(event.currentTarget.value);
            if (clamped !== event.currentTarget.value) event.currentTarget.value = clamped;
          }}
          autoComplete="current-password"
          className="h-11 rounded-lg border px-3"
          style={{ borderColor: "var(--line)", background: "var(--surface)" }}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError ? "form-error" : undefined}
        />
      </div>
      <div className="flex flex-col">
        <label className="flex min-h-11 items-center gap-2 self-start">
          <input
            type="checkbox"
            name="keepSignedIn"
            aria-describedby="keep-signed-in-hint"
            className="size-5"
            style={{ accentColor: "var(--accent-brand)" }}
          />
          Keep me signed in
        </label>
        <span id="keep-signed-in-hint" className="text-sm" style={{ color: "var(--fg-3)" }}>
          Otherwise you&apos;re signed out after 12 hours.
        </span>
      </div>
      <AuthSubmitButton label="Sign in" pending={pending} disabled={!hydrated} />
    </form>
  );
}

export function AdminSetupForm({ action, policy }: AdminSetupFormProps) {
  const [state, formAction] = useActionState(action, undefined);
  const [password, setPassword] = useState("");
  const activePolicy = state?.policy ?? policy;
  const hasError = !!state?.error;
  const usernameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    usernameRef.current?.focus();
  }, []);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {hasError && (
        <p id="form-error" role="alert" aria-live="polite" style={{ color: "var(--destructive)" }}>
          {state!.error}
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
      <AuthSubmitButton label="Create admin account" />
    </form>
  );
}
