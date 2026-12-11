import { apiRoute } from "@/lib/api/route";
import { updateChecklistTitle, deleteChecklist } from "@/lib/api/contract/checklists";
import { updateChecklistTitle as update, deleteChecklist as remove } from "@/lib/services/checklists";
export const PATCH = apiRoute(
  updateChecklistTitle,
  ({ actor, params, body, replay, expectedVersion }) =>
    update(actor, params.checklistId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true }
);
export const DELETE = apiRoute(
  deleteChecklist,
  ({ actor, params, body, replay, expectedVersion }) =>
    remove(actor, params.checklistId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true }
);
