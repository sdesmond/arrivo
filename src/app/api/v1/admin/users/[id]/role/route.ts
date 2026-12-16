import { apiRoute } from "@/lib/api/route";
import { roleChangedResponse } from "@/lib/api/response/admin";
import { changeUserRole as contract } from "@/lib/api/contract/admin";
import { changeAdminUserRole } from "@/lib/services/admin-users";

// No `Idempotency-Key`: repeating a committed change is a `changed: false` no-op.
export const PUT = apiRoute(contract, ({ actor, params, body }) => changeAdminUserRole(actor, params.id, body.role), {
  admin: true,
  response: roleChangedResponse,
});
