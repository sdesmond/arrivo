import { expect, type Page } from "@playwright/test";
import { desc, eq } from "drizzle-orm";
import { days, events, trips } from "../../../src/db/schema";
import { waitForApiResponse } from "../api-response";
import { withE2EDb } from "../e2e-db";
import {
  E2E_EVENT_UNTIMED,
  E2E_TRIP_FOURTH_DATE,
  E2E_TRIP_SECOND_DATE,
  E2E_TRIP_START_DATE,
  E2E_TRIP_THIRD_DATE,
} from "../e2e-seed-data";
import { When, Then, Before } from "../fixtures";
import { reloadPage } from "../page-reload";
import { waitForTripPatchResponse } from "../trip-patch-response";

async function lastDayIdOf(tripId: string): Promise<string> {
  const [day] = await withE2EDb((db) =>
    db.select({ id: days.id }).from(days).where(eq(days.tripId, tripId)).orderBy(desc(days.dayNumber)).limit(1)
  );
  return day.id;
}

/** The trips list shows the stored end date, in either date format the profile can choose. */
async function expectTripsListEndsOn(page: Page, trip: { id: string }, endDate: string): Promise<void> {
  const date = new Date(`${endDate}T12:00:00Z`);
  const month = date.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();
  await page.goto("/trips");
  await expect(
    page
      .locator(`a[href="/trips/${trip.id}"]`)
      .filter({ hasText: new RegExp(`— (${month} ${day}, ${year}|${day} ${month} ${year})`) })
      .first()
  ).toBeVisible();
}

async function clickDate(page: Page, isoDate: string): Promise<void> {
  const date = new Date(`${isoDate}T00:00:00`);
  const dataDay = `${date.getMonth() + 1}/${date.getDate()}/${date.getFullYear()}`;
  const dateButton = page.locator(`button[data-day="${dataDay}"]`).first();

  for (let attempt = 0; attempt < 12; attempt += 1) {
    if ((await dateButton.count()) > 0 && (await dateButton.isVisible())) {
      await dateButton.click();
      return;
    }

    const nextMonthButton = page.locator(".rdp-button_next");
    if (await nextMonthButton.count()) {
      await nextMonthButton.click();
    }
  }

  throw new Error(`Could not find calendar date ${isoDate}`);
}

function formatDayHeading(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function formatRangeDate(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatRangeLabel(startDate: string, endDate: string): string {
  return `${formatRangeDate(startDate)} — ${formatRangeDate(endDate)}`;
}

async function changeTripDateRange(page: Page, startDate: string, endDate: string): Promise<void> {
  const dialog = page.getByRole("dialog");
  const dateTrigger = dialog
    .getByRole("button")
    .filter({ hasText: /\b[A-Z][a-z]{2}\s+\d{1,2},\s+\d{4}\b/ })
    .or(dialog.getByRole("button", { name: "Pick a date range" }))
    .first();
  await dateTrigger.click();
  await clickDate(page, startDate);
  if (startDate !== endDate) {
    await clickDate(page, endDate);
  }
}

Before({ tags: "@day-append" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        trip: { name: "Append Day Trip", startDate: E2E_TRIP_START_DATE, endDate: E2E_TRIP_START_DATE },
        days: [{ dayNumber: 1, date: E2E_TRIP_START_DATE, label: "Day 1" }],
      },
      setCurrent: true,
    },
  });
});

Before({ tags: "@day-remove-empty" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        trip: { name: "Remove Empty Day Trip", startDate: E2E_TRIP_START_DATE, endDate: E2E_TRIP_SECOND_DATE },
        days: [
          { dayNumber: 1, date: E2E_TRIP_START_DATE, label: "Day 1" },
          { dayNumber: 2, date: E2E_TRIP_SECOND_DATE, label: "Day 2" },
        ],
      },
      setCurrent: true,
    },
  });
});

Before({ tags: "@dateless-trip" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: { mother: "datelessTrip", setCurrent: true },
  });
});

Before({ tags: "@dateless-trip-with-event" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "datelessTrip",
      overrides: { events: [{ ...E2E_EVENT_UNTIMED, dayNumber: 1 }] },
      setCurrent: true,
    },
  });
});

Before({ tags: "@day-remove-populated" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        trip: { name: "Populated Final Day Trip", startDate: E2E_TRIP_START_DATE, endDate: E2E_TRIP_SECOND_DATE },
        days: [
          { dayNumber: 1, date: E2E_TRIP_START_DATE, label: "Day 1" },
          { dayNumber: 2, date: E2E_TRIP_SECOND_DATE, label: "Day 2" },
        ],
        events: [{ name: "Final day booking", position: 0, dayNumber: 2 }],
      },
      setCurrent: true,
    },
  });
});

