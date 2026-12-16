import { apiRoute } from "@/lib/api/route";
import { checklistItemResponse } from "@/lib/api/response/checklists";
import { updateChecklistItem, deleteChecklistItem } from "@/lib/api/contract/checklists";
import { updateChecklistItem as update, deleteChecklistItem as remove } from "@/lib/services/checklists";
export const PATCH = apiRoute(
  updateChecklistItem,
  ({ actor, params, body, replay, expectedVersion }) => update(actor, params.itemId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true, response: checklistItemResponse }
);
export const DELETE = apiRoute(
  deleteChecklistItem,
  ({ actor, params, body, replay, expectedVersion }) => remove(actor, params.itemId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true }
);
