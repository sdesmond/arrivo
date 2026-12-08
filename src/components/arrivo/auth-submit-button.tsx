"use client";

import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";

interface AuthSubmitButtonProps {
  label: string;
  /** For a form that submits through its own handler, where useFormStatus sees nothing. */
  pending?: boolean;
  disabled?: boolean;
}

export function AuthSubmitButton({ label, pending = false, disabled }: AuthSubmitButtonProps) {
  const formStatus = useFormStatus();
  return (
    <Button
      type="submit"
      loading={pending || formStatus.pending}
      disabled={disabled}
      className="h-11 w-full rounded-lg px-4 font-medium"
      style={{ background: "var(--accent-brand)", color: "var(--fg-on-accent)" }}
    >
      {label}
    </Button>
  );
}
