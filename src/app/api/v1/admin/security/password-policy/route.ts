import { apiRoute } from "@/lib/api/route";
import { getPasswordPolicy, savePasswordPolicy } from "@/lib/api/contract/admin";
import { readPasswordPolicyAsAdmin, savePasswordPolicyAsAdmin } from "@/lib/services/admin-security";

export const GET = apiRoute(getPasswordPolicy, ({ actor }) => readPasswordPolicyAsAdmin(actor), { admin: true });

// No `Idempotency-Key`: `expected` already makes a repeat of a committed save a stale 409.
export const PUT = apiRoute(savePasswordPolicy, ({ actor, body }) => savePasswordPolicyAsAdmin(actor, body), {
  admin: true,
  requireJsonBody: true,
});
