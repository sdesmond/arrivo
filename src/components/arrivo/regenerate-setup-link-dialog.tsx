"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { adminFailure } from "@/lib/api/admin-failure";
import { api } from "@/lib/api/client";
import { getSetupLinkTarget, regenerateSetupLink } from "@/lib/api/contract/admin";
import type { SetupLinkTargetState } from "@/data/types";
import { Button } from "@/components/ui/button";
import { SetupLinkResult } from "./setup-link-result";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type NewSetupLink = { userId: string; username: string; setupUrl: string; expiresAt: string };

interface RegenerateSetupLinkDialogProps {
  userId: string;
  username: string;
}

export function RegenerateSetupLinkDialog({ userId, username }: RegenerateSetupLinkDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<NewSetupLink | null>(null);
  const [phase, setPhase] = useState<"ready" | "generating" | "checking" | "uncertain" | "reconciled" | "changed">(
    "ready"
  );
  const [errorMessage, setErrorMessage] = useState<string>();
  const [currentState, setCurrentState] = useState<SetupLinkTargetState>();
  const [isPending, startTransition] = useTransition();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const busy = isPending || phase === "generating" || phase === "checking";
  useEffect(() => {
    if (result) headingRef.current?.focus();
  }, [result]);

  function changeOpen(nextOpen: boolean) {
    if (!nextOpen && busy) return;
    setOpen(nextOpen);
    setResult(null);
    setErrorMessage(undefined);
    // A lost result cannot be cleared by closing. Only a successful authoritative read unlocks issuance.
  }
  async function checkAccount() {
    setPhase("checking");
    try {
      const state = await api(getSetupLinkTarget, { params: { id: userId }, body: {} });
      setCurrentState(state);
      setPhase(state.state === "unfinished" ? "reconciled" : "changed");
      if (state.state !== "unfinished") toast.info("Account changed. Users has been refreshed.");
      router.refresh();
    } catch (error) {
      setPhase("uncertain");
      const failure = adminFailure(error);
      if (failure.kind === "signed-out") router.push(failure.path);
    }
  }
  function refuse(message: string) {
    setErrorMessage(message);
    setPhase("changed");
    toast.info(
      message === "Admin access changed. Users has been refreshed."
        ? message
        : "Account changed. Users has been refreshed."
    );
    router.refresh();
  }
  function generate() {
    if (busy || result || phase === "uncertain" || phase === "changed") return;
    setPhase("generating");
    setErrorMessage(undefined);
    startTransition(async () => {
      let outcome;
      try {
        outcome = await api(regenerateSetupLink, { params: { id: userId }, body: {} });
      } catch (error) {
        const failure = adminFailure(error);
        if (failure.kind === "signed-out") {
          setPhase("ready");
          router.push(failure.path);
          return;
        }
        if (failure.kind === "conflict" || failure.kind === "stale") {
          refuse("Account changed. Users has been refreshed; no further link can be generated here.");
        } else if (failure.kind === "forbidden") {
          refuse("Admin access changed. Users has been refreshed.");
        } else if (failure.kind === "unavailable" && failure.error.code === "origin_unavailable") {
          setPhase("ready");
          setErrorMessage(failure.error.message);
        } else if (
          failure.kind === "unavailable" &&
          (failure.error.code === "app_unavailable" || failure.error.code === "retry_later")
        ) {
          setPhase("ready");
          setErrorMessage("Couldn't generate a link. Try again.");
        } else await checkAccount();
        return;
      }
      setPhase("ready");
      setResult(outcome);
      router.refresh();
    });
  }
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" className="h-11" aria-label={`Generate new link: ${username}`}>
            Generate new link
          </Button>
        }
      />
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle ref={headingRef} tabIndex={-1}>
            {result ? "New setup link ready" : "Generate new setup link"}
          </DialogTitle>
          <DialogDescription>
            {result
              ? "This link is shown once. Share it so this person can finish account setup."
              : `Replace the setup link for ${username}. Previous links and open setup flows will stop working.`}
          </DialogDescription>
        </DialogHeader>
        {result ? (
          <SetupLinkResult username={result.username} expiresAt={result.expiresAt} setupUrl={result.setupUrl} />
        ) : (
          <>
            {errorMessage && <p role="alert">{errorMessage}</p>}
            {phase === "checking" && <p role="status">Checking current account state…</p>}
            {phase === "uncertain" && (
              <p role="status">Result uncertain. Check again before generating another link.</p>
            )}
            {phase === "changed" && !errorMessage && (
              <p role="status">Account changed. Users has been refreshed; no further link can be generated here.</p>
            )}
            {phase === "reconciled" && (
              <p role="status">
                Account still needs setup. Previous result cannot be recovered. Generate a replacement link
                deliberately.
                {currentState?.setupExpiresAt && (
                  <>
                    {" "}
                    Current expiry:{" "}
                    <time dateTime={currentState.setupExpiresAt}>
                      {new Date(currentState.setupExpiresAt).toLocaleString()}
                    </time>
                    .
                  </>
                )}
              </p>
            )}
          </>
        )}
        <DialogFooter>
          <Button variant="outline" className="h-11" disabled={busy} onClick={() => changeOpen(false)}>
            {result || phase === "changed" ? "Close" : "Cancel"}
          </Button>
          {!result &&
            phase !== "changed" &&
            (phase === "uncertain" ? (
              <Button className="h-11" onClick={() => startTransition(checkAccount)}>
                Check again
              </Button>
            ) : (
              <Button className="h-11" loading={busy} onClick={generate}>
                {phase === "reconciled" ? "Generate replacement link" : "Generate new link"}
              </Button>
            ))}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
