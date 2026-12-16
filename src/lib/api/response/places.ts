import "server-only";
import { z } from "zod";
import type { CoverImageSearchResult, DayRouteSummary, RouteResult, ScheduleConflict } from "@/data/types";
import type { LocationLookupSuggestion, LocationSuggestion, RetrievedLocation } from "@/lib/api/contract/locations";
import { defineResponse, type ResponseSchema } from "./define-response";

const coordinates = z.tuple([z.number(), z.number()]);

const retrievedLocation = defineResponse<RetrievedLocation>()("RetrievedLocation", {
  name: z.string(),
  fullAddress: z.string(),
  placeName: z.string(),
  country: z.string(),
  countryCode: z.string(),
  center: coordinates,
});

const locationSuggestion = defineResponse<LocationSuggestion>()("LocationSuggestion", {
  placeName: z.string(),
  country: z.string(),
  countryCode: z.string(),
  mapboxId: z.string(),
});

const locationLookupSuggestion = defineResponse<LocationLookupSuggestion>()("LocationLookupSuggestion", {
  name: z.string(),
  fullAddress: z.string(),
  mapboxId: z.string(),
  resolvedLocation: (retrievedLocation.schema as z.ZodType<RetrievedLocation>).optional(),
});

/** What `GET /api/v1/locations/search` sends: destination suggestions, or address suggestions in `address` mode. */
export const locationSearchResponse = defineResponse<{
  suggestions: LocationSuggestion[] | LocationLookupSuggestion[];
}>()("LocationSearchResult", {
  suggestions: z.union([
    z.array(locationSuggestion.schema as z.ZodType<LocationSuggestion>),
    z.array(locationLookupSuggestion.schema as z.ZodType<LocationLookupSuggestion>),
  ]),
});

/** What `GET /api/v1/locations/retrieve` sends. */
export const retrieveLocationResponse = defineResponse<{ location: RetrievedLocation }>()("RetrieveLocationResult", {
  location: retrievedLocation.schema as z.ZodType<RetrievedLocation>,
});

/** What `GET /api/v1/cover-images` sends; `photographerUrl` is left out when the provider gave none. */
export const coverImageSearchResponse = defineResponse<{ images: CoverImageSearchResult[] }>()("CoverImageSearch", {
  images: z.array(
    defineResponse<CoverImageSearchResult>()("CoverImageSearchResult", {
      id: z.string(),
      url: z.string(),
      photographer: z.string(),
      photographerUrl: z.string().optional(),
      alt: z.string(),
      downloadUrl: z.string().optional(),
    }).schema as z.ZodType<CoverImageSearchResult>
  ),
});

/** What `GET /api/v1/cover-images/destination` sends: `[lng, lat]`, or null when the place is not found. */
export const destinationCenterResponse = defineResponse<{ center: [number, number] | null }>()("DestinationCenter", {
  center: coordinates.nullable(),
});

const routeResultSchema: z.ZodType<RouteResult> = z.union([
  z.strictObject({ status: z.literal("ready"), distanceMeters: z.number(), durationSeconds: z.number() }),
  z.strictObject({ status: z.literal("unavailable") }),
]);

/** What `POST /api/v1/trips/:tripId/routing/distance` sends. The server never answers `loading`. */
export const routeResultResponse: ResponseSchema<RouteResult> = { name: "RouteResult", schema: routeResultSchema };

const daySummarySchema: z.ZodType<DayRouteSummary> = z.union([
  z.strictObject({
    status: z.literal("ready"),
    totalDistanceMeters: z.number(),
    totalDurationSeconds: z.number(),
    hopCount: z.number().int(),
  }),
  z.strictObject({ status: z.literal("unavailable") }),
]);

/** What `POST /api/v1/trips/:tripId/routing/day-summary` sends. The server never answers `loading`. */
export const dayRouteSummaryResponse: ResponseSchema<DayRouteSummary> = {
  name: "DayRouteSummary",
  schema: daySummarySchema,
};

const scheduleConflict = defineResponse<ScheduleConflict>()("ScheduleConflict", {
  eventIndex: z.number().int(),
  previousEventId: z.uuid(),
  currentEventId: z.uuid(),
  travelTimeSeconds: z.number(),
  scheduledGapSeconds: z.number(),
});

/** What `POST /api/v1/trips/:tripId/routing/conflicts` sends: a bare array, empty when the day is feasible. */
export const scheduleConflictsResponse: ResponseSchema<ScheduleConflict[]> = {
  name: "ScheduleConflicts",
  schema: z.array(scheduleConflict.schema as z.ZodType<ScheduleConflict>),
};
