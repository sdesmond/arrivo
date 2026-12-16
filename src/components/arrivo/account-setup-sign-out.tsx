"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiClientError } from "@/lib/api/client";
import { getAccountSetup } from "@/lib/api/contract/account-setup";
import { endSession } from "@/lib/api/contract/auth";
import { AuthSubmitButton } from "./auth-submit-button";

interface AccountSetupSignOutProps {
  /** The link died before sign-out: nothing was ended. */
  onUnavailable: () => void;
  /** Defaults to a full load of /account-setup, which reads the status again with no session. */
  onContinue?: () => void;
}

function reloadSetup() {
  // A full load on purpose: nothing rendered for the signed-in account is kept.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/account-setup");
}

export function AccountSetupSignOut({ onUnavailable, onContinue = reloadSetup }: AccountSetupSignOutProps) {
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    setPending(true);
    try {
      // Confirmation carries no setup identity or token. The link is checked again first: a dead one ends nothing.
      const status = await api(getAccountSetup, { params: {}, body: {} });
      if (status.state === "unavailable") return onUnavailable();
      if (status.state === "sign_out_required") await api(endSession, { params: {}, body: {} });
      return onContinue();
    } catch (failure) {
      // No session left to end is the goal already reached.
      if (failure instanceof ApiClientError && failure.status === 401) return onContinue();
      setError("Could not sign out. Try again.");
    }
    setPending(false);
  }

  return (
    <>
      <h1 ref={headingRef} className="mb-2 text-xl font-semibold" tabIndex={-1}>
        Sign out to continue setup.
      </h1>
      <p className="mb-4" style={{ color: "var(--fg-2)" }}>
        This setup link is for another account. Sign out of your current account to continue.
      </p>
      <form method="post" onSubmit={handleSubmit} className="flex flex-col gap-4">
        {error && (
          <p role="alert" style={{ color: "var(--destructive)" }}>
            {error}
          </p>
        )}
        <AuthSubmitButton label="Sign out and continue" pending={pending} />
      </form>
    </>
  );
}
