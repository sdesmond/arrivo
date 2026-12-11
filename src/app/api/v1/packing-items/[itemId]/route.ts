import { apiRoute } from "@/lib/api/route";
import { updatePackingItem, deletePackingItem } from "@/lib/api/contract/packing";
import { updatePackingItem as update, deletePackingItem as remove } from "@/lib/services/packing";
export const PATCH = apiRoute(
  updatePackingItem,
  ({ actor, params, body, replay, expectedVersion }) => update(actor, params.itemId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true }
);
export const DELETE = apiRoute(
  deletePackingItem,
  ({ actor, params, body, replay, expectedVersion }) => remove(actor, params.itemId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true }
);
