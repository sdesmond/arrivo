import { randomInt } from "node:crypto";
import { expect } from "@playwright/test";
import { inArray } from "drizzle-orm";
import { routeCache } from "../../../src/db/schema";
import { ROUTE_CACHE_TTL_MS } from "../../../src/lib/route-cache-retention";
import { After, Given, Then } from "../fixtures";
import { withE2EDb } from "../e2e-db";
import { createRouteCacheRetentionFixture, type RouteCacheRetentionFixture } from "../route-cache-retention-fixture";

const FIXTURE_KEY = "routeCacheRetentionFixture";
const ROUTES_KEY = "routeCacheRetentionRoutes";

/** Origin latitudes of this scenario's rows; the band south of -80 is used by no other feature. */
interface CachedRoutes {
  expired: number;
  fresh: number;
}

function uniqueLatitude(): number {
  return Number((-80 - randomInt(1, 9_000_000) / 1_000_000).toFixed(6));
}

function storedOrigins(routes: CachedRoutes) {
  return withE2EDb(async (database) =>
    (
      await database
        .select({ originLat: routeCache.originLat })
        .from(routeCache)
        .where(inArray(routeCache.originLat, [routes.expired, routes.fresh]))
    ).map((row) => row.originLat)
  );
}

After(async ({ scenario }) => {
  await scenario.getValue<RouteCacheRetentionFixture>(FIXTURE_KEY)?.close();
  const routes = scenario.getValue<CachedRoutes>(ROUTES_KEY);
  if (routes) {
    await withE2EDb((database) =>
      database.delete(routeCache).where(inArray(routeCache.originLat, [routes.expired, routes.fresh]))
    );
  }
});

Given("I have an expired cached route and a fresh one", async ({ scenario }) => {
  const routes: CachedRoutes = { expired: uniqueLatitude(), fresh: uniqueLatitude() };
  while (routes.fresh === routes.expired) routes.fresh = uniqueLatitude();
  const now = Date.now();
  const row = (originLat: number, fetchedAt: Date) => ({
    originLat,
    originLng: 166.5,
    destLat: -77.8,
    destLng: 166.6,
    transitMode: "walk",
    distanceMeters: 100,
    durationSeconds: 60,
    fetchedAt,
  });
  await withE2EDb((database) =>
    database
      .insert(routeCache)
      .values([
        row(routes.expired, new Date(now - ROUTE_CACHE_TTL_MS - 60 * 60 * 1000)),
        row(routes.fresh, new Date(now)),
      ])
  );
  scenario.setValue(ROUTES_KEY, routes);
});

Then("my expired cached route is deleted", async ({ scenario }) => {
  const routes = scenario.getValue<CachedRoutes>(ROUTES_KEY)!;
  await expect.poll(() => storedOrigins(routes)).not.toContain(routes.expired);
});

Then("my fresh cached route is kept", async ({ scenario }) => {
  const routes = scenario.getValue<CachedRoutes>(ROUTES_KEY)!;
  expect(await storedOrigins(routes)).toEqual([routes.fresh]);
});

Given("an isolated route cache table", async ({ scenario }) => {
  scenario.setValue(FIXTURE_KEY, await createRouteCacheRetentionFixture());
});

Then("the route cache sweep verifies {string}", async ({ scenario }, testCase: string) => {
  await scenario.getValue<RouteCacheRetentionFixture>(FIXTURE_KEY)!.verify(testCase);
});
