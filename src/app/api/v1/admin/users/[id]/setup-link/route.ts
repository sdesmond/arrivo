import { apiRoute } from "@/lib/api/route";
import { adminSetupLinkResponse, setupLinkTargetResponse } from "@/lib/api/response/admin";
import { getSetupLinkTarget, regenerateSetupLink } from "@/lib/api/contract/admin";
import { checkAdminSetupLinkTarget, regenerateAdminSetupLink } from "@/lib/services/admin-users";

export const GET = apiRoute(getSetupLinkTarget, ({ params }) => checkAdminSetupLinkTarget(params.id), {
  admin: true,
  response: setupLinkTargetResponse,
});

// No `idempotent` option: the response carries a secret setup link, so a keyed request is a 400.
export const POST = apiRoute(regenerateSetupLink, ({ actor, params }) => regenerateAdminSetupLink(actor, params.id), {
  admin: true,
  response: adminSetupLinkResponse,
});
