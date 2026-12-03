import { apiRoute } from "@/lib/api/route";
import { signOutEverywhere as contract } from "@/lib/api/contract/account-security";
import { signOutEverywhere } from "@/lib/services/account-security";

// No `Idempotency-Key`: once the session is gone a repeat is a plain 401.
export const DELETE = apiRoute(contract, ({ actor }) => signOutEverywhere(actor));
