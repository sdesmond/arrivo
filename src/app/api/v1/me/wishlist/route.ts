import { apiRoute } from "@/lib/api/route";
import { wishlistDestinationResponse } from "@/lib/api/response/profile";
import { addWishlistDestination } from "@/lib/api/contract/profile";
import { addWishlistDestination as create } from "@/lib/services/profile-lists";

export const POST = apiRoute(addWishlistDestination, ({ actor, body, replay }) => create(actor, body, replay), {
  idempotent: {},
  response: wishlistDestinationResponse,
});
