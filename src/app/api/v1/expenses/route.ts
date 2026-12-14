import { apiRoute } from "@/lib/api/route";
import { listExpensesInRange as contract } from "@/lib/api/contract/expenses";
import { crossTripExpensesResponse } from "@/lib/api/response/expenses";
import { readExpensesInRange } from "@/lib/services/page-reads";

export const GET = apiRoute(
  contract,
  ({ actor, body }) => readExpensesInRange(actor.userId, body.startDate, body.endDate),
  {
    response: crossTripExpensesResponse,
  }
);
