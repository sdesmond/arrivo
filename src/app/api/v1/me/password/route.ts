import { apiRoute } from "@/lib/api/route";
import { sessionEndedResponse } from "@/lib/api/response/auth";
import { changePassword as contract } from "@/lib/api/contract/account-security";
import { changePassword } from "@/lib/services/account-security";

// No `Idempotency-Key`: a repeat is a plain 401 once the session is gone, and a retry must re-check the password.
export const PUT = apiRoute(contract, ({ actor, body }) => changePassword(actor, body), {
  response: sessionEndedResponse,
});
