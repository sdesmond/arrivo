import { apiRoute } from "@/lib/api/route";
import { createFirstAdmin } from "@/lib/api/contract/auth";
import { createFirstAdmin as createFirstAdminAccount } from "@/lib/services/app-setup";

// Public: no account exists yet. The first account is one-shot (a second attempt is refused 409), so there is no
// per-user rate limit.
export const POST = apiRoute(createFirstAdmin, ({ body, headers }) => createFirstAdminAccount(body, headers), {
  public: true,
});
