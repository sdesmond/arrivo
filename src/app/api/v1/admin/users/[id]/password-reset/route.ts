import { apiRoute } from "@/lib/api/route";
import { adminPasswordResetResponse } from "@/lib/api/response/admin";
import { issuePasswordReset as contract } from "@/lib/api/contract/admin";
import { issueAdminPasswordReset } from "@/lib/services/admin-users";

// No `idempotent` option: the response carries a secret reset link, so a keyed request is a 400.
export const POST = apiRoute(contract, ({ actor, params }) => issueAdminPasswordReset(actor, params.id), {
  admin: true,
  response: adminPasswordResetResponse,
});
