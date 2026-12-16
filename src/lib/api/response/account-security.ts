import "server-only";
import { z } from "zod";
import type { MfaEnrollmentConfirmed, MfaEnrollmentStart, RecoveryCodesIssued, SessionSummary } from "@/data/types";
import { defineResponse, type ResponseSchema } from "./define-response";

const sessionSummary = defineResponse<SessionSummary>()("SessionSummary", {
  id: z.uuid(),
  label: z.string(),
  client: z.enum(["web", "app"]),
  lastUsedAt: z.iso.datetime(),
  isCurrent: z.boolean(),
});

/** What `GET /api/v1/me/sessions` sends: a bare list, most recently used first. */
export const sessionListResponse: ResponseSchema<SessionSummary[]> = {
  name: "SessionList",
  schema: z.array(sessionSummary.schema),
};

/** What `POST /api/v1/me/mfa` sends: the pending secret, shown once for key entry and as a QR code. */
export const mfaEnrollmentStartResponse = defineResponse<MfaEnrollmentStart>()("MfaEnrollmentStart", {
  secret: z.string(),
  qrDataUrl: z.string(),
});

/** What `POST /api/v1/me/mfa/confirm` sends: the session ends, and the one-time recovery codes are shown. */
export const mfaEnrollmentConfirmedResponse = defineResponse<MfaEnrollmentConfirmed>()("MfaEnrollmentConfirmed", {
  signedOut: z.literal(true),
  redirectTo: z.string(),
  recoveryCodes: z.array(z.string()),
});

/** What `POST /api/v1/me/mfa/recovery-codes` sends: the new one-time codes; the session stays. */
export const recoveryCodesIssuedResponse = defineResponse<RecoveryCodesIssued>()("RecoveryCodesIssued", {
  recoveryCodes: z.array(z.string()),
});
