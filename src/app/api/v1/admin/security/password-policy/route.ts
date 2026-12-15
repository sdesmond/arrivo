import { apiRoute } from "@/lib/api/route";
import { passwordPolicyResponse } from "@/lib/api/response/auth";
import { getPasswordPolicy, savePasswordPolicy } from "@/lib/api/contract/admin";
import { readPasswordPolicyAsAdmin, savePasswordPolicyAsAdmin } from "@/lib/services/admin-security";

export const GET = apiRoute(getPasswordPolicy, ({ actor }) => readPasswordPolicyAsAdmin(actor), {
  admin: true,
  response: passwordPolicyResponse,
});

// No `Idempotency-Key`: `expected` already makes a repeat of a committed save a stale 409.
export const PUT = apiRoute(savePasswordPolicy, ({ actor, body }) => savePasswordPolicyAsAdmin(actor, body), {
  admin: true,
  response: passwordPolicyResponse,
});
