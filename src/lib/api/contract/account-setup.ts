import { z } from "zod";
import { SessionClient, type AccountSetupResult, type AccountSetupStatus } from "@/data/types";
import { defineEndpoint } from "../endpoint";

/**
 * What the setup link in this browser's cookie allows. Public: the cookie is the credential, and every unusable link
 * is the same `unavailable` answer. Never consumes or extends the link.
 */
export const getAccountSetup = defineEndpoint<AccountSetupStatus>()({
  method: "GET",
  path: "/api/v1/account-setup",
  params: z.object({}),
  body: z.strictObject({}),
});

/**
 * Finishes setup: saves the name and password, consumes the link and signs the browser in. Every field is
 * unconstrained here: the service judges and words each, so the form shows the messages it always did.
 */
export const completeAccountSetup = defineEndpoint<AccountSetupResult>()({
  method: "POST",
  path: "/api/v1/account-setup/complete",
  params: z.object({}),
  body: z.strictObject({
    client: z.literal(SessionClient.Web),
    name: z.string(),
    password: z.string(),
    confirmPassword: z.string(),
  }),
});
