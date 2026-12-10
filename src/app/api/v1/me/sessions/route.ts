import { apiRoute } from "@/lib/api/route";
import { listSessions as listContract, signOutEverywhere as contract } from "@/lib/api/contract/account-security";
import { listSessions, signOutEverywhere } from "@/lib/services/account-security";

export const GET = apiRoute(listContract, ({ actor }) => listSessions(actor));

// No `Idempotency-Key`: once the session is gone a repeat is a plain 401.
export const DELETE = apiRoute(contract, ({ actor }) => signOutEverywhere(actor));
