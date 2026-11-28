import { z } from "zod";
import { TransitMode, type DayRouteSummary, type TripEvent } from "@/data/types";
import { MAX_ROUTE_EVENTS } from "@/lib/validation-limits";
import { defineEndpoint } from "../endpoint";

const uuidLower = z.uuid().toLowerCase();
// Validate fields used for routing and retain the rest of the supplied event data.
const routingEvent: z.ZodType<TripEvent, TripEvent> = z.looseObject({
  id: uuidLower,
  name: z.string(),
  position: z.number(),
  locationLat: z.number().optional(),
  locationLng: z.number().optional(),
});

export const dayRouteSummary = defineEndpoint<DayRouteSummary>()({
  method: "POST",
  path: "/api/v1/trips/:tripId/routing/day-summary",
  params: z.object({ tripId: uuidLower }),
  body: z.strictObject({
    events: z.array(routingEvent).max(MAX_ROUTE_EVENTS),
    transitMode: z.enum(TransitMode),
    walkThresholdMeters: z.number().nullable().default(null),
  }),
});
