import { apiRoute } from "@/lib/api/route";
import { saveUserMfaRequirement as contract } from "@/lib/api/contract/admin";
import { saveAdminUserMfaRequirement } from "@/lib/services/admin-users";

// No `Idempotency-Key`: `expected` already makes a repeat of a committed save a stale 409.
export const PUT = apiRoute(
  contract,
  ({ actor, params, body }) => saveAdminUserMfaRequirement(actor, params.id, body),
  {
    admin: true,
    requireJsonBody: true,
  }
);
