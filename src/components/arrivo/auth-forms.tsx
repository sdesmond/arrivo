"use client";

import { useEffect, useState, type FormEvent } from "react";
import { SessionClient, SignInNotice, type SignInActionState } from "@/data/types";
import { api } from "@/lib/api/client";
import { createSession } from "@/lib/api/contract/auth";
import { USERNAME_MAX_LENGTH } from "@/lib/username";
import { clampSignInPassword } from "@/lib/validation-limits";
import { loadTrips, useHydrated } from "./auth-form-support";
import { AuthSubmitButton } from "./auth-submit-button";
import { MfaCodeForm, signInError } from "./mfa-code-form";

interface SignInFormProps {
  notice?: string;
  /** Defaults to a full load of /trips, so nothing rendered while signed out is kept. */
  onSignedIn?: () => void;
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

// "Back to sign in" from the code step remounts the password step, which resets its state.
export function SignInForm({ notice, onSignedIn = loadTrips }: SignInFormProps) {
  const [attempt, setAttempt] = useState(0);
  return (
    <SignInSteps
      key={attempt}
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

function SignInSteps({ notice, onSignedIn, onRestart }: SignInStepsProps) {
  const [state, setState] = useState<SignInActionState>(undefined);
  const [pending, setPending] = useState(false);
  const hydrated = useHydrated();
  const hasError = !!state?.error;
  const noticeMessage = noticeText(notice);

  useEffect(() => {
    const h1 = document.querySelector("h1");
    (h1 as HTMLElement)?.focus();
  }, []);

  if (state?.mfaRequired) return <MfaCodeForm onSignedIn={onSignedIn} onBack={onRestart} />;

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
