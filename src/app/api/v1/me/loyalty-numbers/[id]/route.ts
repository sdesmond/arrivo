import { apiRoute } from "@/lib/api/route";
import { deleteLoyaltyNumber } from "@/lib/api/contract/profile";
import { deleteLoyaltyNumber as remove } from "@/lib/services/profile-lists";

export const DELETE = apiRoute(
  deleteLoyaltyNumber,
  ({ actor, params, body, replay }) => remove(actor, params.id, body, replay),
  { idempotent: {} }
);
