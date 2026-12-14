import "server-only";
import { z } from "zod";
import type { DayItemOrder, DayRecord } from "@/data/types";
import { defineResponse } from "./define-response";

/** A day as `dbDayToType` maps it, without its timeline items. */
export const dayResponse = defineResponse<DayRecord>()("Day", {
  id: z.uuid(),
  version: z.number().int().min(1),
  tripId: z.uuid(),
  dayNumber: z.number().int(),
  date: z.iso.date().optional(),
  label: z.string(),
  subtitle: z.string().optional(),
  weather: z.string().optional(),
  travelSummary: z.string().optional(),
});

/** What `PUT /api/v1/days/:dayId/order` sends: the complete timeline order as stored. */
export const dayOrderResponse = defineResponse<DayItemOrder>()("DayItemOrder", {
  dayId: z.uuid(),
  items: z.array(z.strictObject({ type: z.enum(["event", "note", "checklist"]), id: z.uuid() })),
});
