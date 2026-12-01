import type { DayRouteSummary, GeoCoords, RouteResult, ScheduleConflict, TransitMode, TripEvent } from "@/data/types";
import { db } from "@/db";
import { routeCache } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { ROUTE_CACHE_TTL_MS } from "@/lib/route-cache-retention";
import { PROVIDER_TIMED_OUT } from "@/lib/services/mapbox";

export function resolveEffectiveMode(
  hopDistanceMeters: number,
  tripTransitMode: TransitMode,
  walkThresholdMeters: number | null | undefined
): TransitMode {
  if (
    walkThresholdMeters !== null &&
    walkThresholdMeters !== undefined &&
    Number.isFinite(hopDistanceMeters) &&
    hopDistanceMeters >= 0 &&
    hopDistanceMeters < walkThresholdMeters
  ) {
    return "walk";
  }

  return tripTransitMode;
}

const DIRECTIONS_TIMEOUT_MS = 3000;
const ROUTE_CACHE_COORD_PRECISION = 6;

export function quantizeCoord(value: number): number {
  return Number(value.toFixed(ROUTE_CACHE_COORD_PRECISION));
}

// About 11 m. Origins that round to the same value share a cache key, so jitter within that cell adds no lookups.
const LIVE_ORIGIN_COORD_PRECISION = 4;

export function roundLiveOrigin(origin: GeoCoords): GeoCoords {
  return {
    lat: Number(origin.lat.toFixed(LIVE_ORIGIN_COORD_PRECISION)),
    lng: Number(origin.lng.toFixed(LIVE_ORIGIN_COORD_PRECISION)),
  };
}

const inFlightRouteRequests = new Map<string, Promise<RouteResult>>();

// Mapbox Directions has no transit profile.
const MAPBOX_PROFILE: Record<Exclude<TransitMode, "transit">, string> = {
  walk: "walking",
  drive: "driving",
};

// Every hop of every itinerary render looks a route up, so a token-less instance would log this on each one.
let loggedMissingToken = false;

/** Lets tests see the once-per-process "not configured" line again. */
export function resetDirectionsLogState(): void {
  loggedMissingToken = false;
}

/** Logs only a fixed cause: the error message or the URL can carry the token and the trip's coordinates. */
function logDirectionsFailure(cause: string): void {
  console.error("[maps] Directions lookup failed:", cause);
}

function describeDirectionsError(error: unknown): string {
  if (error instanceof DOMException && error.name === "TimeoutError") return PROVIDER_TIMED_OUT;
  if (error instanceof SyntaxError) return "unexpected response";
  return "request failed";
}

/**
 * `spendLookup` is asked once before each Directions call this request starts; a refusal answers `unavailable`.
 * Cache hits and lookups shared with one already in flight never ask.
 */
export async function getRouteDistanceTime(
  origin: GeoCoords,
  destination: GeoCoords,
  transitMode: TransitMode,
  spendLookup?: () => boolean
): Promise<RouteResult> {
  const requestKey = `${quantizeCoord(origin.lat)}:${quantizeCoord(origin.lng)}:${quantizeCoord(destination.lat)}:${quantizeCoord(destination.lng)}:${transitMode}`;
  const existingRequest = inFlightRouteRequests.get(requestKey);
  if (existingRequest) return existingRequest;

  const request = lookupRouteDistanceTime(origin, destination, transitMode, spendLookup);
  inFlightRouteRequests.set(requestKey, request);

  try {
    return await request;
  } finally {
    if (inFlightRouteRequests.get(requestKey) === request) inFlightRouteRequests.delete(requestKey);
  }
}

