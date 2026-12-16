import { apiRoute } from "@/lib/api/route";
import { resendInvitationResponse } from "@/lib/api/response/sharing";
import { resendInvitation } from "@/lib/api/contract/sharing";
import { resendInvitation as service } from "@/lib/services/sharing";
export const POST = apiRoute(
  resendInvitation,
  ({ actor, params, body, replay }) => service(actor, body.tripId, params.invitationId, replay),
  { idempotent: {}, response: resendInvitationResponse }
);
