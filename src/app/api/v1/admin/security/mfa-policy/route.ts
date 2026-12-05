import { apiRoute } from "@/lib/api/route";
import { saveMfaPolicy } from "@/lib/api/contract/admin";
import { saveMfaPolicyAsAdmin } from "@/lib/services/admin-security";

// No `Idempotency-Key`: `expected` already makes a repeat of a committed save a stale 409.
export const PUT = apiRoute(saveMfaPolicy, ({ actor, body }) => saveMfaPolicyAsAdmin(actor, body), {
  admin: true,
  requireJsonBody: true,
});