async function lookupRouteDistanceTime(
  origin: GeoCoords,
  destination: GeoCoords,
  transitMode: TransitMode,
  spendLookup: (() => boolean) | undefined
): Promise<RouteResult> {
  const originLat = quantizeCoord(origin.lat);
  const originLng = quantizeCoord(origin.lng);
  const destLat = quantizeCoord(destination.lat);
  const destLng = quantizeCoord(destination.lng);

  try {
    const cached = await db
      .select()
      .from(routeCache)
      .where(
        and(
          eq(routeCache.originLat, originLat),
          eq(routeCache.originLng, originLng),
          eq(routeCache.destLat, destLat),
          eq(routeCache.destLng, destLng),
          eq(routeCache.transitMode, transitMode)
        )
      )
      .limit(1);

    const cachedEntry = cached[0];
    if (cachedEntry && Date.now() - cachedEntry.fetchedAt.getTime() < ROUTE_CACHE_TTL_MS) {
      return {
        status: "ready",
        distanceMeters: cachedEntry.distanceMeters,
        durationSeconds: cachedEntry.durationSeconds,
      };
    }

    // Only a cached row can answer for transit.
    if (transitMode === "transit") {
      return { status: "unavailable" };
    }

    const token = process.env.MAPBOX_ACCESS_TOKEN;
    if (!token) {
      if (!loggedMissingToken) {
        loggedMissingToken = true;
        logDirectionsFailure("not configured");
      }
      return { status: "unavailable" };
    }

    const profile = MAPBOX_PROFILE[transitMode];
    const url = `https://api.mapbox.com/directions/v5/mapbox/${profile}/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?access_token=${token}`;

    if (spendLookup && !spendLookup()) return { status: "unavailable" };

    const response = await fetch(url, { signal: AbortSignal.timeout(DIRECTIONS_TIMEOUT_MS) });
    if (!response.ok) {
      logDirectionsFailure(`HTTP ${response.status}`);
      return { status: "unavailable" };
    }

    const data = await response.json();
    const route = data?.routes?.[0];
    if (!route) {
      logDirectionsFailure("unexpected response");
      return { status: "unavailable" };
    }

    const distanceMeters = Math.round(route.distance);
    const durationSeconds = Math.round(route.duration);

    await db
      .insert(routeCache)
      .values({
        originLat,
        originLng,
        destLat,
        destLng,
        transitMode,
        distanceMeters,
        durationSeconds,
      })
      .onConflictDoUpdate({
        target: [
          routeCache.originLat,
          routeCache.originLng,
          routeCache.destLat,
          routeCache.destLng,
          routeCache.transitMode,
        ],
        set: { distanceMeters, durationSeconds, fetchedAt: new Date() },
      });

    return { status: "ready", distanceMeters, durationSeconds };
  } catch (error) {
    logDirectionsFailure(describeDirectionsError(error));
    return { status: "unavailable" };
  }
}

