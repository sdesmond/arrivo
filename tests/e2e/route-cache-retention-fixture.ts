import "dotenv/config";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { expect } from "@playwright/test";
import * as schemaTables from "../../src/db/schema";
import { ROUTE_CACHE_SWEEP_BATCH, ROUTE_CACHE_TTL_MS, purgeExpiredRoutes } from "../../src/lib/route-cache-retention";

/** A private schema holding an empty copy of `route_cache`, so each case sees only its own rows. */
export async function createRouteCacheRetentionFixture() {
  const schema = `route_cache_${randomUUID().replaceAll("-", "")}`;
  const connection = { search_path: schema, application_name: schema };
  const client = postgres(process.env.E2E_DATABASE_URL!, { connection });
  const database = drizzle(client, { schema: schemaTables });
  await client.unsafe(`create schema "${schema}"`);
  await client.unsafe(`create table "${schema}".route_cache (like public.route_cache including all)`);

  const now = new Date();
  const aged = (ageMs: number) => new Date(now.getTime() - ageMs).toISOString();
  const expired = aged(ROUTE_CACHE_TTL_MS + 60_000);
  /** The latitude names the row: the rest of its coordinate key stays fixed. */
  const seed = (originLat: number, fetchedAt: string, transitMode = "drive") =>
    client`insert into route_cache (origin_lat,origin_lng,destination_lat,destination_lng,transit_mode,distance_meters,duration_seconds,fetched_at) values (${originLat},0,0,0,${transitMode},1,1,${fetchedAt}::timestamptz)`;
  const keys = async () =>
    (await client`select origin_lat, transit_mode from route_cache order by origin_lat, transit_mode`).map(
      (row) => `${row.origin_lat}:${row.transit_mode}`
    );

  async function verify(testCase: string) {
    if (testCase === "cutoff") {
      await seed(1, expired);
      await seed(2, aged(ROUTE_CACHE_TTL_MS));
      await seed(3, aged(60_000));
      // Rows that differ only by mode are separate routes: the fresh one outlives its expired sibling.
      await seed(4, expired);
      await seed(4, aged(60_000), "walk");
      await purgeExpiredRoutes(database, now);
      expect(await keys()).toEqual(["2:drive", "3:drive", "4:walk"]);
      return;
    }
    if (testCase === "more than one batch") {
      await client`insert into route_cache (origin_lat,origin_lng,destination_lat,destination_lng,transit_mode,distance_meters,duration_seconds,fetched_at) select sequence,0,0,0,'drive',1,1,${expired}::timestamptz from generate_series(1,${ROUTE_CACHE_SWEEP_BATCH * 2 + 1}) sequence`;
      await seed(0, aged(60_000));
      await purgeExpiredRoutes(database, now);
      expect(await keys()).toEqual(["0:drive"]);
      return;
    }
    if (testCase === "row held by a writer") {
      await seed(1, expired);
      await seed(2, expired);
      const holder = postgres(process.env.E2E_DATABASE_URL!, { max: 1, connection });
      try {
        await holder.begin(async (transaction) => {
          await transaction`select origin_lat from route_cache where origin_lat=1 for update`;
          const start = Date.now();
          await purgeExpiredRoutes(database, now);
          expect(Date.now() - start).toBeLessThan(1000);
          expect(await keys()).toEqual(["1:drive"]);
        });
      } finally {
        await holder.end();
      }
      return;
    }
    if (testCase === "statement failure isolation") {
      await seed(1, expired);
      await client`alter table route_cache rename to unavailable_routes`;
      await expect(purgeExpiredRoutes(database, now)).resolves.toBeUndefined();
      await client`alter table unavailable_routes rename to route_cache`;
      expect(await keys()).toEqual(["1:drive"]);
      return;
    }
    throw new Error(`Unknown route cache retention case: ${testCase}`);
  }

  return {
    verify,
    async close() {
      try {
        await client.unsafe(`drop schema if exists "${schema}" cascade`);
      } finally {
        await client.end();
      }
    },
  };
}
export type RouteCacheRetentionFixture = Awaited<ReturnType<typeof createRouteCacheRetentionFixture>>;
