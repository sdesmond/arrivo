"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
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
import type { AdminDeletionPreview } from "@/data/types";
import { adminFailure } from "@/lib/api/admin-failure";
import { sessionEndedPath } from "@/lib/api/auth-redirect";
import { api } from "@/lib/api/client";
import { deleteAdminAccount, previewAdminDeletion } from "@/lib/api/contract/admin";

interface DeleteAccountDialogProps {
  userId: string;
  username: string;
  setupComplete: boolean;
  isCurrentUser: boolean;
  /** Where focus goes once the row, and so the trigger, is gone. */
  getFocusTargetAfterDelete?: () => HTMLElement | null;
}

type ReviewState =
  { status: "loading" } | { status: "failed" } | { status: "ready"; preview: AdminDeletionPreview; changed: boolean };

// Module-level so the ref identity is stable and focus moves only when the dialog opens.
function focusOnMount(node: HTMLButtonElement | null) {
  node?.focus();
}

const FORBIDDEN_MESSAGE = "Admin access changed. Users has been refreshed.";
const LAST_ADMIN_MESSAGE = "This is the only finished admin account. Make another user an admin first.";
const CHANGED_MESSAGE = "Account changed. Users has been refreshed.";

/** The message for a refusal that says the list is out of date, or undefined for any other failure. */
function refreshMessage(error: unknown): string | undefined {
  const { kind } = adminFailure(error);
  if (kind === "forbidden") return FORBIDDEN_MESSAGE;
  if (kind === "stale") return CHANGED_MESSAGE;
  return kind === "conflict" ? LAST_ADMIN_MESSAGE : undefined;
}

/** No response, a server error or an unreadable answer says nothing about whether the deletion committed. */
function isLost(error: unknown): boolean {
  const failure = adminFailure(error);
  return failure.kind === "unexpected" || failure.error.status === 0 || failure.error.code === "server_error";
}

function pluralTrips(count: number): string {
  return `${count} ${count === 1 ? "trip" : "trips"}`;
}

interface OutcomeSummaryProps {
  preview: AdminDeletionPreview;
}

function OutcomeSummary({ preview }: OutcomeSummaryProps) {
  const { transferredTripCount, deletedTripCount } = preview;
  if (transferredTripCount === 0 && deletedTripCount === 0) return null;
  return (
    <ul className="list-disc pl-5">
      {transferredTripCount > 0 && (
        <li>{pluralTrips(transferredTripCount)} will pass to the earliest manager or editor on each.</li>
      )}
      {deletedTripCount > 0 && <li>{pluralTrips(deletedTripCount)} with no manager or editor left will be deleted.</li>}
    </ul>
  );
}

