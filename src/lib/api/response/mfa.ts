import "server-only";
import { z } from "zod";
import type { MfaStatus } from "@/data/types";
import { defineResponse } from "./define-response";

/** What `GET /api/v1/me/mfa` sends. `enabledAt` is present only while two-factor sign-in is on. */
export const mfaStatusResponse = defineResponse<MfaStatus>()("MfaStatus", {
  enabled: z.boolean(),
  enabledAt: z.iso.datetime().optional(),
  recoveryCodesRemaining: z.number().int().min(0),
});
