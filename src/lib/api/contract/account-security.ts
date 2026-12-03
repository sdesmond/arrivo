import { z } from "zod";
import {
  TripDeletionAction,
  type MfaEnrollmentConfirmed,
  type MfaEnrollmentStart,
  type RecoveryCodesIssued,
  type SessionEnded,
} from "@/data/types";
import { isWithinSignInPasswordLimit } from "@/lib/validation-limits";
import { defineEndpoint } from "../endpoint";

/** Signs the user out on every device, this one included. The response clears the session cookie. */
const deviceParams = z.object({ id: z.uuid().toLowerCase() });

export const signOutEverywhere = defineEndpoint<SessionEnded>()({
  method: "DELETE",
  path: "/api/v1/me/sessions",
  params: z.object({}),
  body: z.strictObject({}),
});

/**
 * Removes one of the caller's trusted browsers. Removing the browser making the request ends this session (200); any
 * other id, foreign or unknown included, answers 204 without saying who owns it.
 */
export const removeTrustedDevice = defineEndpoint<SessionEnded | null>()({
  method: "DELETE",
  path: "/api/v1/me/devices/:id",
  params: deviceParams,
  body: z.strictObject({}),
  noContentWhenNull: true,
});

/** Bounded so bcrypt never sees junk; the password rules themselves are judged by the service. */
const passwordInput = (emptyMessage: string) =>
  z.string().min(1, emptyMessage).refine(isWithinSignInPasswordLimit, "Password is too long.");

/** Replaces the caller's password and ends this session, which clears the session cookie. */
export const changePassword = defineEndpoint<SessionEnded>()({
  method: "PUT",
  path: "/api/v1/me/password",
  params: z.object({}),
  body: z.strictObject({
    currentPassword: passwordInput("Enter your current password."),
    newPassword: passwordInput("Enter a new password."),
  }),
});

const deletionTripId = z.uuid().toLowerCase();
const deletionChoice = z.discriminatedUnion("action", [
  z.strictObject({
    tripId: deletionTripId,
    action: z.literal(TripDeletionAction.Delete),
  }),
  z.strictObject({
    tripId: deletionTripId,
    action: z.literal(TripDeletionAction.Transfer),
    newOwnerUserId: z.uuid().toLowerCase(),
  }),
]);

/** Deletes the caller's account after re-authentication and ends the session. */
export const deleteAccount = defineEndpoint<SessionEnded>()({
  method: "POST",
  path: "/api/v1/me/delete",
  params: z.object({}),
  body: z.strictObject({
    password: passwordInput("Enter your current password."),
    choices: z.array(deletionChoice),
  }),
});

/** Starts MFA setup: stores a pending secret and answers it with a QR code. Reachable while enrollment is forced. */
export const startMfaEnrollment = defineEndpoint<MfaEnrollmentStart>()({
  method: "POST",
  path: "/api/v1/me/mfa",
  params: z.object({}),
  body: z.strictObject({}),
});

/**
 * Turns MFA on with a code from the pending secret. The session ends in the same request, so the one-time recovery
 * codes come back with `redirectTo`. Reachable while enrollment is forced.
 */
export const confirmMfaEnrollment = defineEndpoint<MfaEnrollmentConfirmed>()({
  method: "POST",
  path: "/api/v1/me/mfa/confirm",
  params: z.object({}),
  body: z.strictObject({ code: z.string().min(1, "Enter the code from your app.").max(32, "That code is too long.") }),
});

const secondFactorBody = z.strictObject({
  password: passwordInput("Enter your password."),
  code: z.string().min(1, "Enter the code from your app.").max(32, "That code is too long."),
});

/**
 * Replaces the recovery codes after the password and a second factor (an authenticator or recovery code). Answers the
 * new codes once; the session stays. Not idempotent: a stored replay would keep the plaintext codes.
 */
export const regenerateRecoveryCodes = defineEndpoint<RecoveryCodesIssued>()({
  method: "POST",
  path: "/api/v1/me/mfa/recovery-codes",
  params: z.object({}),
  body: secondFactorBody,
});

/** Turns MFA off after the password and a second factor and ends this session. Refused while MFA is required. */
export const disableMfa = defineEndpoint<SessionEnded>()({
  method: "POST",
  path: "/api/v1/me/mfa/disable",
  params: z.object({}),
  body: secondFactorBody,
});
