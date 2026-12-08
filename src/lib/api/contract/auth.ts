import { z } from "zod";
import { SessionClient, type SignInResult } from "@/data/types";
import { defineEndpoint } from "../endpoint";

/**
 * Password sign-in. The username and password are deliberately not constrained here: the credential check judges empty
 * and oversize input itself, so each is recorded as a failed sign-in and answered like any other wrong password.
 */
export const createSession = defineEndpoint<SignInResult>()({
  method: "POST",
  path: "/api/v1/auth/session",
  params: z.object({}),
  body: z.strictObject({
    client: z.literal(SessionClient.Web),
    username: z.string(),
    password: z.string(),
    keepSignedIn: z.boolean().optional(),
  }),
});
