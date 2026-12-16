import { apiRoute } from "@/lib/api/route";
import { adminSetupLinkResponse } from "@/lib/api/response/admin";
import { addAdminUser as contract } from "@/lib/api/contract/admin";
import { addAdminUser } from "@/lib/services/admin-users";

// No `idempotent` option: the response carries a secret setup link, so a keyed request is a 400.
export const POST = apiRoute(contract, ({ actor, body }) => addAdminUser(actor, body.username), {
  admin: true,
  response: adminSetupLinkResponse,
});
