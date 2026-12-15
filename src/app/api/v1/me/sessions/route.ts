import { apiRoute } from "@/lib/api/route";
import { sessionListResponse } from "@/lib/api/response/account-security";
import { sessionEndedResponse } from "@/lib/api/response/auth";
import { listSessions as listContract, signOutEverywhere as contract } from "@/lib/api/contract/account-security";
import { listSessions, signOutEverywhere } from "@/lib/services/account-security";

export const GET = apiRoute(listContract, ({ actor }) => listSessions(actor), { response: sessionListResponse });

// No `Idempotency-Key`: once the session is gone a repeat is a plain 401.
export const DELETE = apiRoute(contract, ({ actor }) => signOutEverywhere(actor), { response: sessionEndedResponse });
