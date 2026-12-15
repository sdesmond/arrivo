import { apiRoute } from "@/lib/api/route";
import { mfaEnrollmentConfirmedResponse } from "@/lib/api/response/account-security";
import { confirmMfaEnrollment as contract } from "@/lib/api/contract/account-security";
import { confirmMfaEnrollment } from "@/lib/services/account-security";

// Reachable by a session that still owes enrollment. No `Idempotency-Key`: a repeat is a plain 401 once the session
// is gone, and a retry must re-check the code.
export const POST = apiRoute(contract, ({ actor, body }) => confirmMfaEnrollment(actor, body.code), {
  allowEnrollment: true,
  response: mfaEnrollmentConfirmedResponse,
});
