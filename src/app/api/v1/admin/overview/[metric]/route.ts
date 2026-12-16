import { apiRoute } from "@/lib/api/route";
import { overviewMetricResponse } from "@/lib/api/response/admin";
import { getOverviewMetric } from "@/lib/api/contract/admin";
import { readOverviewMetric } from "@/lib/services/admin-overview";

export const GET = apiRoute(getOverviewMetric, ({ params }) => readOverviewMetric(params.metric), {
  admin: true,
  response: overviewMetricResponse,
});
