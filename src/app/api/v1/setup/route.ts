import { apiRoute } from "@/lib/api/route";
import { createFirstAdmin } from "@/lib/api/contract/auth";
import { createFirstAdmin as createFirstAdminAccount } from "@/lib/services/app-setup";

// Public: no account exists yet. The first account is one-shot (a second attempt is refused 409), so there is no
// per-user rate limit. Web only: the setup form is a browser's, and an app declaring itself would skip the origin check.
export const POST = apiRoute(createFirstAdmin, ({ body, headers }) => createFirstAdminAccount(body, headers), {
  public: true,
  webOnly: true,
});
