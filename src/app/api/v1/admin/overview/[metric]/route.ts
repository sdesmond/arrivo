import { apiRoute } from "@/lib/api/route";
import { getOverviewMetric } from "@/lib/api/contract/admin";
import { readOverviewMetric } from "@/lib/services/admin-overview";

export const GET = apiRoute(getOverviewMetric, ({ params }) => readOverviewMetric(params.metric), { admin: true });
