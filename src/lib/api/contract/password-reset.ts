import { z } from "zod";
import { SessionClient, type PasswordResetCompletion, type PasswordResetStatus } from "@/data/types";
import { defineEndpoint } from "../endpoint";

export const getPasswordReset = defineEndpoint<PasswordResetStatus>()({
  method: "GET",
  path: "/api/v1/password-reset",
  params: z.object({}),
  body: z.strictObject({}),
});

export const completePasswordReset = defineEndpoint<PasswordResetCompletion>()({
  method: "POST",
  path: "/api/v1/password-reset/complete",
  params: z.object({}),
  body: z.strictObject({
    client: z.literal(SessionClient.Web),
    password: z.string(),
    confirmPassword: z.string(),
  }),
});
