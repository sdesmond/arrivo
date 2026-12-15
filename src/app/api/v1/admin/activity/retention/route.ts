import { getActivityRetention, putActivityRetention } from "@/lib/api/contract/admin";
import { apiRoute } from "@/lib/api/route";
import { activityRetentionResponse, activityRetentionSavedResponse } from "@/lib/api/response/admin";
import { readActivityRetentionAsAdmin, saveActivityRetentionAsAdmin } from "@/lib/services/admin-activity";

export const GET = apiRoute(getActivityRetention, ({ actor }) => readActivityRetentionAsAdmin(actor), {
  admin: true,
  response: activityRetentionResponse,
});

// A changed save advances the baseline, so repeating the same expected value gives a stale 409.
export const PUT = apiRoute(putActivityRetention, ({ actor, body }) => saveActivityRetentionAsAdmin(actor, body), {
  admin: true,
  response: activityRetentionSavedResponse,
});
