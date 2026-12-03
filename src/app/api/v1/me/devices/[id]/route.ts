import { apiRoute } from "@/lib/api/route";
import { removeTrustedDevice as contract } from "@/lib/api/contract/account-security";
import { removeTrustedDevice } from "@/lib/services/account-security";

// No `Idempotency-Key`: removing the current browser ends the session, so a repeat is a plain 401.
export const DELETE = apiRoute(contract, ({ actor, params }) => removeTrustedDevice(actor, params.id));