export function DeleteAccountDialog({
  userId,
  username,
  setupComplete,
  isCurrentUser,
  getFocusTargetAfterDelete,
}: DeleteAccountDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState<ReviewState>({ status: "loading" });
  const [errorMessage, setErrorMessage] = useState<string>();
  const [isPending, startTransition] = useTransition();
  const requestId = useRef(0);
  const deleted = useRef(false);

  // The list changed under the admin: show Users as it now is and say why, instead of guessing at success.
  function closeAndRefresh(message: string) {
    toast.info(message);
    router.refresh();
    setOpen(false);
  }

  // The row was drawn for a pending or a completed account. If it is now the other, the admin never reviewed
  // what is about to happen, so show Users as it now is instead of a review under the wrong heading.
  function showReview(nextPreview: AdminDeletionPreview, changed: boolean) {
    if (nextPreview.setupComplete !== setupComplete) {
      closeAndRefresh(CHANGED_MESSAGE);
      return;
    }
    setReview({ status: "ready", preview: nextPreview, changed });
  }

  async function loadReview() {
    const current = ++requestId.current;
    setReview({ status: "loading" });
    setErrorMessage(undefined);
    let nextPreview: AdminDeletionPreview;
    try {
      nextPreview = await api(previewAdminDeletion, { params: { id: userId }, body: {} });
    } catch (error) {
      if (current !== requestId.current) return;
      const failure = adminFailure(error);
      if (failure.kind === "signed-out") {
        router.push(failure.path);
        return;
      }
      const message = refreshMessage(error);
      if (message) closeAndRefresh(message);
      else setReview({ status: "failed" });
      return;
    }
    if (current !== requestId.current) return;
    showReview(nextPreview, false);
  }

  function changeOpen(nextOpen: boolean) {
    if (!nextOpen && isPending) return;
    setOpen(nextOpen);
    setErrorMessage(undefined);
    if (nextOpen) void loadReview();
    else requestId.current++;
  }

  // The outcomes moved and nothing was written: read the new one so the admin confirms it, not the old one.
  async function reviewChangedOutcome() {
    try {
      showReview(await api(previewAdminDeletion, { params: { id: userId }, body: {} }), true);
    } catch (error) {
      const failure = adminFailure(error);
      if (failure.kind === "signed-out") router.push(failure.path);
      else closeAndRefresh(CHANGED_MESSAGE);
    }
  }

  function confirmDelete() {
    if (isPending || review.status !== "ready") return;
    const { preview } = review;
    setErrorMessage(undefined);
    startTransition(async () => {
      try {
        const result = await api(deleteAdminAccount, {
          params: { id: userId },
          body: { fingerprint: preview.fingerprint },
        });
        deleted.current = true;
        const signedOutTo = sessionEndedPath(result);
        if (signedOutTo) {
          // An admin who deleted their own account has no session left.
          router.push(signedOutTo);
        } else {
          router.refresh();
        }
        setOpen(false);
      } catch (error) {
        if (isLost(error)) {
          // The response is unknown: never claim success, show Users as it now is.
          toast.info("Couldn't confirm the deletion. Review Users.");
          router.refresh();
          setOpen(false);
          return;
        }
        const failure = adminFailure(error);
        if (failure.kind === "signed-out") {
          router.push(failure.path);
          return;
        }
        if (failure.kind === "stale") {
          await reviewChangedOutcome();
          return;
        }
        const message = refreshMessage(error);
        if (message) {
          closeAndRefresh(message);
          return;
        }
        setErrorMessage("Couldn't delete the account. Try again.");
      }
    });
  }

  const ready = review.status === "ready" ? review : undefined;
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="icon-lg"
            title="Delete account"
            aria-label={`Delete account: ${username}`}
            style={{ color: "var(--fg-2)" }}
          >
            <Trash2 strokeWidth={1.5} aria-hidden="true" />
          </Button>
        }
      />
      <DialogContent
        showCloseButton={false}
        finalFocus={() => (deleted.current ? (getFocusTargetAfterDelete?.() ?? undefined) : true)}
      >
        <DialogHeader>
          <DialogTitle>{setupComplete ? "Delete account" : "Delete unfinished account"}</DialogTitle>
          <DialogDescription>Are you sure you want to delete {username}? This can&apos;t be undone.</DialogDescription>
        </DialogHeader>
        {/* One persistent live region, so the outcome is announced when it replaces the loading line. The loading
            line is screen-reader only: sighted users would see it flash for the moment the review takes. */}
        <div role="status" className="empty:hidden" style={{ color: "var(--fg)" }}>
          {review.status === "loading" && <p className="sr-only">Checking what deleting {username} changes…</p>}
          {ready && <OutcomeSummary preview={ready.preview} />}
        </div>
        {isCurrentUser && <p style={{ color: "var(--fg)" }}>This is your account. You will be signed out.</p>}
        {review.status === "failed" && <p role="alert">Couldn&apos;t check what deleting this account changes.</p>}
        {ready?.changed && (
          <p role="alert">Trips changed since you reviewed them. Check the new outcome, then confirm again.</p>
        )}
        {errorMessage && <p role="alert">{errorMessage}</p>}
        <DialogFooter>
          <Button
            ref={focusOnMount}
            variant="outline"
            className="h-11"
            disabled={isPending}
            onClick={() => changeOpen(false)}
          >
            Cancel
          </Button>
          {review.status === "failed" && (
            <Button variant="outline" className="h-11" onClick={() => void loadReview()}>
              Try again
            </Button>
          )}
          <Button className="h-11" loading={isPending} disabled={!ready} onClick={confirmDelete}>
            Delete account
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
