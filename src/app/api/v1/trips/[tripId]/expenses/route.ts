import { apiRoute } from "@/lib/api/route";
import { expenseListResponse, expenseWithConversionResponse } from "@/lib/api/response/expenses";
import { createExpense, listExpenses } from "@/lib/api/contract/expenses";
import { createExpense as create, listExpenses as list } from "@/lib/services/expenses";

export const GET = apiRoute(listExpenses, ({ actor, params, body }) => list(actor, params.tripId, body), {
  response: expenseListResponse,
});
export const POST = apiRoute(
  createExpense,
  ({ actor, params, body, replay }) => create(actor, params.tripId, body, replay),
  { idempotent: {}, response: expenseWithConversionResponse }
);
