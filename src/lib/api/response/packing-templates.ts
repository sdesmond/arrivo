import "server-only";
import { z } from "zod";
import type { PackingTemplate, PackingTemplateItem, PackingTemplateItemOrder } from "@/data/types";
import { defineResponse } from "./define-response";

/** A packing template as `dbTemplateToType` maps it. */
export const packingTemplateResponse = defineResponse<PackingTemplate>()("PackingTemplate", {
  id: z.uuid(),
  name: z.string(),
  createdAt: z.iso.datetime().optional(),
});

/** A template item or section as `dbTemplateItemToType` maps it: `labelId` is always sent, null outside a section. */
export const packingTemplateItemResponse = defineResponse<PackingTemplateItem>()("PackingTemplateItem", {
  id: z.uuid(),
  templateId: z.uuid(),
  text: z.string(),
  isLabel: z.boolean(),
  position: z.number().int(),
  labelId: z.uuid().nullable(),
});

/** What `GET /api/v1/packing-templates` sends: the caller's templates by name. */
export const packingTemplateListResponse = defineResponse<{ templates: PackingTemplate[] }>()("PackingTemplateList", {
  templates: z.array(packingTemplateResponse.schema as z.ZodType<PackingTemplate>),
});

/** What `GET /api/v1/packing-templates/:templateId` sends: the template with its items in position order. */
export const packingTemplateDetailResponse = defineResponse<{
  template: PackingTemplate;
  items: PackingTemplateItem[];
}>()("PackingTemplateDetail", {
  template: packingTemplateResponse.schema as z.ZodType<PackingTemplate>,
  items: z.array(packingTemplateItemResponse.schema as z.ZodType<PackingTemplateItem>),
});

/** What `PUT /api/v1/packing-templates/:templateId/order` sends: the saved order, with the positions it replaced. */
export const packingTemplateOrderResponse = defineResponse<PackingTemplateItemOrder>()("PackingTemplateItemOrder", {
  items: z.array(z.strictObject({ id: z.uuid(), labelId: z.uuid().nullable() })),
  expectedItems: z.array(z.strictObject({ id: z.uuid(), position: z.number().int(), labelId: z.uuid().nullable() })),
});