Before({ tags: "@date-edit-extend-end" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        trip: { name: "Edit Range Extend Trip", startDate: E2E_TRIP_START_DATE, endDate: null },
        days: [{ dayNumber: 1, date: E2E_TRIP_START_DATE, label: "Day 1" }],
      },
      setCurrent: true,
    },
  });
});

Before({ tags: "@date-edit-extend-start" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        trip: { name: "Edit Range Earlier Trip", startDate: E2E_TRIP_SECOND_DATE, endDate: E2E_TRIP_THIRD_DATE },
        days: [
          { dayNumber: 1, date: E2E_TRIP_SECOND_DATE, label: "Day 1" },
          { dayNumber: 2, date: E2E_TRIP_THIRD_DATE, label: "Day 2" },
        ],
      },
      setCurrent: true,
    },
  });
});

Before({ tags: "@date-edit-shorten-empty" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        trip: { name: "Shorten Empty Range Trip", startDate: E2E_TRIP_START_DATE, endDate: E2E_TRIP_THIRD_DATE },
        days: [
          { dayNumber: 1, date: E2E_TRIP_START_DATE, label: "Day 1" },
          { dayNumber: 2, date: E2E_TRIP_SECOND_DATE, label: "Day 2" },
          { dayNumber: 3, date: E2E_TRIP_THIRD_DATE, label: "Day 3" },
        ],
      },
      setCurrent: true,
    },
  });
});

Before({ tags: "@date-edit-keep-unscheduled" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        trip: { name: "Keep Unscheduled Edit Trip", startDate: E2E_TRIP_START_DATE, endDate: E2E_TRIP_SECOND_DATE },
        days: [
          { dayNumber: 1, date: E2E_TRIP_START_DATE, label: "Day 1" },
          { dayNumber: 2, date: E2E_TRIP_SECOND_DATE, label: "Day 2" },
        ],
        events: [{ name: "Final day booking", position: 0, dayNumber: 2 }],
      },
      setCurrent: true,
    },
  });
});

Before({ tags: "@date-edit-delete-events" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        trip: { name: "Delete Displaced Events Trip", startDate: E2E_TRIP_START_DATE, endDate: E2E_TRIP_SECOND_DATE },
        days: [
          { dayNumber: 1, date: E2E_TRIP_START_DATE, label: "Day 1" },
          { dayNumber: 2, date: E2E_TRIP_SECOND_DATE, label: "Day 2" },
        ],
        events: [{ name: "Final day booking", position: 0, dayNumber: 2 }],
      },
      setCurrent: true,
    },
  });
});

When("I add a day to the itinerary", async ({ page, scenario }) => {
  const added = waitForApiResponse(page, { method: "POST", path: `/api/v1/trips/${scenario.currentTrip!.id}/days` });
  await page.getByRole("button", { name: "Add Day" }).click();
  await added;
  await expect(page.getByText(formatDayHeading(E2E_TRIP_SECOND_DATE))).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/\b2 days\b/)).toBeVisible();
  await expect(page.getByText(formatRangeLabel(E2E_TRIP_START_DATE, E2E_TRIP_SECOND_DATE))).toBeVisible();
});

Then("the appended day and advanced end date are persisted", async ({ page, scenario }) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Missing current scenario trip.");

  await withE2EDb(async (db) => {
    const tripDays = await db.select().from(days).where(eq(days.tripId, currentTrip.id));
    const [trip] = await db.select().from(trips).where(eq(trips.id, currentTrip.id));
    expect(tripDays).toHaveLength(2);
    expect(tripDays.find((day) => day.dayNumber === 2)?.date).toBe(E2E_TRIP_SECOND_DATE);
    expect(trip.endDate).toBe(E2E_TRIP_SECOND_DATE);
  });
  await expectTripsListEndsOn(page, currentTrip, E2E_TRIP_SECOND_DATE);
});

When("I remove the final empty day", async ({ page, scenario }) => {
  const removed = waitForApiResponse(page, {
    method: "DELETE",
    path: `/api/v1/days/${await lastDayIdOf(scenario.currentTrip!.id)}`,
  });
  await page.getByTitle("Remove day").last().click();
  await removed;
  await expect(page.getByText(formatDayHeading(E2E_TRIP_SECOND_DATE))).not.toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/\b1 day\b/)).toBeVisible();
});

Then("only the preceding day remains scheduled", async ({ page, scenario }) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Missing current scenario trip.");

  await withE2EDb(async (db) => {
    const tripDays = await db.select().from(days).where(eq(days.tripId, currentTrip.id));
    const [trip] = await db.select().from(trips).where(eq(trips.id, currentTrip.id));
    expect(tripDays).toHaveLength(1);
    expect(trip.endDate).toBe(E2E_TRIP_START_DATE);
  });
  await expectTripsListEndsOn(page, currentTrip, E2E_TRIP_START_DATE);
});

