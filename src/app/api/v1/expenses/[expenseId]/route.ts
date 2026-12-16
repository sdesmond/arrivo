import { apiRoute } from "@/lib/api/route";
import { expenseWithConversionResponse } from "@/lib/api/response/expenses";
import { deleteExpense, updateExpense } from "@/lib/api/contract/expenses";
import { deleteExpense as remove, updateExpense as update } from "@/lib/services/expenses";

export const PATCH = apiRoute(
  updateExpense,
  ({ actor, params, body, replay, expectedVersion }) => update(actor, params.expenseId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true, response: expenseWithConversionResponse }
);
export const DELETE = apiRoute(
  deleteExpense,
  ({ actor, params, body, expectedVersion }) => remove(actor, params.expenseId, body, expectedVersion),
  { ifMatch: true }
);
