import { apiRoute } from "@/lib/api/route";
import { startMfaEnrollment as contract } from "@/lib/api/contract/account-security";
import { startMfaEnrollment } from "@/lib/services/account-security";

// Reachable by a session that still owes enrollment. No `Idempotency-Key`: each start replaces the pending secret.
export const POST = apiRoute(contract, ({ actor }) => startMfaEnrollment(actor), { allowEnrollment: true });