Then("the remove day control is not visible", async ({ page }) => {
  await expect(page.getByTitle("Remove day")).not.toBeVisible();
});

When("I add a day to a dateless itinerary", async ({ page, scenario }) => {
  const added = waitForApiResponse(page, { method: "POST", path: `/api/v1/trips/${scenario.currentTrip!.id}/days` });
  await page.getByRole("button", { name: "Add Day" }).click();
  await added;
  await expect(page.getByText("Day 2")).toBeVisible({ timeout: 10_000 });
});

Then("Day 2 is appended without a date", async ({ scenario }) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Missing current scenario trip.");

  await withE2EDb(async (db) => {
    const tripDays = await db.select().from(days).where(eq(days.tripId, currentTrip.id));
    expect(tripDays).toHaveLength(2);
    expect(tripDays.find((day) => day.dayNumber === 2)?.date).toBeNull();
  });
});

When("I click Set trip dates", async ({ page }) => {
  await page.getByRole("button", { name: /set trip dates/i }).click();
});

Then("the trip edit sheet is open", async ({ page }) => {
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 5_000 });
  await expect(page.getByText("Edit Trip")).toBeVisible();
});

When("I request removal of the populated final day", async ({ page }) => {
  await page.getByTitle("Remove day").last().click();
});

Then("planned content deletion is disclosed", async ({ page }) => {
  await expect(page.getByText(/planned content will be deleted/i)).toBeVisible();
});

When("I confirm destructive day removal", async ({ page, scenario }) => {
  // The first click already got the 409 that opened this dialog; only the confirmed request is awaited here.
  const removed = waitForApiResponse(page, {
    method: "DELETE",
    path: `/api/v1/days/${await lastDayIdOf(scenario.currentTrip!.id)}`,
  });
  await page.getByRole("button", { name: "Remove Day", exact: true }).click();
  await removed;
  await expect(page.getByText(formatDayHeading(E2E_TRIP_SECOND_DATE))).not.toBeVisible({ timeout: 10_000 });
});

Then("the populated final day and its content are deleted", async ({ page, scenario }) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Missing current scenario trip.");

  await withE2EDb(async (db) => {
    const tripDays = await db.select().from(days).where(eq(days.tripId, currentTrip.id));
    const remainingEvents = await db.select().from(events).where(eq(events.tripId, currentTrip.id));
    const [trip] = await db.select().from(trips).where(eq(trips.id, currentTrip.id));
    expect(tripDays).toHaveLength(1);
    expect(remainingEvents).toHaveLength(0);
    expect(trip.endDate).toBe(E2E_TRIP_START_DATE);
  });
  await reloadPage(page);
  await expect(page.getByText(formatDayHeading(E2E_TRIP_SECOND_DATE))).not.toBeVisible();
  await expectTripsListEndsOn(page, currentTrip, E2E_TRIP_START_DATE);
});

When(
  "I change the trip date range to {string} through {string}",
  async ({ page }, startDate: string, endDate: string) => {
    await changeTripDateRange(page, startDate, endDate);
  }
);

When("I change the trip date range to the default future trip dates", async ({ page }) => {
  await changeTripDateRange(page, E2E_TRIP_START_DATE, E2E_TRIP_THIRD_DATE);
});

When("I shorten the trip date range to the first future trip day", async ({ page }) => {
  await changeTripDateRange(page, E2E_TRIP_START_DATE, E2E_TRIP_START_DATE);
});

When("I shift the trip date range one day later", async ({ page }) => {
  await changeTripDateRange(page, E2E_TRIP_SECOND_DATE, E2E_TRIP_FOURTH_DATE);
});

When("I save the trip date change", async ({ page }) => {
  const saved = waitForTripPatchResponse(page);
  await page.getByRole("button", { name: "Save changes" }).click();
  await saved;
});

Then("the edited trip includes the appended scheduled days", async ({ page, scenario }) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Missing current scenario trip.");

  await expect(page.getByText(formatDayHeading(E2E_TRIP_THIRD_DATE))).toBeVisible({ timeout: 10_000 });
  await withE2EDb(async (db) => {
    const tripDays = await db.select().from(days).where(eq(days.tripId, currentTrip.id));
    const [trip] = await db.select().from(trips).where(eq(trips.id, currentTrip.id));
    expect(tripDays).toHaveLength(3);
    expect(trip.endDate).toBe(E2E_TRIP_THIRD_DATE);
  });
});

