import { apiRoute } from "@/lib/api/route";
import { updateDay, deleteDay } from "@/lib/api/contract/days";
import { updateDay as update, deleteDay as remove } from "@/lib/services/days";
export const PATCH = apiRoute(
  updateDay,
  ({ actor, params, body, replay, expectedVersion }) => update(actor, params.dayId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true }
);
export const DELETE = apiRoute(
  deleteDay,
  ({ actor, params, body, replay, expectedVersion }) => remove(actor, params.dayId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true }
);
