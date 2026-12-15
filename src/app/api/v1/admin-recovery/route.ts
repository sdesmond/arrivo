import { getAdminRecovery } from "@/lib/api/contract/admin-recovery";
import { apiRoute } from "@/lib/api/route";
import { adminRecoveryStatusResponse } from "@/lib/api/response/auth";
import { getAdminRecoveryStatus } from "@/lib/services/admin-recovery";

export const GET = apiRoute(getAdminRecovery, ({ headers }) => getAdminRecoveryStatus(headers), {
  public: true,
  response: adminRecoveryStatusResponse,
});
