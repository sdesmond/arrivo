import { z } from "zod";
import {
  TransitMode,
  type DayRouteSummary,
  type RouteResult,
  type ScheduleConflict,
  type TripEvent,
} from "@/data/types";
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

const routeParams = z.object({ tripId: uuidLower });
// Both day queries take the same input, so a client builds one request for either.
const dayRouteBody = z.strictObject({
  events: z.array(routingEvent).max(MAX_ROUTE_EVENTS),
  transitMode: z.enum(TransitMode),
  walkThresholdMeters: z.number().nullable().default(null),
});

export const dayRouteSummary = defineEndpoint<DayRouteSummary>()({
  method: "POST",
  path: "/api/v1/trips/:tripId/routing/day-summary",
  params: routeParams,
  body: dayRouteBody,
});

export const dayScheduleConflicts = defineEndpoint<ScheduleConflict[]>()({
  method: "POST",
  path: "/api/v1/trips/:tripId/routing/conflicts",
  params: routeParams,
  body: dayRouteBody,
});

// No range rules: any finite coordinate is routed, and one the provider rejects comes back unavailable.
const coords = z.object({ lat: z.number(), lng: z.number() });

export const eventDistance = defineEndpoint<RouteResult>()({
  method: "POST",
  path: "/api/v1/trips/:tripId/routing/distance",
  params: routeParams,
  body: z.strictObject({ origin: coords, destination: coords, transitMode: z.enum(TransitMode) }),
});
