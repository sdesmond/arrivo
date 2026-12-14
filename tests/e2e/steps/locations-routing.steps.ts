import { expect, type APIResponse, type Page } from "@playwright/test";
import { getFloatingNow } from "../../../src/components/arrivo/active-trip-summary-events";
import { TransitMode, type GeoCoords } from "../../../src/data/types";
import { formatDistance } from "../../../src/lib/utils";
import { waitForApiResponse } from "../api-response";
import { Given, Then, When } from "../fixtures";
import { reloadPage } from "../page-reload";
import { seedRouteCache } from "../route-cache";

// Route rows are shared by coordinates: no other scenario may use this origin. It sits several kilometres from the
// location search stub, so no walk threshold changes the transit mode.
const STARTED_STOP: GeoCoords = { lat: 48.9356, lng: 2.4437 };
// Where the location search stub puts the address the scenario picks.
const SEARCHED_STOP: GeoCoords = { lat: 48.8534, lng: 2.3488 };
const CACHED_DISTANCE_METERS = 14_300;
// The reused conflict query step (schedule-conflict.steps.ts) expects this 1200 s drive and a 300 s gap between stops.
const CACHED_DURATION_SECONDS = 20 * 60;
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

Given("my active trip has a started stop and an upcoming stop without a location", async ({ page, scenario }) => {
  await seedRouteCache(STARTED_STOP, SEARCHED_STOP, TransitMode.Drive, CACHED_DISTANCE_METERS, CACHED_DURATION_SECONDS);
  // The production build ignores the mock date, so the trip is placed around the real clock. Offsets apply to the
  // floating value, which has no DST transitions to repeat or skip a date or an hour.
  const floatingNowMs = Math.floor(getFloatingNow(new Date()).getTime() / MINUTE_MS) * MINUTE_MS;
  const floatingAfter = (offsetMs: number) => new Date(floatingNowMs + offsetMs).toISOString();
  const startedAt = -30 * MINUTE_MS;
  const tripDays = [0, 1, 2].map((offset) => ({
    dayNumber: offset + 1,
    date: floatingAfter(startedAt + offset * DAY_MS).slice(0, 10),
    label: `Day ${offset + 1}`,
  }));
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        trip: { startDate: tripDays[0].date, endDate: tripDays[2].date },
        days: tripDays,
        // Both stops stay on one day even when the upcoming one starts after midnight. Five minutes between them is
        // less than the cached drive.
        events: [
          {
            name: "Hotel",
            position: 0,
            dayNumber: 1,
            startAt: floatingAfter(startedAt),
            endAt: floatingAfter(55 * MINUTE_MS),
            locationLat: STARTED_STOP.lat,
            locationLng: STARTED_STOP.lng,
          },
          {
            name: "Museum",
            position: 1,
            dayNumber: 1,
            startAt: floatingAfter(60 * MINUTE_MS),
            endAt: floatingAfter(90 * MINUTE_MS),
          },
        ],
      },
      setCurrent: true,
    },
  });
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: STARTED_STOP.lat, longitude: STARTED_STOP.lng });
});

const legacyRequests = new WeakMap<Page, string[]>();

Given("I am watching for legacy location and routing requests", async ({ page }) => {
  const paths: string[] = [];
  legacyRequests.set(page, paths);
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/mapbox/") || /^\/api\/trips\/[^/]+\/routing\//.test(pathname)) paths.push(pathname);
  });
});

When("I open my active trip", async ({ page, scenario }) => {
  await scenario.gotoCurrentTrip(page);
});

Then("the day shows the cached drive and one tight connection", async ({ page }) => {
  const strip = page.getByTestId("day-route-strip");
  await expect(strip).toContainText(`${formatDistance(CACHED_DISTANCE_METERS)} · 20 min · drive`);
  await expect(strip.getByText("1 tight connection today")).toBeVisible();
});

/** Loads the dashboard and proves the pill came from a distance query made by that load. */
async function expectDashboardDistance(
  page: Page,
  tripId: string,
  eventName: string,
  load: () => Promise<unknown>
): Promise<void> {
  const queried = waitForApiResponse(page, {
    method: "POST",
    path: `/api/v1/trips/${tripId}/routing/distance`,
    timeoutMs: 15_000,
  });
  await load();
  const response = await queried;
  expect(await response.request().headerValue("idempotency-key")).toBeNull();
  expect(await response.json()).toEqual({
    status: "ready",
    distanceMeters: CACHED_DISTANCE_METERS,
    durationSeconds: CACHED_DURATION_SECONDS,
  });

  const pill = page
    .locator('[data-testid="now-card"]')
    .getByRole("button", { name: `Open directions to ${eventName}, 20 min drive` });
  await expect(pill).toHaveText("14 km · 20 min drive");
}

Then("the dashboard shows the cached distance to {string}", async ({ page, scenario }, name: string) => {
  await expectDashboardDistance(page, scenario.currentTrip!.id, name, () => page.goto("/trips"));
});

Then(
  "the dashboard still shows the cached distance to {string} after reload",
  async ({ page, scenario }, name: string) => {
    await expectDashboardDistance(page, scenario.currentTrip!.id, name, () => reloadPage(page));
  }
);

Then("no legacy location or routing request was made", async ({ page }) => {
  expect(legacyRequests.get(page)).toEqual([]);
});

const routingAnswers = new WeakMap<Page, APIResponse>();

async function postRoutingDistance(page: Page, tripId: string, data: string): Promise<void> {
  routingAnswers.set(
    page,
    await page.request.post(`/api/v1/trips/${tripId}/routing/distance`, {
      headers: {
        "x-arrivo-client": "web",
        "content-type": "application/json",
        origin: new URL(page.url()).origin,
      },
      data,
    })
  );
}

When("I post a routing distance query with an unknown field", async ({ page, scenario }) => {
  const query = {
    origin: STARTED_STOP,
    destination: SEARCHED_STOP,
    transitMode: TransitMode.Drive,
    unexpected: true,
  };
  await postRoutingDistance(page, scenario.currentTrip!.id, JSON.stringify(query));
});

When("I post a routing distance query with malformed JSON", async ({ page, scenario }) => {
  await postRoutingDistance(page, scenario.currentTrip!.id, "{");
});

Then("the routing query answered {int} with code {string}", async ({ page }, status: number, code: string) => {
  const response = routingAnswers.get(page)!;
  expect(response.status()).toBe(status);
  expect((await response.json()).error.code).toBe(code);
});
