import { apiRoute } from "@/lib/api/route";
import { loyaltyNumberResponse } from "@/lib/api/response/profile";
import { addLoyaltyNumber } from "@/lib/api/contract/profile";
import { addLoyaltyNumber as create } from "@/lib/services/profile-lists";

export const POST = apiRoute(addLoyaltyNumber, ({ actor, body, replay }) => create(actor, body, replay), {
  idempotent: {},
  response: loyaltyNumberResponse,
});
