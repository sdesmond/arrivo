import { z } from "zod";
import { defineEndpoint } from "../endpoint";

/** A place suggestion for a trip destination. */
export interface LocationSuggestion {
  placeName: string;
  country: string;
  countryCode: string;
  mapboxId: string;
}

/** A place or address suggestion for an event or reservation location. */
export interface LocationLookupSuggestion {
  name: string;
  fullAddress: string;
  mapboxId: string;
  /** Present when the suggestion already carries its details, so no retrieve is needed. */
  resolvedLocation?: RetrievedLocation;
}

export interface RetrievedLocation {
  name: string;
  fullAddress: string;
  placeName: string;
  country: string;
  countryCode: string;
  center: [number, number];
}

/** Mapbox Search Box rejects a longer search query. Saved addresses may be longer. */
export const MAX_LOCATION_SEARCH_QUERY_LENGTH = 256;
/** Mapbox Search Box session tokens group one search with its retrieve for billing. */
const sessionToken = z.string().trim().min(1).max(255);
export const searchLocations = defineEndpoint<{
  /** `destination` mode returns `LocationSuggestion` items, `address` mode `LocationLookupSuggestion` items. */
  suggestions: LocationSuggestion[] | LocationLookupSuggestion[];
}>()({
  method: "GET",
  path: "/api/v1/locations/search",
  params: z.object({}),
  body: z.strictObject({
    query: z.string().trim().min(1).max(MAX_LOCATION_SEARCH_QUERY_LENGTH),
    mode: z.enum(["destination", "address"]),
    sessionToken,
  }),
});
export const retrieveLocation = defineEndpoint<{ location: RetrievedLocation }>()({
  method: "GET",
  path: "/api/v1/locations/retrieve",
  params: z.object({}),
  body: z.strictObject({ mapboxId: z.string().trim().min(1).max(2048), sessionToken }),
});
