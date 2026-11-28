import { expect, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { events } from "../../../src/db/schema";
import { apiClient } from "../anonymous-api";
import { headers } from "../api-support";
import { withE2EDb } from "../e2e-db";
import { Then } from "../fixtures";
import type { ScenarioFixtureContext } from "../scenario-fixture";

/** Posts one event to a day query of the current trip: its own, a missing one, then another trip's. */
async function expectTripScopedEvents(
  page: Page,
  scenario: ScenarioFixtureContext,
  endpoint: "day-summary" | "conflicts",
  ownedResult: unknown
): Promise<void> {
  const trip = await scenario.ensureCurrentTrip("threeDayTrip", {
    events: [{ name: "Owned event", position: 0, dayNumber: 1 }],
  });
  const { trip: otherTrip } = await scenario.materialize({
    trip: {
      mother: "threeDayTrip",
      overrides: { events: [{ name: "Foreign event", position: 0, dayNumber: 1 }] },
      setCurrent: false,
    },
  });
  const [owned, foreign] = await withE2EDb(async (database) =>
    Promise.all(
      [trip.id, otherTrip!.id].map(async (tripId) => {
        const [event] = await database
          .select({ id: events.id, name: events.name, position: events.position })
          .from(events)
          .where(eq(events.tripId, tripId));
        return event;
      })
    )
  );
  const client = await apiClient(page);
  const url = `/api/v1/trips/${trip.id}/routing/${endpoint}`;
  const control = await client.post(url, {
    headers: headers(page),
    data: { events: [owned], transitMode: "drive" },
  });
  expect(control.status()).toBe(200);
  expect(await control.json()).toEqual(ownedResult);

  for (const event of [{ ...owned, id: randomUUID() }, foreign]) {
    const response = await client.post(url, {
      headers: headers(page),
      data: { events: [event], transitMode: "drive" },
    });
    expect(response.status()).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "not_found" } });
  }
}

Then("the day summary API rejects missing and foreign trip events", async ({ page, scenario }) => {
  await expectTripScopedEvents(page, scenario, "day-summary", { status: "unavailable" });
});

Then("the schedule conflicts API rejects missing and foreign trip events", async ({ page, scenario }) => {
  await expectTripScopedEvents(page, scenario, "conflicts", []);
});