Then("the edited trip includes the prepended scheduled days", async ({ page, scenario }) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Missing current scenario trip.");

  await expect(page.getByText(formatDayHeading(E2E_TRIP_START_DATE))).toBeVisible({ timeout: 10_000 });
  await withE2EDb(async (db) => {
    const tripDays = await db.select().from(days).where(eq(days.tripId, currentTrip.id));
    const [trip] = await db.select().from(trips).where(eq(trips.id, currentTrip.id));
    expect(tripDays).toHaveLength(3);
    expect(tripDays.find((day) => day.dayNumber === 1)?.date).toBe(E2E_TRIP_START_DATE);
    expect(trip.startDate).toBe(E2E_TRIP_START_DATE);
  });
});

Then("the empty removed days are deleted without a warning", async ({ page, scenario }) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Missing current scenario trip.");

  await expect(page.getByRole("alertdialog")).not.toBeVisible();
  await expect(page.getByText(formatDayHeading(E2E_TRIP_THIRD_DATE))).not.toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/\b1 day\b/)).toBeVisible({ timeout: 10_000 });
  await withE2EDb(async (db) => {
    const tripDays = await db.select().from(days).where(eq(days.tripId, currentTrip.id));
    const [trip] = await db.select().from(trips).where(eq(trips.id, currentTrip.id));
    expect(tripDays).toHaveLength(1);
    expect(trip.endDate).toBe(E2E_TRIP_START_DATE);
  });
});

Then("the trip edit warning explains the removed trip dates", async ({ page }) => {
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expect(
    page.getByText(
      /Your new trip dates will remove events \(along with their notes and documents\) you had planned for/i
    )
  ).toBeVisible();
});

When("I keep the displaced events as unscheduled", async ({ page }) => {
  const saved = waitForTripPatchResponse(page);
  await page.getByRole("button", { name: "Keep Events" }).click();
  await saved;
  await expect(page.getByRole("alertdialog")).not.toBeVisible({ timeout: 10_000 });
});

Then("the removed day's events are persisted as unscheduled", async ({ page, scenario }) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Missing current scenario trip.");

  await expect(page.getByText("Unscheduled Events")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Final day booking")).toBeVisible();
  await withE2EDb(async (db) => {
    const remainingEvents = await db.select().from(events).where(eq(events.tripId, currentTrip.id));
    const tripDays = await db.select().from(days).where(eq(days.tripId, currentTrip.id));
    expect(tripDays).toHaveLength(1);
    expect(remainingEvents).toHaveLength(1);
    expect(remainingEvents[0].dayId).toBeNull();
    expect(remainingEvents[0].displacedDate).toBe(E2E_TRIP_SECOND_DATE);
  });
});

When("I delete the displaced events", async ({ page }) => {
  await page.getByRole("button", { name: "Remove Events" }).click();
  await expect(page.getByRole("alertdialog")).not.toBeVisible({ timeout: 10_000 });
});

Then("the removed day's events are deleted after the date change", async ({ page, scenario }) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Missing current scenario trip.");

  await expect(page.getByText(formatDayHeading(E2E_TRIP_SECOND_DATE))).not.toBeVisible({ timeout: 10_000 });
  await withE2EDb(async (db) => {
    const tripDays = await db.select().from(days).where(eq(days.tripId, currentTrip.id));
    const remainingEvents = await db.select().from(events).where(eq(events.tripId, currentTrip.id));
    const [trip] = await db.select().from(trips).where(eq(trips.id, currentTrip.id));
    expect(tripDays).toHaveLength(1);
    expect(remainingEvents).toHaveLength(0);
    expect(trip.endDate).toBe(E2E_TRIP_START_DATE);
  });
});

Then("mixed trip changes have not been stored", async ({ scenario }) => {
  const [trip] = await withE2EDb((database) =>
    database.select().from(trips).where(eq(trips.id, scenario.currentTrip!.id))
  );
  expect(trip.name).toBe("Keep Unscheduled Edit Trip");
  expect(trip.endDate).toBe(E2E_TRIP_SECOND_DATE);
});
When("I cancel the trip date warning", async ({ page }) => {
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("alertdialog")).not.toBeVisible();
});
When("I confirm the mixed trip edit", async ({ page }) => {
  await expect(page.getByRole("alertdialog")).toBeVisible();
  const saved = waitForTripPatchResponse(page);
  await page.getByRole("alertdialog").getByRole("button", { name: "Keep Events" }).click();
  await saved;
});
Then("mixed trip changes are stored together", async ({ page, scenario }) => {
  await reloadPage(page);
  const [trip] = await withE2EDb((database) =>
    database.select().from(trips).where(eq(trips.id, scenario.currentTrip!.id))
  );
  expect(trip.name).toBe("Mixed edit");
  expect(trip.endDate).toBe(E2E_TRIP_START_DATE);
});
