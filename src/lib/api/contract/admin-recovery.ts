import { z } from "zod";
import { SessionClient, type AdminRecoveryCompletion, type AdminRecoveryStatus } from "@/data/types";
import { defineEndpoint } from "../endpoint";

export const getAdminRecovery = defineEndpoint<AdminRecoveryStatus>()({
  method: "GET",
  path: "/api/v1/admin-recovery",
  params: z.object({}),
  body: z.strictObject({}),
});

export const completeAdminRecovery = defineEndpoint<AdminRecoveryCompletion>()({
  method: "POST",
  path: "/api/v1/admin-recovery/complete",
  params: z.object({}),
  body: z.strictObject({
    client: z.literal(SessionClient.Web),
    password: z.string(),
    confirmPassword: z.string(),
    code: z.string(),
  }),
});
