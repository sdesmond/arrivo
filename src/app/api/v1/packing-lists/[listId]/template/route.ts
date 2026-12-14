import { apiRoute } from "@/lib/api/route";
import { packingTemplateResponse } from "@/lib/api/response/packing-templates";
import { savePackingListAsTemplate } from "@/lib/api/contract/packing-templates";
import { savePackingListAsTemplate as save } from "@/lib/services/packing-templates";
export const POST = apiRoute(
  savePackingListAsTemplate,
  ({ actor, params, body, replay }) => save(actor, params.listId, body, replay),
  { idempotent: {}, response: packingTemplateResponse }
);
