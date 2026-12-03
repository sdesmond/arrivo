import { z } from "zod";
import type { SessionEnded } from "@/data/types";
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
