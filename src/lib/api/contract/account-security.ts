import { z } from "zod";
import type { SessionEnded } from "@/data/types";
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
