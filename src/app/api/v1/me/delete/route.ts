import { apiRoute } from "@/lib/api/route";
import { sessionEndedResponse } from "@/lib/api/response/auth";
import { deleteAccount as contract } from "@/lib/api/contract/account-security";
import { deleteAccount } from "@/lib/services/account-security";

export const POST = apiRoute(contract, ({ actor, body }) => deleteAccount(actor, body), {
  response: sessionEndedResponse,
});
