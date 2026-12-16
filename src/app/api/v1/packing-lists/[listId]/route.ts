import { apiRoute } from "@/lib/api/route";
import { packingListResponse } from "@/lib/api/response/packing";
import { renamePackingList, deletePackingList } from "@/lib/api/contract/packing";
import { renamePackingList as rename, deletePackingList as remove } from "@/lib/services/packing";
export const PATCH = apiRoute(
  renamePackingList,
  ({ actor, params, body, replay, expectedVersion }) => rename(actor, params.listId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true, response: packingListResponse }
);
export const DELETE = apiRoute(
  deletePackingList,
  ({ actor, params, body, replay, expectedVersion }) => remove(actor, params.listId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true }
);
