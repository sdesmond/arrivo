import { expect, type Page, type Response } from "@playwright/test";
import { expectRenderedDayRouteSummary, isDayRouteSummaryRequest } from "../day-route-summary";
import { Before, Given, Then } from "../fixtures";

Before({ tags: "@trip-with-located-events" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        events: [
          { name: "Museum", position: 0, dayNumber: 1, locationLat: 48.8566, locationLng: 2.3522 },
          { name: "Cafe", position: 1, dayNumber: 1, locationLat: 48.8606, locationLng: 2.3376 },
        ],
      },
      setCurrent: true,
    },
  });
});

Then("no day route strip is visible", async ({ page }) => {
  await expect(page.getByTestId("day-route-strip")).toHaveCount(0);
});

const daySummaryResponses = new WeakMap<Page, Response[]>();

Given("I am watching day route summary requests", async ({ page }) => {
  const responses: Response[] = [];
  daySummaryResponses.set(page, responses);
  page.on("response", (response) => {
    if (isDayRouteSummaryRequest(response.request())) responses.push(response);
  });
});

Then("a versioned day route summary query succeeds without an idempotency key", async ({ page }) => {
  const responses = daySummaryResponses.get(page);
  await expect.poll(() => responses?.length).toBeGreaterThan(0);
  const response = responses![0];
  expect(response.status()).toBe(200);
  expect(await response.request().headerValue("idempotency-key")).toBeNull();
});

Then("the day route strip renders the returned summary", async ({ page }) => {
  await expectRenderedDayRouteSummary(page, daySummaryResponses.get(page)![0]);
});
