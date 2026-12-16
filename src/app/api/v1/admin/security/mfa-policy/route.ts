import { apiRoute } from "@/lib/api/route";
import { mfaRequiredResponse } from "@/lib/api/response/admin";
import { saveMfaPolicy } from "@/lib/api/contract/admin";
import { saveMfaPolicyAsAdmin } from "@/lib/services/admin-security";

// No `Idempotency-Key`: `expected` already makes a repeat of a committed save a stale 409.
export const PUT = apiRoute(saveMfaPolicy, ({ actor, body }) => saveMfaPolicyAsAdmin(actor, body), {
  admin: true,
  response: mfaRequiredResponse,
});