function getStraightLineDistanceMeters(origin: GeoCoords, destination: GeoCoords): number {
  const earthRadiusMeters = 6_371_000;
  const latitudeDeltaRadians = ((destination.lat - origin.lat) * Math.PI) / 180;
  const longitudeDeltaRadians = ((destination.lng - origin.lng) * Math.PI) / 180;
  const originLatitudeRadians = (origin.lat * Math.PI) / 180;
  const destinationLatitudeRadians = (destination.lat * Math.PI) / 180;
  const haversine =
    Math.sin(latitudeDeltaRadians / 2) ** 2 +
    Math.cos(originLatitudeRadians) * Math.cos(destinationLatitudeRadians) * Math.sin(longitudeDeltaRadians / 2) ** 2;
  return earthRadiusMeters * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

async function resolveHopRoute(
  origin: GeoCoords,
  destination: GeoCoords,
  tripTransitMode: TransitMode,
  walkThresholdMeters: number | null | undefined,
  spendLookup: (() => boolean) | undefined
): Promise<RouteResult> {
  const firstRoute = await getRouteDistanceTime(origin, destination, tripTransitMode, spendLookup);
  if (firstRoute.status !== "ready") return firstRoute;
  if (walkThresholdMeters === null || walkThresholdMeters === undefined) return firstRoute;
  if (getStraightLineDistanceMeters(origin, destination) >= walkThresholdMeters) return firstRoute;

  const effectiveMode = resolveEffectiveMode(firstRoute.distanceMeters, tripTransitMode, walkThresholdMeters);
  if (effectiveMode === tripTransitMode) return firstRoute;

  return getRouteDistanceTime(origin, destination, effectiveMode, spendLookup);
}

function hasLocation(event: TripEvent): boolean {
  return (
    event.locationLat !== null &&
    event.locationLat !== undefined &&
    event.locationLng !== null &&
    event.locationLng !== undefined
  );
}
function hasSchedule(event: TripEvent): boolean {
  return event.startAt !== null && event.startAt !== undefined && event.endAt !== null && event.endAt !== undefined;
}
async function resolveDayHopRoutes(
  sortedLocatedEvents: TripEvent[],
  tripTransitMode: TransitMode,
  walkThresholdMeters: number | null | undefined,
  spendLookup: (() => boolean) | undefined
): Promise<RouteResult[]> {
  const settledHops = await Promise.allSettled(
    sortedLocatedEvents
      .slice(1)
      .map((destinationEvent, index) =>
        resolveHopRoute(
          { lat: sortedLocatedEvents[index].locationLat!, lng: sortedLocatedEvents[index].locationLng! },
          { lat: destinationEvent.locationLat!, lng: destinationEvent.locationLng! },
          tripTransitMode,
          walkThresholdMeters,
          spendLookup
        )
      )
  );
  return settledHops.map((settledHop) =>
    settledHop.status === "fulfilled" ? settledHop.value : { status: "unavailable" }
  );
}

export async function getDayRouteSummary(
  events: TripEvent[],
  tripTransitMode: TransitMode,
  walkThresholdMeters: number | null | undefined,
  spendLookup?: () => boolean
): Promise<DayRouteSummary> {
  const locatedEvents = events.filter(hasLocation).sort((first, second) => first.position - second.position);

  if (locatedEvents.length < 2) return { status: "unavailable" };

  const routes = await resolveDayHopRoutes(locatedEvents, tripTransitMode, walkThresholdMeters, spendLookup);

  let totalDistanceMeters = 0;
  let totalDurationSeconds = 0;
  let hopCount = 0;

  for (const route of routes) {
    if (route.status !== "ready") continue;
    totalDistanceMeters += route.distanceMeters;
    totalDurationSeconds += route.durationSeconds;
    hopCount += 1;
  }

  return hopCount === 0
    ? { status: "unavailable" }
    : { status: "ready", totalDistanceMeters, totalDurationSeconds, hopCount };
}

const SCHEDULE_CONFLICT_BUFFER_SECONDS = 600;

export async function getDayScheduleConflicts(
  events: TripEvent[],
  tripId: string,
  tripTransitMode: TransitMode,
  walkThresholdMeters?: number | null,
  spendLookup?: () => boolean
): Promise<ScheduleConflict[]> {
  const timedLocatedEvents = events
    .filter(hasLocation)
    .filter(hasSchedule)
    .sort((first, second) => first.position - second.position);

  const routes = await resolveDayHopRoutes(timedLocatedEvents, tripTransitMode, walkThresholdMeters, spendLookup);

  const conflicts: ScheduleConflict[] = [];

  routes.forEach((route, hopIndex) => {
    if (route.status !== "ready") return;

    const previousEvent = timedLocatedEvents[hopIndex];
    const currentEvent = timedLocatedEvents[hopIndex + 1];
    const scheduledGapSeconds =
      (new Date(currentEvent.startAt!).getTime() - new Date(previousEvent.endAt!).getTime()) / 1000;

    if (route.durationSeconds + SCHEDULE_CONFLICT_BUFFER_SECONDS > scheduledGapSeconds) {
      conflicts.push({
        eventIndex: hopIndex + 1,
        previousEventId: previousEvent.id,
        currentEventId: currentEvent.id,
        travelTimeSeconds: route.durationSeconds,
        scheduledGapSeconds,
      });
    }
  });

  return conflicts;
}
