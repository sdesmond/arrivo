import { apiRoute } from "@/lib/api/route";
import { sessionEndedResponse } from "@/lib/api/response/auth";
import { disableMfa as contract } from "@/lib/api/contract/account-security";
import { disableMfa } from "@/lib/services/account-security";

// Needs a completed session, so `allowEnrollment` stays off. No `Idempotency-Key`: a replay would re-run a password
// and code check against a session that is already gone.
export const POST = apiRoute(contract, ({ actor, body }) => disableMfa(actor, body), {
  response: sessionEndedResponse,
});
