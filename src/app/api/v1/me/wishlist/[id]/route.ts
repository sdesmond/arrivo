import { apiRoute } from "@/lib/api/route";
import { deleteWishlistDestination } from "@/lib/api/contract/profile";
import { deleteWishlistDestination as remove } from "@/lib/services/profile-lists";

export const DELETE = apiRoute(
  deleteWishlistDestination,
  ({ actor, params, body, replay }) => remove(actor, params.id, body, replay),
  { idempotent: {} }
);
