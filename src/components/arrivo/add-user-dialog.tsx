"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { adminFailure, type AdminFailure } from "@/lib/api/admin-failure";
import { api } from "@/lib/api/client";
import { addAdminUser, checkUsernameAvailability } from "@/lib/api/contract/admin";
import { normalizeUsername, validateUsername } from "@/lib/username";
import { Button } from "@/components/ui/button";
import { SetupLinkResult } from "./setup-link-result";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, Section as FieldGroup } from "./form-section";

/** `setupUrl` is the only copy of the link; it lives in state until the dialog closes. */
interface AddedUser {
  userId: string;
  username: string;
  setupUrl: string;
  expiresAt: string;
}

interface AddUserDialogProps {
  triggerLabel?: string;
}

const GENERIC_MESSAGE = "Couldn't create the account. Try again.";

/** Whether the refusal says the admin's view is out of date, so Users should be refreshed. */
function refreshesUsers(failure: AdminFailure): boolean {
  if (failure.kind === "forbidden") return true;
  return (
    failure.kind === "unavailable" && (failure.error.code === "app_unavailable" || failure.error.code === "retry_later")
  );
}

/** The field message for a definite refusal, or undefined when the outcome is unknown and the account must be checked. */
function refusalMessage(failure: AdminFailure): string | undefined {
  if (failure.kind === "conflict" || failure.kind === "stale") return "That username is already taken.";
  if (failure.kind === "invalid" && failure.error.code === "validation_failed")
    return failure.error.fields?.username?.[0] ?? "Enter a valid username.";
  if (failure.kind === "unavailable" && failure.error.code === "origin_unavailable") return failure.error.message;
  return refreshesUsers(failure) ? GENERIC_MESSAGE : undefined;
}

export function AddUserDialog({ triggerLabel = "Add User" }: AddUserDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [errorMessage, setErrorMessage] = useState<string>();
  const [result, setResult] = useState<AddedUser | null>(null);
  const [phase, setPhase] = useState<"form" | "creating" | "checking" | "found" | "absent" | "uncertain">("form");
  const [isPending, startTransition] = useTransition();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const busy = isPending || phase === "creating" || phase === "checking";
  const locked = busy || phase === "uncertain" || phase === "found";

  useEffect(() => {
    if (result) headingRef.current?.focus();
  }, [result]);

  function changeOpen(nextOpen: boolean) {
    if (!nextOpen && busy) return;
    setOpen(nextOpen);
    setResult(null);
    setErrorMessage(undefined);
    if (phase !== "uncertain") {
      setUsername("");
      setPhase("form");
    }
  }

  async function checkAccount(name: string) {
    setPhase("checking");
    setErrorMessage(undefined);
    let exists;
    try {
      exists = !(await api(checkUsernameAvailability, { params: {}, body: { username: name } })).available;
    } catch (error) {
      const failure = adminFailure(error);
      if (failure.kind === "signed-out") {
        router.push(failure.path);
        return;
      }
      setPhase("uncertain");
      return;
    }
    setPhase(exists ? "found" : "absent");
    if (exists) router.refresh();
  }

  function createAccount() {
    if (locked || result) return;
    const name = normalizeUsername(username);
    const validationError = validateUsername(name);
    setErrorMessage(validationError ?? undefined);
    if (validationError) return;
    setUsername(name);
    setPhase("creating");
    startTransition(async () => {
      let outcome: AddedUser;
      try {
        outcome = await api(addAdminUser, { params: {}, body: { username: name } });
      } catch (error) {
        const failure = adminFailure(error);
        if (failure.kind === "signed-out") {
          router.push(failure.path);
          return;
        }
        const message = refusalMessage(failure);
        if (message === undefined) {
          // The response is unknown (lost, timed out or a server error): learn whether the account exists.
          await checkAccount(name);
          return;
        }
        setPhase("form");
        setErrorMessage(message);
        if (refreshesUsers(failure)) router.refresh();
        return;
      }
      setPhase("form");
      setResult(outcome);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger render={<Button className="h-11">{triggerLabel}</Button>} />
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle ref={headingRef} tabIndex={-1}>
            {result ? "Account created. Share this setup link." : "Add User"}
          </DialogTitle>
          <DialogDescription>
            {result
              ? "This link is shown once. Share it with this person so they can set up their account."
              : "Create an account and share its setup link."}
          </DialogDescription>
        </DialogHeader>
        {result ? (
          <SetupLinkResult username={result.username} expiresAt={result.expiresAt} setupUrl={result.setupUrl} />
        ) : (
          <form
            id="add-user-form"
            onSubmit={(event) => {
              event.preventDefault();
              createAccount();
            }}
          >
            <FieldGroup>
              <Field label="Username" htmlFor="add-user-username" error={errorMessage}>
                <Input
                  id="add-user-username"
                  className="h-11"
                  value={username}
                  disabled={locked}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={!!errorMessage}
                  aria-describedby={errorMessage ? "add-user-username-error" : undefined}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    setErrorMessage(undefined);
                    setPhase("form");
                  }}
                />
              </Field>
            </FieldGroup>
            {phase === "checking" && <p role="status">Checking current account state…</p>}
            {phase === "found" && (
              <p role="status">Account exists; link unavailable. Review Users before continuing.</p>
            )}
            {phase === "absent" && <p role="status">No account found. You can retry creation.</p>}
            {phase === "uncertain" && (
              <p role="status">Result uncertain. Check again before trying to create this account.</p>
            )}
          </form>
        )}
        <DialogFooter>
          <Button variant="outline" className="h-11" disabled={busy} onClick={() => changeOpen(false)}>
            {result || phase === "found" ? "Close" : "Cancel"}
          </Button>
          {!result &&
            phase !== "found" &&
            (phase === "uncertain" ? (
              <Button className="h-11" onClick={() => startTransition(() => checkAccount(normalizeUsername(username)))}>
                Check again
              </Button>
            ) : (
              <Button className="h-11" type="submit" form="add-user-form" loading={busy}>
                {phase === "absent" ? "Retry creation" : "Create account"}
              </Button>
            ))}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
