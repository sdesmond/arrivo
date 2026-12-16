import "dotenv/config";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { expect } from "@playwright/test";
import * as schemaTables from "../../src/db/schema";
import {
  ROUTE_CACHE_SWEEP_BATCH,
  ROUTE_CACHE_TTL_MS,
  purgeExpiredRouteCache,
} from "../../src/lib/route-cache-retention";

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
  // Each row is told apart by its origin latitude.
  const seed = (originLat: number, fetchedAt: string) =>
    client`insert into route_cache (origin_lat,origin_lng,destination_lat,destination_lng,transit_mode,distance_meters,duration_seconds,fetched_at) values (${originLat},0,0,0,'walk',100,60,${fetchedAt}::timestamptz)`;
  const origins = async () =>
    (await client`select origin_lat from route_cache order by origin_lat`).map((row) => Number(row.origin_lat));

  async function verify(testCase: string) {
    if (testCase === "cutoff") {
      await seed(1, expired);
      await seed(2, aged(ROUTE_CACHE_TTL_MS));
      await seed(3, aged(0));
      // Rows sharing the expired row's origin latitude, each differing in one other key column, prove the delete
      // matches on the whole key rather than on the latitude alone.
      const sibling = (lng: number, destLat: number, destLng: number, mode: string, fetchedAt: string) =>
        client`insert into route_cache (origin_lat,origin_lng,destination_lat,destination_lng,transit_mode,distance_meters,duration_seconds,fetched_at) values (1,${lng},${destLat},${destLng},${mode},100,60,${fetchedAt}::timestamptz)`;
      await sibling(5, 0, 0, "walk", aged(0)); // origin_lng differs, fresh
      await sibling(6, 0, 0, "walk", expired); // origin_lng differs, expired
      await sibling(0, 5, 0, "walk", aged(0)); // destination_lat differs, fresh
      await sibling(0, 0, 6, "walk", expired); // destination_lng differs, expired
      await sibling(0, 0, 0, "drive", aged(0)); // transit_mode differs, fresh
      await sibling(0, 0, 0, "transit", expired); // transit_mode differs, expired
      await purgeExpiredRouteCache(database, now);
      const keys =
        await client`select origin_lat,origin_lng,destination_lat,destination_lng,transit_mode from route_cache order by origin_lat,origin_lng,destination_lat,destination_lng,transit_mode`;
      expect(
        keys.map((row) =>
          [row.origin_lat, row.origin_lng, row.destination_lat, row.destination_lng, row.transit_mode].join(":")
        )
      ).toEqual(["1:0:0:0:drive", "1:0:5:0:walk", "1:5:0:0:walk", "2:0:0:0:walk", "3:0:0:0:walk"]);
      return;
    }
    if (testCase === "more than one batch") {
      await client`insert into route_cache (origin_lat,origin_lng,destination_lat,destination_lng,transit_mode,distance_meters,duration_seconds,fetched_at) select sequence,1,0,0,'walk',100,60,${expired}::timestamptz from generate_series(1,${ROUTE_CACHE_SWEEP_BATCH * 2 + 1}) sequence`;
      await seed(-1, aged(60_000));
      await purgeExpiredRouteCache(database, now);
      expect(await origins()).toEqual([-1]);
      return;
    }
    if (testCase === "row held by a writer") {
      await seed(1, expired);
      await seed(2, expired);
      const holder = postgres(process.env.E2E_DATABASE_URL!, { max: 1, connection });
      try {
        await holder.begin(async (transaction) => {
          await transaction`select origin_lat from route_cache where origin_lat = 1 for update`;
          const start = Date.now();
          await purgeExpiredRouteCache(database, now);
          expect(Date.now() - start).toBeLessThan(1000);
          expect(await origins()).toEqual([1]);
        });
      } finally {
        await holder.end();
      }
      return;
    }
    if (testCase === "statement failure isolation") {
      await seed(1, expired);
      await client`alter table route_cache rename to unavailable_route_cache`;
      await expect(purgeExpiredRouteCache(database, now)).resolves.toBeUndefined();
      await client`alter table unavailable_route_cache rename to route_cache`;
      expect(await origins()).toEqual([1]);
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
