import { randomInt } from "node:crypto";
import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { routeCache } from "../../../src/db/schema";
import { ROUTE_CACHE_TTL_MS } from "../../../src/lib/route-cache-retention";
import { After, Given, Then } from "../fixtures";
import { withE2EDb } from "../e2e-db";
import { createRouteCacheRetentionFixture, type RouteCacheRetentionFixture } from "../route-cache-retention-fixture";

const FIXTURE_KEY = "routeCacheRetentionFixture";
const ROUTES_KEY = "routeCacheRetentionRoutes";

/** Both rows share an origin latitude no other scenario or run uses. */
interface CachedRoutes {
  originLat: number;
}

const EXPIRED_LNG = 1;
const FRESH_LNG = 2;

function storedLongitudes({ originLat }: CachedRoutes) {
  return withE2EDb(async (database) =>
    (
      await database
        .select({ originLng: routeCache.originLng })
        .from(routeCache)
        .where(eq(routeCache.originLat, originLat))
    ).map((row) => row.originLng)
  );
}

After(async ({ scenario }) => {
  await scenario.getValue<RouteCacheRetentionFixture>(FIXTURE_KEY)?.close();
  const routes = scenario.getValue<CachedRoutes>(ROUTES_KEY);
  if (routes) {
    await withE2EDb((database) => database.delete(routeCache).where(eq(routeCache.originLat, routes.originLat)));
  }
});

Given("the route cache holds an expired route and a fresh one", async ({ scenario }) => {
  // Outside real latitudes, so no routing scenario can share these rows.
  const routes: CachedRoutes = { originLat: randomInt(1_000, 1_000_000) };
  const now = Date.now();
  const route = { originLat: routes.originLat, destLat: 0, destLng: 0, transitMode: "drive" };
  await withE2EDb((database) =>
    database.insert(routeCache).values([
      {
        ...route,
        originLng: EXPIRED_LNG,
        distanceMeters: 1,
        durationSeconds: 1,
        fetchedAt: new Date(now - ROUTE_CACHE_TTL_MS - 60_000),
      },
      { ...route, originLng: FRESH_LNG, distanceMeters: 1, durationSeconds: 1, fetchedAt: new Date(now - 60_000) },
    ])
  );
  scenario.setValue(ROUTES_KEY, routes);
});

Then("the expired cached route is deleted", async ({ scenario }) => {
  const routes = scenario.getValue<CachedRoutes>(ROUTES_KEY)!;
  await expect.poll(() => storedLongitudes(routes)).not.toContain(EXPIRED_LNG);
});

Then("the fresh cached route is kept", async ({ scenario }) => {
  const routes = scenario.getValue<CachedRoutes>(ROUTES_KEY)!;
  expect(await storedLongitudes(routes)).toEqual([FRESH_LNG]);
});

Given("an isolated route cache table", async ({ scenario }) => {
  scenario.setValue(FIXTURE_KEY, await createRouteCacheRetentionFixture());
});

Then("the route cache sweep verifies {string}", async ({ scenario }, testCase: string) => {
  await scenario.getValue<RouteCacheRetentionFixture>(FIXTURE_KEY)!.verify(testCase);
});
