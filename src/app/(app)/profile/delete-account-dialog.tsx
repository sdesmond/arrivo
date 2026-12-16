"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Field } from "@/components/arrivo/form-section";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TripDeletionAction } from "@/data/types";
import type { AccountDeletionTrip, TripDeletionChoice } from "@/data/types";
import { clampSignInPassword } from "@/lib/validation-limits";
import { api, ApiClientError } from "@/lib/api/client";
import { authRedirectPath, sessionEndedPath } from "@/lib/api/auth-redirect";
import { deleteAccount } from "@/lib/api/contract/account-security";

// User ids are UUIDs, so this can never collide with a collaborator option.
const DELETE_TRIP_VALUE = "delete-trip";

interface DeleteAccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sharedTrips: AccountDeletionTrip[];
}

// A pick survives a refresh only while that person is still on the trip; otherwise the new suggestion wins.
function resolveChoiceValue(trip: AccountDeletionTrip, picked: string | undefined): string {
  if (picked === DELETE_TRIP_VALUE) return picked;
  if (picked && trip.collaborators.some((collaborator) => collaborator.userId === picked)) return picked;
  return trip.suggestedHeirUserId;
}

function choiceLabel(trip: AccountDeletionTrip, value: string): string {
  const heir = trip.collaborators.find((collaborator) => collaborator.userId === value);
  return heir ? `Transfer to ${heir.name} · ${heir.role}` : "Delete this trip";
}

export function DeleteAccountDialog({ open, onOpenChange, sharedTrips }: DeleteAccountDialogProps) {
  const router = useRouter();
  const [pickedByTripId, setPickedByTripId] = useState<Record<string, string>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [passwordInvalid, setPasswordInvalid] = useState(false);
  const [isPending, startTransition] = useTransition();

  function buildChoices(): TripDeletionChoice[] {
    return sharedTrips.map((trip) => {
      const value = resolveChoiceValue(trip, pickedByTripId[trip.tripId]);
      return value === DELETE_TRIP_VALUE
        ? { tripId: trip.tripId, action: TripDeletionAction.Delete }
        : { tripId: trip.tripId, action: TripDeletionAction.Transfer, newOwnerUserId: value };
    });
  }

  // The typed password must not outlive the dialog: closing wipes it, and so does a failed attempt.
  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setCurrentPassword("");
      setPasswordInvalid(false);
      setErrorMessage(null);
    }
    onOpenChange(nextOpen);
  }

  function handleConfirm() {
    if (!currentPassword) return;
    setErrorMessage(null);
    setPasswordInvalid(false);
    startTransition(async () => {
      try {
        const result = await api(deleteAccount, {
          params: {},
          body: { choices: buildChoices(), password: currentPassword },
        });
        // A 200 means the account is gone, whatever the body says.
        router.push(sessionEndedPath(result) ?? "/sign-in");
      } catch (error) {
        // A 200 whose body is not JSON throws, but the account is gone all the same.
        const unreadableSuccess = error instanceof ApiClientError && error.status === 200;
        const authPath = unreadableSuccess ? "/sign-in" : authRedirectPath(error);
        if (authPath) {
          router.push(authPath);
          return;
        }
        if (!(error instanceof ApiClientError)) throw error;
        const passwordError = error.fields?.password?.[0];
        const invalidPassword = !!passwordError || error.code === "locked_out";
        setErrorMessage(passwordError ?? error.message);
        setPasswordInvalid(invalidPassword);
        if (invalidPassword) setCurrentPassword("");
        if (error.stale) router.refresh();
      }
    });
  }

  const hasSharedTrips = sharedTrips.length > 0;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Delete account?</DialogTitle>
          <DialogDescription>Your account will be deleted. This can&apos;t be undone.</DialogDescription>
        </DialogHeader>

        {hasSharedTrips && (
          <section aria-labelledby="delete-account-shared-heading" className="flex flex-col gap-2">
            <h3
              id="delete-account-shared-heading"
              className="font-medium tracking-wide uppercase"
              style={{ color: "var(--fg-2)", fontSize: "calc(11px * var(--font-scale))" }}
            >
              Shared trips — choose who takes over
            </h3>
            <ul
              className="flex flex-col overflow-y-auto rounded-lg"
              style={{ border: "1px solid var(--line)", maxHeight: "50vh" }}
            >
              {sharedTrips.map((trip, index) => {
                const value = resolveChoiceValue(trip, pickedByTripId[trip.tripId]);
                const nameId = `delete-account-trip-${trip.tripId}`;
                const membersId = `${nameId}-members`;
                return (
                  <li
                    key={trip.tripId}
                    className="flex flex-col gap-2 p-3"
                    style={index > 0 ? { borderTop: "1px solid var(--line)" } : undefined}
                  >
                    <p style={{ color: "var(--fg)", fontSize: "calc(14px * var(--font-scale))" }}>
                      <span id={nameId} className="font-medium">
                        {trip.name}
                      </span>{" "}
                      <span style={{ color: "var(--fg-3)" }}>
                        · <span id={membersId}>{trip.memberCount} people</span>
                      </span>
                    </p>
                    <Select
                      value={value}
                      disabled={isPending}
                      onValueChange={(nextValue) =>
                        setPickedByTripId((previous) => ({ ...previous, [trip.tripId]: nextValue as string }))
                      }
                    >
                      <SelectTrigger aria-labelledby={nameId} aria-describedby={membersId} className="h-11 w-full">
                        <SelectValue>{choiceLabel(trip, value)}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {trip.collaborators.map((collaborator) => (
                          <SelectItem key={collaborator.userId} value={collaborator.userId}>
                            {choiceLabel(trip, collaborator.userId)}
                          </SelectItem>
                        ))}
                        <SelectSeparator />
                        <SelectItem value={DELETE_TRIP_VALUE} style={{ color: "var(--destructive)" }}>
                          <Trash2 size={14} strokeWidth={1.5} aria-hidden />
                          Delete this trip
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    {value === DELETE_TRIP_VALUE && (
                      <p style={{ color: "var(--destructive)", fontSize: "calc(12px * var(--font-scale))" }}>
                        Everyone on this trip will lose access.
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <p style={{ color: "var(--fg-3)", fontSize: "calc(13px * var(--font-scale))" }}>
          {hasSharedTrips
            ? "New owners become managers. Pending invites you sent will be cancelled."
            : "Pending invites you sent will be cancelled."}
        </p>

        <Field label="Current password" htmlFor="delete-account-password">
          <Input
            id="delete-account-password"
            className="h-11"
            type="password"
            value={currentPassword}
            // No `maxLength`: it counts UTF-16 units, the cap counts characters.
            disabled={isPending}
            autoComplete="current-password"
            aria-invalid={passwordInvalid || undefined}
            onChange={(event) => setCurrentPassword(clampSignInPassword(event.target.value))}
            onKeyDown={(event) => {
              if (event.key === "Enter") handleConfirm();
            }}
          />
        </Field>

        {errorMessage && (
          <p role="alert" style={{ color: "var(--destructive)", fontSize: "calc(13px * var(--font-scale))" }}>
            {errorMessage}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={isPending} autoFocus>
            Cancel
          </Button>
          <Button variant="destructive" onClick={handleConfirm} loading={isPending} disabled={!currentPassword}>
            Delete account
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
