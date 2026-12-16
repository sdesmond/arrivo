import { apiRoute } from "@/lib/api/route";
import { adminAccountDeletedResponse } from "@/lib/api/response/admin";
import { deleteAdminAccount as contract } from "@/lib/api/contract/admin";
import { deleteAdminAccount } from "@/lib/services/admin-users";

export const POST = apiRoute(
  contract,
  ({ actor, params, body }) => deleteAdminAccount(actor, params.id, body.fingerprint),
  { admin: true, response: adminAccountDeletedResponse }
);
