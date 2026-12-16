"use client";

import { useEffect, useRef, useState } from "react";
import type { PasswordResetStatus } from "@/data/types";
import { api, ApiClientError } from "@/lib/api/client";
import { getPasswordReset } from "@/lib/api/contract/password-reset";
import { PasswordResetForm } from "./form";

type ResetPageState = PasswordResetStatus | { state: "loading" } | { state: "failed"; message: string };

export default function PasswordResetPage() {
  const [status, setStatus] = useState<ResetPageState>({ state: "loading" });
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    api(getPasswordReset, { params: {}, body: {} }).then(
      (result) => {
        if (current) setStatus(result);
      },
      (error: unknown) => {
        if (!current) return;
        setStatus({
          state: "failed",
          message: error instanceof ApiClientError ? error.message : "Something went wrong. Try again.",
        });
      }
    );
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    heading.current?.focus();
  }, [status]);

  if (status.state === "loading")
    return (
      <p role="status" style={{ color: "var(--fg-2)" }}>
        Checking your reset link…
      </p>
    );

  if (status.state === "unavailable")
    return (
      <>
        <h1 ref={heading} tabIndex={-1} className="mb-2 text-xl font-semibold">
          Reset link unavailable
        </h1>
        <p style={{ color: "var(--fg-2)" }}>This reset link can&apos;t be used. Ask an administrator for a new one.</p>
      </>
    );

  return (
    <>
      <h1 ref={heading} tabIndex={-1} className="mb-2 text-xl font-semibold">
        Reset password
      </h1>
      <p className="mb-4" style={{ color: "var(--fg-2)" }}>
        Choose a new password. You will sign in again after saving it.
      </p>
      {status.state === "ready" ? (
        <PasswordResetForm policy={status.policy} onUnavailable={() => setStatus({ state: "unavailable" })} />
      ) : (
        <p role="alert" style={{ color: "var(--destructive)" }}>
          {status.message}
        </p>
      )}
    </>
  );
}
