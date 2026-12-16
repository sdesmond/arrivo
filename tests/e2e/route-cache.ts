import type { GeoCoords, TransitMode } from "../../src/data/types";
import { routeCache } from "../../src/db/schema";
import { withE2EDb } from "./e2e-db";

/**
 * Seeds one fresh route so a scenario gets a deterministic distance and duration without a provider lookup. Route rows
 * are shared by coordinates, so each scenario family uses its own.
 */
export async function seedRouteCache(
  origin: GeoCoords,
  destination: GeoCoords,
  transitMode: TransitMode,
  distanceMeters: number,
  durationSeconds: number
): Promise<void> {
  await withE2EDb(async (db) => {
    await db
      .insert(routeCache)
      .values({
        originLat: origin.lat,
        originLng: origin.lng,
        destLat: destination.lat,
        destLng: destination.lng,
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
  });
}
