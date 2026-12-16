import { apiRoute } from "@/lib/api/route";
import { recoveryCodesIssuedResponse } from "@/lib/api/response/account-security";
import { regenerateRecoveryCodes as contract } from "@/lib/api/contract/account-security";
import { regenerateRecoveryCodes } from "@/lib/services/account-security";

// Needs a completed session, so `allowEnrollment` stays off. No `Idempotency-Key`: a replay would store plaintext
// codes or re-run a password and code check.
export const POST = apiRoute(contract, ({ actor, body }) => regenerateRecoveryCodes(actor, body), {
  response: recoveryCodesIssuedResponse,
});
