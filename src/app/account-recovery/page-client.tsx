"use client";

import { useEffect, useRef, useState } from "react";
import type { AdminRecoveryStatus } from "@/data/types";
import { api, ApiClientError } from "@/lib/api/client";
import { getAdminRecovery } from "@/lib/api/contract/admin-recovery";
import { AdminRecoveryForm } from "./form";

type RecoveryPageState = AdminRecoveryStatus | { state: "loading" } | { state: "failed"; message: string };

export function AdminRecoveryPageClient() {
  const [status, setStatus] = useState<RecoveryPageState>({ state: "loading" });
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    api(getAdminRecovery, { params: {}, body: {} }).then(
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
        Checking your recovery link…
      </p>
    );

  if (status.state === "unavailable")
    return (
      <>
        <h1 ref={heading} tabIndex={-1} className="mb-2 text-xl font-semibold">
          Recovery link unavailable
        </h1>
        <p style={{ color: "var(--fg-2)" }}>
          This recovery link can&apos;t be used. Ask the server operator for a new one.
        </p>
      </>
    );

  if (status.state === "ready") {
    return (
      <AdminRecoveryForm
        headingRef={heading}
        policy={status.policy}
        secret={status.secret}
        qrDataUrl={status.qrDataUrl}
        onUnavailable={() => setStatus({ state: "unavailable" })}
      />
    );
  }

  return (
    <>
      <h1 ref={heading} tabIndex={-1} className="mb-2 text-xl font-semibold">
        Recover account
      </h1>
      <p role="alert" style={{ color: "var(--destructive)" }}>
        {status.message}
      </p>
    </>
  );
}
