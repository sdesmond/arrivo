import { getAccountSetup } from "@/lib/api/contract/account-setup";
import { apiRoute } from "@/lib/api/route";
import { accountSetupStatusResponse } from "@/lib/api/response/auth";
import { getAccountSetupStatus } from "@/lib/services/account-setup";

// Public: the setup cookie is the credential, and an unusable link is the generic `unavailable` answer.
export const GET = apiRoute(getAccountSetup, ({ headers }) => getAccountSetupStatus(headers), {
  public: true,
  response: accountSetupStatusResponse,
});
