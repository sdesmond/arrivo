"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { adminFailure } from "@/lib/api/admin-failure";
import { api } from "@/lib/api/client";
import { getSetupLinkTarget, issuePasswordReset } from "@/lib/api/contract/admin";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { SetupLinkResult } from "./setup-link-result";

const CHANGED_MESSAGE = "Could not generate a link. Refresh Users and try again.";

type ResetLink = { userId: string; username: string; resetUrl: string; expiresAt: string };

interface ResetPasswordDialogProps {
  userId: string;
  username: string;
}

export function ResetPasswordDialog({ userId, username }: ResetPasswordDialogProps) {
  const hydrated = useSyncExternalStore(
    /* istanbul ignore next */ () => /* istanbul ignore next */ () => {},
    () => true,
    () => false
  );
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<ResetLink | null>(null);
  const [phase, setPhase] = useState<"ready" | "uncertain" | "changed">("ready");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (result) heading.current?.focus();
  }, [result]);
  function changeOpen(next: boolean) {
    if (pending) return;
    setOpen(next);
    setResult(null);
    setError(undefined);
  }
  function generate() {
    if (pending || phase !== "ready") return;
    startTransition(async () => {
      try {
        setResult(await api(issuePasswordReset, { params: { id: userId }, body: {} }));
      } catch (thrown) {
        const failure = adminFailure(thrown);
        if (failure.kind === "signed-out") {
          router.push(failure.path);
          return;
        }
        if (failure.kind === "conflict" || failure.kind === "stale" || failure.kind === "forbidden") {
          setError(CHANGED_MESSAGE);
          setPhase("changed");
          router.refresh();
        } else if (failure.kind === "unavailable" && failure.error.code === "origin_unavailable") {
          setError(failure.error.message);
        } else if (
          failure.kind === "unavailable" &&
          (failure.error.code === "app_unavailable" || failure.error.code === "retry_later")
        ) {
          setError(CHANGED_MESSAGE);
        } else {
          setPhase("uncertain");
        }
      }
    });
  }
  function check() {
    startTransition(async () => {
      try {
        const state = await api(getSetupLinkTarget, { params: { id: userId }, body: {} });
        setPhase(state.state === "completed" ? "ready" : "changed");
        setError(
          state.state === "completed"
            ? "Previous result cannot be recovered. Generate a replacement link."
            : "Account changed. Refresh Users."
        );
        router.refresh();
      } catch (thrown) {
        const failure = adminFailure(thrown);
        if (failure.kind === "signed-out") router.push(failure.path);
        else setPhase("uncertain");
      }
    });
  }
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" className="h-11" disabled={!hydrated} aria-label={`Reset password: ${username}`}>
            Reset password
          </Button>
        }
      />
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle ref={heading} tabIndex={-1}>
            {result ? "Password reset link ready" : "Reset password"}
          </DialogTitle>
          <DialogDescription>
            {result
              ? "This link is shown once. Share it manually."
              : `Generate a one-hour password reset link for ${username}. Their password stays unchanged until they complete the reset.`}
          </DialogDescription>
        </DialogHeader>
        {result && (
          <SetupLinkResult username={result.username} expiresAt={result.expiresAt} setupUrl={result.resetUrl} />
        )}
        {error && <p role="alert">{error}</p>}
        {phase === "uncertain" && (
          <p role="status">Result uncertain. Check the account before generating a replacement.</p>
        )}
        <DialogFooter>
          <Button variant="outline" className="h-11" disabled={pending} onClick={() => changeOpen(false)}>
            {result || phase === "changed" ? "Close" : "Cancel"}
          </Button>
          {!result && phase !== "changed" && (
            <Button className="h-11" loading={pending} onClick={phase === "uncertain" ? check : generate}>
              {phase === "uncertain" ? "Check account" : "Generate link"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
