import { completeAdminRecovery } from "@/lib/api/contract/admin-recovery";
import { apiRoute } from "@/lib/api/route";
import { adminRecoveryCompletionResponse } from "@/lib/api/response/auth";
import { finishAdminRecovery } from "@/lib/services/admin-recovery";

export const POST = apiRoute(completeAdminRecovery, ({ body, headers }) => finishAdminRecovery(body, headers), {
  public: true,
  response: adminRecoveryCompletionResponse,
});
