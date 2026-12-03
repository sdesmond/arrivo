import { z } from "zod";
import type { SessionEnded } from "@/data/types";
import { defineEndpoint } from "../endpoint";

/** Signs the user out on every device, this one included. The response clears the session cookie. */
export const signOutEverywhere = defineEndpoint<SessionEnded>()({
  method: "DELETE",
  path: "/api/v1/me/sessions",
  params: z.object({}),
  body: z.strictObject({}),
});
