"use client";

import { useEffect, useRef, useState } from "react";
import type { AccountSetupResult, AccountSetupStatus } from "@/data/types";
import { api, ApiClientError } from "@/lib/api/client";
import { getAccountSetup } from "@/lib/api/contract/account-setup";
import { AccountSetupDialog } from "./account-setup-dialog";
import { AccountSetupSignOut } from "./account-setup-sign-out";
import { signInError } from "./mfa-code-form";

interface AccountSetupFlowProps {
  /** Passed to the form; defaults to leaving for /trips (or /sign-in). */
  onFinished?: (result: AccountSetupResult) => void;
}

type FlowState = { kind: "loading" } | { kind: "failed"; message: string } | AccountSetupStatus;

// The page cannot read the setup cookie (its path excludes the page), so the link's status is read here.
export function AccountSetupFlow({ onFinished }: AccountSetupFlowProps) {
  const [state, setState] = useState<FlowState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    api(getAccountSetup, { params: {}, body: {} }).then(
      (status) => current && setState(status),
      (error: unknown) => {
        if (!current) return;
        const message = error instanceof ApiClientError ? signInError(error) : "Something went wrong. Try again.";
        setState({ kind: "failed", message });
      }
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  // The dialog manages its own focus; every other state puts it on its heading.
  useEffect(() => {
    headingRef.current?.focus();
  }, [state]);

  const reread = () => {
    setState({ kind: "loading" });
    setAttempt((count) => count + 1);
  };

  if ("kind" in state) {
    if (state.kind === "loading")
      return (
        <p role="status" style={{ color: "var(--fg-2)" }}>
          Checking your setup link…
        </p>
      );
    return (
      <>
        <h1 ref={headingRef} className="mb-2 text-xl font-semibold" tabIndex={-1}>
          Set up your account
        </h1>
        <p role="alert" style={{ color: "var(--destructive)" }}>
          {state.message}
        </p>
      </>
    );
  }
  if (state.state === "ready")
    return (
      <AccountSetupDialog
        username={state.username}
        policy={state.policy}
        onUnavailable={() => setState({ state: "unavailable" })}
        onConflict={reread}
        onFinished={onFinished}
      />
    );
  if (state.state === "sign_out_required")
    return <AccountSetupSignOut onUnavailable={() => setState({ state: "unavailable" })} />;
  return (
    <>
      <h1 ref={headingRef} className="mb-2 text-xl font-semibold" tabIndex={-1}>
        Setup link unavailable
      </h1>
      <p style={{ color: "var(--fg-2)" }}>This setup link can&apos;t be used. Ask an administrator for a new one.</p>
    </>
  );
}
