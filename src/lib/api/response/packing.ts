import "server-only";
import { z } from "zod";
import type { PackingItem, PackingItemOrder, PullTemplatesResult, TripPackingList } from "@/data/types";
import { defineResponse } from "./define-response";

/** A packing item or section label as `dbPackingItemToType` maps it. */
export const packingItemResponse = defineResponse<PackingItem>()("PackingItem", {
  id: z.uuid(),
  version: z.number().int().min(1),
  name: z.string(),
  done: z.boolean(),
  tripId: z.uuid(),
  listId: z.uuid().nullable(),
  position: z.number().int(),
  isLabel: z.boolean(),
  labelId: z.uuid().nullable(),
});

/** A packing list as `dbPackingListToType` maps it. */
export const packingListResponse = defineResponse<TripPackingList>()("PackingList", {
  id: z.uuid(),
  version: z.number().int().min(1),
  tripId: z.uuid(),
  name: z.string(),
  position: z.number().int(),
  createdAt: z.iso.datetime().optional(),
});

/** What `PUT /api/v1/trips/:tripId/packing/order` sends: one list's complete order as stored. */
export const packingOrderResponse = defineResponse<PackingItemOrder>()("PackingItemOrder", {
  listId: z.uuid().nullable(),
  items: z.array(z.strictObject({ id: z.uuid(), labelId: z.uuid().nullable() })),
});

/** What `POST /api/v1/trips/:tripId/packing/pull-templates` sends. */
export const pullTemplatesResponse = defineResponse<PullTemplatesResult>()("PullTemplatesResult", {
  added: z.number().int().min(0),
  skipped: z.number().int().min(0),
});
