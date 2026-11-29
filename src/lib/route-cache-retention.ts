import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * How long a cached route is reused. The sweep deletes rows past it: they are never read again, and distance
 * lookups key them on the traveler's own position.
 */
export const ROUTE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const ROUTE_CACHE_SWEEP_BATCH = 1000;
export const ROUTE_CACHE_SWEEP_MAX_BATCHES = 20;

export type RouteCacheRetentionDatabase = Pick<typeof db, "transaction">;

/**
 * Deletes expired routes, a bounded batch per short transaction. Rows a writer holds are skipped: a route being
 * refreshed right now gets a new `fetched_at`. Never throws.
 */
export async function purgeExpiredRoutes(
  database: RouteCacheRetentionDatabase = db,
  now: Date = new Date()
): Promise<void> {
  const cutoff = new Date(now.getTime() - ROUTE_CACHE_TTL_MS).toISOString();
  try {
    for (let batch = 0; batch < ROUTE_CACHE_SWEEP_MAX_BATCHES; batch += 1) {
      const deleted = await database.transaction(async (transaction) => {
        await transaction.execute(sql`select set_config('statement_timeout', '2000ms', true)`);
        return transaction.execute(sql`
          with candidates as materialized (
            select origin_lat, origin_lng, destination_lat, destination_lng, transit_mode from route_cache
            where fetched_at < ${cutoff}::timestamptz
            limit ${ROUTE_CACHE_SWEEP_BATCH} for update skip locked
          )
          delete from route_cache stored using candidates
          where stored.origin_lat = candidates.origin_lat and stored.origin_lng = candidates.origin_lng
            and stored.destination_lat = candidates.destination_lat
            and stored.destination_lng = candidates.destination_lng
            and stored.transit_mode = candidates.transit_mode
            and stored.fetched_at < ${cutoff}::timestamptz
          returning 1 as deleted
        `);
      });
      if (deleted.length < ROUTE_CACHE_SWEEP_BATCH) return;
    }
  } catch (error) {
    console.error(`[route-cache-retention] sweep failed (${error instanceof Error ? error.name : "UnknownError"})`);
  }
}
