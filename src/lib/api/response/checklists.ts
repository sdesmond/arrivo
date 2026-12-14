import "server-only";
import { z } from "zod";
import type { Checklist, ChecklistItem } from "@/data/types";
import { defineResponse } from "./define-response";

/** A checklist item as `dbChecklistItemToType` maps it. */
export const checklistItemResponse = defineResponse<ChecklistItem>()("ChecklistItem", {
  id: z.uuid(),
  version: z.number().int().min(1),
  checklistId: z.uuid(),
  content: z.string(),
  isChecked: z.boolean(),
  createdAt: z.iso.datetime().optional(),
});

/** A checklist with its items as `dbChecklistToType` maps it. */
export const checklistResponse = defineResponse<Checklist>()("Checklist", {
  id: z.uuid(),
  version: z.number().int().min(1),
  tripDayId: z.uuid(),
  position: z.number().int(),
  title: z.string().optional(),
  items: z.array(checklistItemResponse.schema as z.ZodType<ChecklistItem>),
  createdAt: z.iso.datetime().optional(),
  updatedAt: z.iso.datetime().optional(),
});
