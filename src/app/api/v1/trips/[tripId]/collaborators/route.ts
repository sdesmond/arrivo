import { apiRoute } from "@/lib/api/route";
import { shareDialogResponse, successStatusResponse } from "@/lib/api/response/sharing";
import { getCollaborators, saveContributorChanges } from "@/lib/api/contract/sharing";
import { getCollaborators as service, saveContributorChanges as save } from "@/lib/services/sharing";
export const GET = apiRoute(getCollaborators, ({ actor, params }) => service(actor, params.tripId), {
  response: shareDialogResponse,
});
export const PATCH = apiRoute(
  saveContributorChanges,
  ({ actor, params, body, replay }) => save(actor, params.tripId, body, replay),
  { idempotent: {}, response: successStatusResponse }
);
