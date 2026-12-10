"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SessionClient, type AccountSetupResult, type PasswordPolicy } from "@/data/types";
import { api, ApiClientError } from "@/lib/api/client";
import { completeAccountSetup } from "@/lib/api/contract/account-setup";
import { AuthSubmitButton } from "./auth-submit-button";
import { PasswordRequirements } from "./password-requirements";
import { ArrivoBrand } from "./arrivo-brand";
import { signInError } from "./mfa-code-form";

interface AccountSetupDialogProps {
  username: string;
  /** Rules read with the link status; a refused password returns the current ones. */
  policy: PasswordPolicy;
  /** The link died since the page loaded: nothing was saved. */
  onUnavailable: () => void;
  /** Another account is signed in on this browser: the page reads the status again. */
  onConflict: () => void;
  /** Defaults to a full load of /trips, or /sign-in when only the sign-in after saving was refused. */
  onFinished?: (result: AccountSetupResult) => void;
}

type SetupField = "name" | "password" | "confirmPassword";

interface SetupFailure {
  error: string;
  field: SetupField;
  policy?: PasswordPolicy;
}

const FIELD_ORDER: SetupField[] = ["name", "password", "confirmPassword"];

function leave({ signedIn }: AccountSetupResult) {
  // A full load on purpose: the router cache holds what was rendered for a signed-out visitor.
  window.location.assign(signedIn ? "/trips" : "/sign-in");
}

const ignoreDismissal = () => {};
const INPUT_CLASS = "h-11 rounded-lg border px-3";
const INPUT_STYLE = { borderColor: "var(--line)", background: "var(--surface)" };

// Non-dismissable on purpose: nothing behind it is reachable until the password is saved.
export function AccountSetupDialog({
  username,
  policy,
  onUnavailable,
  onConflict,
  onFinished = leave,
}: AccountSetupDialogProps) {
  const [state, setState] = useState<SetupFailure>();
  const [pending, setPending] = useState(false);
  const [password, setPassword] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!state) return;
    const target = { name: nameRef, password: passwordRef, confirmPassword: confirmRef }[state.field];
    target.current?.focus();
  }, [state]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setState(undefined);
    setPending(true);
    try {
      const result = await api(completeAccountSetup, {
        params: {},
        body: {
          client: SessionClient.Web,
          name: String(formData.get("name") ?? ""),
          password: String(formData.get("password") ?? ""),
          confirmPassword: String(formData.get("confirmPassword") ?? ""),
        },
      });
      // Saved: the button stays busy until the browser has left the page.
      return onFinished(result);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 404) return onUnavailable();
      if (error instanceof ApiClientError && error.status === 409) return onConflict();
      const refused = error instanceof ApiClientError ? FIELD_ORDER.find((field) => error.fields?.[field]) : undefined;
      setState({
        error: signInError(error),
        field: refused ?? "password",
        policy: error instanceof ApiClientError ? error.policy : undefined,
      });
    }
    setPending(false);
  }

  const invalid = (field: string) => (state?.field === field ? true : undefined);
  const describedBy = (field: string) => (state?.field === field ? "account-setup-error" : undefined);

  return (
    <Dialog open onOpenChange={ignoreDismissal} disablePointerDismissal>
      <DialogContent showCloseButton={false} aria-describedby="account-setup-description">
        <div className="mb-8 flex justify-center">
          <ArrivoBrand size={80} />
        </div>
        <DialogHeader>
          <DialogTitle>Set up your account</DialogTitle>
          <DialogDescription id="account-setup-description">
            Choose a name and password to finish setting up your account. A password is required before you can use
            Arrivo.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          {state && (
            <p id="account-setup-error" role="alert" style={{ color: "var(--destructive)" }}>
              {state.error}
            </p>
          )}
          <div className="flex flex-col gap-1">
            <span>Username</span>
            <span className="flex min-h-11 items-center font-medium" style={{ color: "var(--fg)" }}>
              {username}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="account-setup-name">Name</label>
            <input
              ref={nameRef}
              id="account-setup-name"
              name="name"
              type="text"
              required
              autoComplete="name"
              className={INPUT_CLASS}
              style={INPUT_STYLE}
              aria-invalid={invalid("name")}
              aria-describedby={describedBy("name")}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="account-setup-password">Password</label>
            <input
              ref={passwordRef}
              id="account-setup-password"
              name="password"
              type="password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              className={INPUT_CLASS}
              style={INPUT_STYLE}
              aria-invalid={invalid("password")}
              aria-describedby={[describedBy("password"), "account-setup-requirements"].filter(Boolean).join(" ")}
            />
            <PasswordRequirements
              id="account-setup-requirements"
              password={password}
              policy={state?.policy ?? policy}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="account-setup-confirm-password">Confirm password</label>
            <input
              ref={confirmRef}
              id="account-setup-confirm-password"
              name="confirmPassword"
              type="password"
              required
              autoComplete="new-password"
              className={INPUT_CLASS}
              style={INPUT_STYLE}
              aria-invalid={invalid("confirmPassword")}
              aria-describedby={describedBy("confirmPassword")}
            />
          </div>
          <AuthSubmitButton label="Save and continue" pending={pending} />
        </form>
      </DialogContent>
    </Dialog>
  );
}
