import { apiRoute } from "@/lib/api/route";
import { listMyInvitations as contract } from "@/lib/api/contract/sharing";
import { myInvitationsResponse } from "@/lib/api/response/invitations";
import { readMyInvitations } from "@/lib/services/page-reads";

export const GET = apiRoute(contract, ({ actor }) => readMyInvitations(actor.userId), {
  response: myInvitationsResponse,
});
