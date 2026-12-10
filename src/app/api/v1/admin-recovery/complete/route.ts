import { completeAdminRecovery } from "@/lib/api/contract/admin-recovery";
import { apiRoute } from "@/lib/api/route";
import { finishAdminRecovery } from "@/lib/services/admin-recovery";

export const POST = apiRoute(completeAdminRecovery, ({ body, headers }) => finishAdminRecovery(body, headers), {
  public: true,
});
