import { completeAccountSetup } from "@/lib/api/contract/account-setup";
import { apiRoute } from "@/lib/api/route";
import { accountSetupResultResponse } from "@/lib/api/response/auth";
import { finishAccountSetup } from "@/lib/services/account-setup";

// Public: the setup cookie is the credential. A guessed token is throttled when the link is resolved, and the guarded
// completion consumes the link, so there is no per-user rate limit.
export const POST = apiRoute(completeAccountSetup, ({ body, headers }) => finishAccountSetup(body, headers), {
  public: true,
  response: accountSetupResultResponse,
});
