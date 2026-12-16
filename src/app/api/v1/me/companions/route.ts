import { apiRoute } from "@/lib/api/route";
import { companionIdResponse } from "@/lib/api/response/profile";
import { addCompanion } from "@/lib/api/contract/profile";
import { addCompanion as create } from "@/lib/services/companions";

export const POST = apiRoute(addCompanion, ({ actor, body, replay }) => create(actor, body, replay), {
  idempotent: {},
  response: companionIdResponse,
});
