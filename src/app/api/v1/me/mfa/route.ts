import { apiRoute } from "@/lib/api/route";
import { mfaEnrollmentStartResponse } from "@/lib/api/response/account-security";
import { getMfaStatus as statusContract, startMfaEnrollment as contract } from "@/lib/api/contract/account-security";
import { mfaStatusResponse } from "@/lib/api/response/mfa";
import { startMfaEnrollment } from "@/lib/services/account-security";
import { readMfaStatus } from "@/lib/services/page-reads";

// A normal signed-in read: a session that still owes enrollment gets that answer from the POST below.
export const GET = apiRoute(statusContract, ({ actor }) => readMfaStatus(actor.userId), {
  response: mfaStatusResponse,
});

// Reachable by a session that still owes enrollment. No `Idempotency-Key`: each start replaces the pending secret.
export const POST = apiRoute(contract, ({ actor }) => startMfaEnrollment(actor), {
  allowEnrollment: true,
  response: mfaEnrollmentStartResponse,
});
