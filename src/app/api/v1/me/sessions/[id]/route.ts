import { apiRoute } from "@/lib/api/route";
import { removeSession as contract } from "@/lib/api/contract/account-security";
import { removeSession } from "@/lib/services/account-security";

export const DELETE = apiRoute(contract, ({ actor, params }) => removeSession(actor, params.id));
