"use client";

import { useState, useTransition, type ReactElement } from "react";
import { useRouter } from "next/navigation";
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
import { UserRole, type AppUserSummary } from "@/data/types";
import { authRedirectPath } from "@/lib/api/auth-redirect";
import { api, ApiClientError } from "@/lib/api/client";
import { changeUserRole } from "@/lib/api/contract/admin";

interface ChangeRoleDialogProps {
  user: AppUserSummary;
  onSuccess: (role: UserRole) => void;
  /** Trigger for uncontrolled use. Omit it and drive the dialog with `open`/`onOpenChange`. */
  children?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Where focus goes when the dialog closes; needed when there is no `children` trigger to return to. */
  getFocusTargetOnClose?: () => HTMLElement | null;
}

export function ChangeRoleDialog({
  user,
  onSuccess,
  children,
  open: controlledOpen,
  onOpenChange,
  getFocusTargetOnClose,
}: ChangeRoleDialogProps) {
  const router = useRouter();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  function setOpen(nextOpen: boolean) {
    setInternalOpen(nextOpen);
    onOpenChange?.(nextOpen);
  }
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const demoting = user.role === UserRole.Admin;
  const role = demoting ? UserRole.Member : UserRole.Admin;
  const action = demoting ? "Remove admin" : "Make admin";

  function handleConfirm() {
    setErrorMessage(null);
    startTransition(async () => {
      let result;
      try {
        result = await api(changeUserRole, { params: { id: user.id }, body: { role } });
      } catch (error) {
        const signInPath = authRedirectPath(error);
        if (signInPath) {
          router.push(signInPath);
          return;
        }
        const apiFailure = error instanceof ApiClientError ? error : undefined;
        setErrorMessage(apiFailure?.code === "conflict" ? apiFailure.message : "Couldn't save. Try again.");
        if (apiFailure?.code === "not_found" || apiFailure?.code === "forbidden") router.refresh();
        return;
      }
      setOpen(false);
      onSuccess(result.role);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && isPending) return;
        setOpen(nextOpen);
        setErrorMessage(null);
      }}
    >
      {children && <DialogTrigger render={children} />}
      <DialogContent
        showCloseButton={false}
        finalFocus={getFocusTargetOnClose ? () => getFocusTargetOnClose() ?? true : undefined}
      >
        <DialogHeader>
          <DialogTitle>
            {action} for {user.username}?
          </DialogTitle>
          <DialogDescription>
            {demoting
              ? `${user.username} will lose app management authority.`
              : `${user.username} will be able to manage this app.`}{" "}
            Admin authority does not grant access to private trips.
          </DialogDescription>
        </DialogHeader>
        {errorMessage && (
          <p role="alert" style={{ color: "var(--destructive)" }}>
            {errorMessage}
          </p>
        )}
        <DialogFooter>
          <Button
            className="h-11"
            variant="outline"
            autoFocus={demoting}
            disabled={isPending}
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>
          <Button className="h-11" loading={isPending} onClick={handleConfirm}>
            {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
