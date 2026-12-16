import { getActivity } from "@/lib/api/contract/admin";
import { apiRoute } from "@/lib/api/route";
import { activityPageResponse } from "@/lib/api/response/admin";
import { readActivityAsAdmin } from "@/lib/services/admin-activity";

export const GET = apiRoute(getActivity, ({ actor, body }) => readActivityAsAdmin(actor, body), {
  admin: true,
  response: activityPageResponse,
});
