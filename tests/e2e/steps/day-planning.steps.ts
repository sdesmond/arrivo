import { expect, type Locator, type Page } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { days, events, itineraryNotes } from "../../../src/db/schema";
import { formatCurrencyChipAmount } from "../../../src/lib/currencies";
import { withE2EDb } from "../e2e-db";
import {
  E2E_EVENT_DELETE,
  E2E_EVENT_REORDER_FIRST,
  E2E_EVENT_REORDER_SECOND,
  E2E_EVENT_UNTIMED,
  E2E_TRIP_START_DATE,
  e2eTripDateTime,
} from "../e2e-seed-data";
import { openFirstDay, TIMELINE_ITEMS } from "../day-planning-support";
import { waitForApiResponse } from "../api-response";
import {
  addLinkedCost,
  editLinkedCost,
  expectLinkedCostChip,
  expectNoLinkedCost,
  removeLinkedCost,
} from "../linked-cost";
import { Given, When, Then, Before } from "../fixtures";
import { reloadPage } from "../page-reload";

// A third reorderable event for the rapid-drag scenario; only this step file uses it.
const E2E_EVENT_REORDER_THIRD = { name: "Drag Third", position: 13 } as const;

async function eventIdOf(row: Locator): Promise<string> {
  const rowId = await row.getAttribute("id");
  if (!rowId?.startsWith("event-")) throw new Error(`Unexpected event row id ${rowId}.`);
  return rowId.slice("event-".length);
}

/** Arm before the save gesture and await after it: reloading first would abort the still-in-flight PATCH. */
function armEventPatch(page: Page, eventId: string) {
  return waitForApiResponse(page, { method: "PATCH", path: `/api/v1/events/${eventId}` });
}

/** Arm before the save gesture and await after it: reloading first would abort the still-in-flight PATCH. */
function armDayPatch(page: Page, dayId: string) {
  return waitForApiResponse(page, { method: "PATCH", path: `/api/v1/days/${dayId}` });
}

async function dayIdOf(tripId: string, dayNumber: number): Promise<string> {
  const [day] = await withE2EDb((db) =>
    db
      .select({ id: days.id })
      .from(days)
      .where(and(eq(days.tripId, tripId), eq(days.dayNumber, dayNumber)))
  );
  return day.id;
}

async function addEvent(page: Page, name: string): Promise<void> {
  await page
    .getByRole("button", { name: /add a place/i })
    .first()
    .click();
  await page.getByTitle("Add event").click();
  await page.getByPlaceholder("Event name").fill(name);
  await page.keyboard.press("Enter");
  await expect(page.locator('[id^="event-"]').filter({ hasText: name }).first()).toBeVisible({ timeout: 10_000 });
}

const ACTION_BAR_GEOMETRY_MEASURED_EVENT = "Measured action bar";
const ACTION_BAR_GEOMETRY_ATTACH_EVENT = "Attach geometry row";
const ACTION_BAR_GEOMETRY_EXPENSE_AMOUNT = 15;
const ACTION_BAR_GEOMETRY_EXPENSE_CURRENCY = "USD";

function actionBarGeometryRow(page: Page, eventName: string): Locator {
  return page.locator('[id^="event-"]').filter({ hasText: eventName }).first();
}

async function expectControlAtLeast44px(control: Locator): Promise<void> {
  await expect(control).toBeVisible();
  const rect = await control.evaluate((element) => element.getBoundingClientRect());
  expect(rect.width).toBeGreaterThanOrEqual(44);
  expect(rect.height).toBeGreaterThanOrEqual(44);
}

Before({ tags: "@trip-with-untimed-event" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        events: [{ ...E2E_EVENT_UNTIMED, dayNumber: 1 }],
      },
      setCurrent: true,
    },
  });
});

Before({ tags: "@trip-with-deletable-event" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        events: [{ ...E2E_EVENT_DELETE, dayNumber: 1 }],
      },
      setCurrent: true,
    },
  });
});

Before({ tags: "@trip-with-reorder-events" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        events: [
          { ...E2E_EVENT_REORDER_FIRST, dayNumber: 1 },
          { ...E2E_EVENT_REORDER_SECOND, dayNumber: 1 },
        ],
      },
      setCurrent: true,
    },
  });
});

Before({ tags: "@trip-with-three-reorder-events" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        events: [
          { ...E2E_EVENT_REORDER_FIRST, dayNumber: 1 },
          { ...E2E_EVENT_REORDER_SECOND, dayNumber: 1 },
          { ...E2E_EVENT_REORDER_THIRD, dayNumber: 1 },
        ],
      },
      setCurrent: true,
    },
  });
});

Before({ tags: "@trip-with-sortable-note-and-checklist" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        notes: [{ dayNumber: 1, position: 0, content: "Reorder note" }],
        checklists: [
          { dayNumber: 1, position: 1, title: "Reorder checklist", items: [{ text: "Sunscreen", position: 0 }] },
        ],
      },
      setCurrent: true,
    },
  });
});

Before({ tags: "@action-bar-geometry" }, async ({ scenario }) => {
  await scenario.materialize({
    user: { setCurrent: true },
    trip: {
      mother: "threeDayTrip",
      overrides: {
        events: [
          {
            name: ACTION_BAR_GEOMETRY_MEASURED_EVENT,
            position: 0,
            dayNumber: 1,
            startAt: e2eTripDateTime(0, "09:00:00"),
            endAt: e2eTripDateTime(0, "10:00:00"),
            locationName: "Senso-ji Temple",
            locationAddress: "2 Chome-3-1 Asakusa, Taito City, Tokyo",
            locationLat: 35.7148,
            locationLng: 139.7967,
          },
          {
            name: ACTION_BAR_GEOMETRY_ATTACH_EVENT,
            position: 1,
            dayNumber: 1,
          },
        ],
        documents: [
          {
            name: "Measured Doc",
            kind: "pdf",
            url: "https://example.com/measured-doc.pdf",
            eventName: ACTION_BAR_GEOMETRY_MEASURED_EVENT,
          },
        ],
        expenses: [
          {
            category: "activity",
            amount: ACTION_BAR_GEOMETRY_EXPENSE_AMOUNT,
            currency: ACTION_BAR_GEOMETRY_EXPENSE_CURRENCY,
            date: E2E_TRIP_START_DATE,
            eventName: ACTION_BAR_GEOMETRY_MEASURED_EVENT,
          },
        ],
      },
      setCurrent: true,
    },
  });
});

Given("I have an existing trip with days", async ({ page, scenario }) => {
  await scenario.signIn(page);
  await scenario.ensureCurrentTrip();
  await scenario.gotoCurrentTrip(page);
  await openFirstDay(page);
});

Given("I am on the trip detail page", async ({ page }) => {
  await expect(page).toHaveURL(/\/trips\/.+/);
});

When("I add a new event named {string}", async ({ page }, name: string) => {
  await addEvent(page, name);
});

Then("the day should contain {string}", async ({ page }, name: string) => {
  await expect(page.locator('[id^="event-"]').filter({ hasText: name }).first()).toBeVisible();
});

Given("a day has an event named {string}", async ({ page }, name: string) => {
  await addEvent(page, name);
});

When("I edit the event name to {string}", async ({ page }, newName: string) => {
  const row = page.locator('[id^="event-"]').last();
  const rowId = await row.getAttribute("id");
  const patch = armEventPatch(page, await eventIdOf(row));
  await row.hover();
  await row.locator("button").first().click();
  await page.locator(`#${rowId}`).getByRole("textbox").fill(newName);
  await page.keyboard.press("Enter");
  await patch;
});

When("I rename the event {string} to {string}", async ({ page }, name: string, newName: string) => {
  const row = page.locator('[id^="event-"]').filter({ hasText: name }).first();
  const rowId = await row.getAttribute("id");
  const patch = armEventPatch(page, await eventIdOf(row));
  await row.hover();
  await row.locator("button").first().click();
  await page.locator(`#${rowId}`).getByRole("textbox").fill(newName);
  await page.keyboard.press("Enter");
  await patch;
});

Then("the day should show {string}", async ({ page }, name: string) => {
  await expect(page.locator('[id^="event-"]').filter({ hasText: name }).first()).toBeVisible();
});

Given("a day has an event without a time", async ({ page }) => {
  const row = page.locator('[id^="event-"]').filter({ hasText: E2E_EVENT_UNTIMED.name }).first();
  await expect(row).toBeVisible();
});

Then(
  "restoring the event's empty {string} while its save is pending persists after reload",
  async ({ page }, field: string) => {
    const row = page.locator('[id^="event-"]').filter({ hasText: E2E_EVENT_UNTIMED.name }).first();
    const eventId = await eventIdOf(row);
    const endpoint = `**/api/v1/events/${eventId}`;
    const bodies: Record<string, unknown>[] = [];
    let releaseFirst!: () => void;
    const held = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    await page.route(endpoint, async (route) => {
      if (route.request().method() === "PATCH") {
        bodies.push(route.request().postDataJSON());
        if (bodies.length === 1) {
          await held;
        }
      }
      await route.continue();
    });
    try {
      if (field === "time") {
        await row.getByRole("button", { name: "Add time" }).click();
        await page.locator('input[type="time"]').first().fill("09:00");
      } else {
        await row.getByRole("button", { name: /add location/i }).click();
        await page.getByRole("dialog").getByRole("combobox").fill("Paris, France");
      }
      await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
      await expect
        .poll(() => bodies.length, { timeout: 5000, message: "First event PATCH must arrive while held" })
        .toBe(1);
      await expect(page.getByRole("dialog")).not.toBeVisible();
      await row.getByRole("button", { name: field === "time" ? "Add time" : /add location/i }).click();
      // Props remain empty while first request is held: an explicit Save must still clear it.
      if (field === "time") {
        await page.locator('input[type="time"]').first().fill("");
      } else {
        await page.getByRole("dialog").getByRole("combobox").fill("");
      }
      await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
      expect(bodies).toHaveLength(1);
      const saved = armEventPatch(page, eventId);
      const cleared = page.waitForResponse(
        (response) =>
          response.request().method() === "PATCH" &&
          new URL(response.url()).pathname === `/api/v1/events/${eventId}` &&
          response.request().postDataJSON()[field === "time" ? "startAt" : "locationAddress"] === null
      );
      releaseFirst();
      expect((await saved).ok()).toBe(true);
      expect((await cleared).ok()).toBe(true);
      expect(bodies).toEqual(
        field === "time"
          ? [
              {
                startAt: e2eTripDateTime(0, "09:00:00.000"),
                endAt: e2eTripDateTime(0, "09:00:00.000"),
              },
              { startAt: null, endAt: null },
            ]
          : [
              { locationAddress: "Paris, France", locationName: null, locationLat: null, locationLng: null },
              { locationAddress: null, locationName: null, locationLat: null, locationLng: null },
            ]
      );
      await reloadPage(page);
      await openFirstDay(page);
      await expect(row.getByRole("button", { name: field === "time" ? "Add time" : /add location/i })).toBeVisible();
      const [stored] = await withE2EDb((db) => db.select().from(events).where(eq(events.id, eventId)));
      if (field === "time") {
        expect(stored.startAt).toBeNull();
        expect(stored.endAt).toBeNull();
      } else {
        expect(stored.locationName).toBeNull();
        expect(stored.locationAddress).toBeNull();
        expect(stored.locationLat).toBeNull();
        expect(stored.locationLng).toBeNull();
      }
    } finally {
      releaseFirst();
      await page.unroute(endpoint);
    }
  }
);

When("I set the event location for {string} using the first lookup suggestion", async ({ page }, name: string) => {
  const row = page.locator('[id^="event-"]').filter({ hasText: name }).first();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: /add location/i }).click();
  const dialog = page.getByRole("dialog");
  const input = dialog.getByRole("combobox");
  const searched = waitForApiResponse(page, { method: "GET", path: "/api/v1/locations/search", timeoutMs: 10_000 });
  await input.fill("Par");
  await searched;
  await expect(dialog.getByRole("listbox")).toBeVisible({ timeout: 10_000 });
  await dialog.getByRole("option").first().click();
  await expect(input).toHaveValue("Paris, France");
  await expect(input).not.toHaveAttribute("aria-busy", "true", { timeout: 15_000 });
  const patch = armEventPatch(page, await eventIdOf(row));
  await dialog.getByRole("button", { name: "Save" }).click();
  await patch;
  await expect(dialog).not.toBeVisible({ timeout: 10_000 });
  await expect(row.getByRole("button", { name: /Paris, France/ })).toBeVisible({ timeout: 10_000 });
});

When("I open the time picker and set a start time", async ({ page }) => {
  const row = page.locator('[id^="event-"]').filter({ hasText: E2E_EVENT_UNTIMED.name }).first();
  await row.getByRole("button", { name: "Add time" }).click();
  await page.locator('input[type="time"]').first().fill("09:00");
  const patch = armEventPatch(page, await eventIdOf(row));
  await page.getByRole("button", { name: "Save" }).click();
  await patch;
});

Then("the event should display the time", async ({ page }) => {
  const eventRow = page.locator('[id^="event-"]').filter({ hasText: E2E_EVENT_UNTIMED.name }).first();
  await expect(eventRow.getByText(/\d+:\d{2}\s*(AM|PM)/i)).toBeVisible();
});

Then(
  "the event {string} still shows a time and the location {string}",
  async ({ page }, name: string, address: string) => {
    await openFirstDay(page);
    const row = page.locator('[id^="event-"]').filter({ hasText: name }).first();
    await expect(row.getByText(/\d+:\d{2}\s*(AM|PM)/i)).toBeVisible();
    await expect(row.getByRole("button", { name: new RegExp(address) })).toBeVisible({ timeout: 10_000 });
  }
);

Then("the event {string} should show location {string}", async ({ page }, name: string, address: string) => {
  await openFirstDay(page);
  const row = page.locator('[id^="event-"]').filter({ hasText: name }).first();
  await expect(row.getByRole("button", { name: new RegExp(address) })).toBeVisible({ timeout: 10_000 });
});

Then("the event {string} location is persisted with coordinates", async ({ scenario }, name: string) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Missing current scenario trip.");

  await withE2EDb(async (db) => {
    const [eventRow] = await db.select().from(events).where(eq(events.tripId, currentTrip.id));
    expect(eventRow).toBeDefined();
    expect(eventRow.name).toBe(name);
    expect(eventRow.locationName).toBeNull();
    expect(eventRow.locationAddress).toBe("Paris, France");
    expect(eventRow.locationLat).toBe(48.8534);
    expect(eventRow.locationLng).toBe(2.3488);
  });
});

// Arm before the click and await after it: reloading first would abort the still-in-flight DELETE.
async function deleteEventRow(page: Page, row: Locator): Promise<void> {
  const deleted = waitForApiResponse(page, { method: "DELETE", path: `/api/v1/events/${await eventIdOf(row)}` });
  await row.hover();
  await row.getByTitle("Delete event").click();
  await deleted;
  await row.waitFor({ state: "detached", timeout: 10_000 });
}

When("I delete that event", async ({ page }) => {
  await deleteEventRow(page, page.locator('[id^="event-"]').last());
});

When("I delete the event named {string}", async ({ page }, name: string) => {
  await deleteEventRow(page, page.locator('[id^="event-"]').filter({ hasText: name }).first());
});

Then("the event {string} is gone after reload", async ({ page, scenario }, name: string) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Current scenario trip is missing.");
  await reloadPage(page);
  const stored = await withE2EDb((db) =>
    db
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.tripId, currentTrip.id), eq(events.name, name)))
  );
  expect(stored).toHaveLength(0);
});

// The gap that follows `name` is the first "Insert item here" control after its row. The draft's own ID becomes the
// event ID, so the POST path is only known by day: arm before Enter and await after, or a reload aborts it.
When("I add an event named {string} below {string}", async ({ page, scenario }, name: string, above: string) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Current scenario trip is missing.");
  const [firstDay] = await withE2EDb((db) =>
    db
      .select({ id: days.id })
      .from(days)
      .where(and(eq(days.tripId, currentTrip.id), eq(days.dayNumber, 1)))
  );
  const created = waitForApiResponse(page, { method: "POST", path: `/api/v1/days/${firstDay.id}/events` });
  const aboveRow = page.locator('[id^="event-"]').filter({ hasText: above }).first();
  await aboveRow.locator('xpath=following::button[@title="Insert item here"][1]').click();
  await page.getByTitle("Add event").click();
  await page.getByPlaceholder("Event name").fill(name);
  await page.keyboard.press("Enter");
  await created;
  await expect(page.locator('[id^="event-"]').filter({ hasText: name }).first()).toBeVisible({ timeout: 10_000 });
});

Then(
  "{string} sits between {string} and {string} after reload",
  async ({ page, scenario }, name: string, above: string, below: string) => {
    const currentTrip = scenario.currentTrip;
    if (!currentTrip) throw new Error("Current scenario trip is missing.");
    await reloadPage(page);
    await openFirstDay(page);
    await expect(async () => {
      const tops: number[] = [];
      for (const rowName of [above, name, below]) {
        const box = await page.locator('[id^="event-"]').filter({ hasText: rowName }).first().boundingBox();
        expect(box).not.toBeNull();
        tops.push(box!.y);
      }
      expect(tops).toEqual([...tops].sort((left, right) => left - right));
    }).toPass({ timeout: 10_000 });
    const stored = await withE2EDb((db) =>
      db.select({ name: events.name }).from(events).where(eq(events.tripId, currentTrip.id)).orderBy(events.position)
    );
    expect(stored.map((row) => row.name)).toEqual([above, name, below]);
  }
);

Then("the day should not contain {string}", async ({ page }, name: string) => {
  await expect(page.locator('[id^="event-"]').filter({ hasText: name })).toHaveCount(0);
});

Given("a day has events {string} and {string} in order", async ({ page }, first: string, second: string) => {
  await expect(page.locator('[id^="event-"]').filter({ hasText: first }).first()).toBeVisible();
  await expect(page.locator('[id^="event-"]').filter({ hasText: second }).first()).toBeVisible();
});

async function expectLeadingHandleAtRest(page: Page, row: Locator, content: Locator) {
  const dragHandle = row.getByTitle("Drag to reorder");
  // Park the pointer away from every row so no hover state can reveal the handle
  await page.mouse.move(0, 0);
  await expectControlAtLeast44px(dragHandle);

  // toBeVisible ignores opacity, so multiply it down the ancestor chain
  await expect
    .poll(() =>
      dragHandle.evaluate((element) => {
        let opacity = 1;
        for (let node: Element | null = element; node; node = node.parentElement) {
          opacity *= Number(getComputedStyle(node).opacity);
        }
        return opacity;
      })
    )
    .toBe(1);

  const handleBox = await dragHandle.boundingBox();
  const contentBox = await content.boundingBox();
  if (!handleBox || !contentBox) throw new Error("Could not locate the drag handle and row content");
  expect(handleBox.x + handleBox.width).toBeLessThanOrEqual(contentBox.x);
}

Then("the drag handle for {string} is visible before its title without hovering", async ({ page }, name: string) => {
  const row = page.locator('[id^="event-"]').filter({ hasText: name }).first();
  await expectLeadingHandleAtRest(page, row, row.getByRole("button", { name, exact: true }));
});

Then("the note and checklist drag handles are visible before their content without hovering", async ({ page }) => {
  const note = page.locator('[id^="note-"]').filter({ hasText: "Reorder note" });
  await expectLeadingHandleAtRest(page, note, note.getByText("Reorder note"));
  const checklist = page.locator('[id^="checklist-"]').filter({ hasText: "Reorder checklist" });
  await expectLeadingHandleAtRest(page, checklist, checklist.getByText("Reorder checklist"));
  await expectControlAtLeast44px(checklist.locator("button").first());
});

// Arm before the drop and await after it: reloading first would abort the still-in-flight PUT.
async function armFirstDayOrderSave(page: Page, tripId: string) {
  const path = `/api/v1/days/${await firstDayId(tripId)}/order`;
  return { saved: waitForApiResponse(page, { method: "PUT", path }) };
}

When("I move the checklist above the note using the keyboard", async ({ page, scenario }) => {
  const dragHandle = page.getByRole("button", { name: "Reorder Reorder checklist", exact: true });
  const announcement = page.locator('[id^="DndLiveRegion"]');
  await dragHandle.focus();
  await page.keyboard.press("Space");
  // dnd-kit starts listening for arrow keys only after the lift, so wait for each announcement
  await expect(announcement.filter({ hasText: "Reorder checklist" })).toContainText("position 2 of 2");
  // The first arrow press can land before the sensor is ready to move; repeating it is safe at the top of the list.
  await expect(async () => {
    await page.keyboard.press("ArrowUp");
    await expect(announcement.filter({ hasText: "Reorder checklist" })).toContainText("position 1 of 2", {
      timeout: 1_000,
    });
  }).toPass({ timeout: 10_000 });
  const { saved } = await armFirstDayOrderSave(page, scenario.currentTrip!.id);
  await page.keyboard.press("Space");
  await saved;
  await expect(dragHandle).toBeFocused();
});

When("I drag the checklist above the note by its handle", async ({ page, scenario }) => {
  const dragHandle = page.locator('[id^="checklist-"]').getByTitle("Drag to reorder");
  await dragHandle.scrollIntoViewIfNeeded();
  const handleBox = await dragHandle.boundingBox();
  const noteBox = await page.locator('[id^="note-"]').boundingBox();
  if (!handleBox || !noteBox) throw new Error("Could not locate drag elements");

  // A real mouse gesture, so a header painted over the handle would fail this step
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(noteBox.x + noteBox.width / 2, noteBox.y + noteBox.height / 2, { steps: 10 });
  const { saved } = await armFirstDayOrderSave(page, scenario.currentTrip!.id);
  await page.mouse.up();
  await saved;
});

Then("the checklist should still be above the note after a reload", async ({ page }) => {
  await reloadPage(page);
  await openFirstDay(page);
  const checklist = page.locator('[id^="checklist-"]');
  const note = page.locator('[id^="note-"]');
  await expect(checklist).toBeVisible({ timeout: 10_000 });
  await expect(note).toBeVisible();
  await expect(async () => {
    const checklistBox = await checklist.boundingBox();
    const noteBox = await note.boundingBox();
    expect(checklistBox!.y).toBeLessThan(noteBox!.y);
  }).toPass({ timeout: 10_000 });
});

async function dayIdOfEvent(page: Page, name: string): Promise<string> {
  const eventId = await eventIdOf(page.locator('[id^="event-"]').filter({ hasText: name }).first());
  const [row] = await withE2EDb((db) => db.select({ dayId: events.dayId }).from(events).where(eq(events.id, eventId)));
  if (!row?.dayId) throw new Error(`Event "${name}" is not on a day.`);
  return row.dayId;
}

async function dragEventAbove(page: Page, source: string, target: string): Promise<void> {
  const sourceRow = page.locator('[id^="event-"]').filter({ hasText: source }).first();
  const targetRow = page.locator('[id^="event-"]').filter({ hasText: target }).first();
  const dragHandle = sourceRow.locator('[aria-roledescription="sortable"]');
  await expect(dragHandle).toBeAttached({ timeout: 10_000 });
  await dragHandle.scrollIntoViewIfNeeded();

  const handleBox = await dragHandle.boundingBox();
  const targetBox = await targetRow.boundingBox();
  if (!handleBox || !targetBox) throw new Error("Could not locate drag elements");

  const handleMidX = handleBox.x + handleBox.width / 2;
  const handleMidY = handleBox.y + handleBox.height / 2;
  const targetMidX = targetBox.x + targetBox.width / 2;
  const targetMidY = targetBox.y + targetBox.height / 2;

  await page.mouse.move(handleMidX, handleMidY);
  await page.mouse.down();
  await page.mouse.move(targetMidX, targetMidY, { steps: 10 });
  await page.mouse.up();
}

// Arm before the drop and await after it: reloading first would abort the still-in-flight PUT.
When("I drag {string} above {string}", async ({ page }, source: string, target: string) => {
  const dayId = await dayIdOfEvent(page, source);
  const saved = waitForApiResponse(page, { method: "PUT", path: `/api/v1/days/${dayId}/order` });
  await dragEventAbove(page, source, target);
  await saved;
});

const DAY_ORDER_PATH = /^\/api\/v1\/days\/[^/]+\/order$/;
const daySaves = new WeakMap<Page, { ok: number; failed: number }>();

function trackDayOrderSaves(page: Page): { ok: number; failed: number } {
  let saves = daySaves.get(page);
  if (!saves) {
    const counts = { ok: 0, failed: 0 };
    saves = counts;
    daySaves.set(page, counts);
    page.on("response", (response) => {
      if (response.request().method() !== "PUT" || !DAY_ORDER_PATH.test(new URL(response.url()).pathname)) return;
      if (response.ok()) counts.ok += 1;
      else counts.failed += 1;
    });
  }
  return saves;
}

When(
  "I drag {string} above {string} without waiting for the save",
  async ({ page }, source: string, target: string) => {
    trackDayOrderSaves(page);
    await dragEventAbove(page, source, target);
    // The optimistic order shows at once; the next drag must start from it, not from the pre-drop layout.
    await expect(async () => {
      const sourceBox = await page.locator('[id^="event-"]').filter({ hasText: source }).first().boundingBox();
      const targetBox = await page.locator('[id^="event-"]').filter({ hasText: target }).first().boundingBox();
      expect(sourceBox!.y).toBeLessThan(targetBox!.y);
    }).toPass({ timeout: 10_000 });
  }
);

Then("{int} day order saves complete without failure", async ({ page }, count: number) => {
  const saves = trackDayOrderSaves(page);
  await expect.poll(() => saves.ok, { timeout: 15_000 }).toBe(count);
  expect(saves.failed).toBe(0);
});

Then(
  "after reload the events are ordered {string}, {string} then {string}",
  async ({ page, scenario }, first: string, second: string, third: string) => {
    const currentTrip = scenario.currentTrip;
    if (!currentTrip) throw new Error("Current scenario trip is missing.");
    await reloadPage(page);
    await openFirstDay(page);
    const names = [first, second, third];
    await expect(async () => {
      const tops: number[] = [];
      for (const name of names) {
        const box = await page.locator('[id^="event-"]').filter({ hasText: name }).first().boundingBox();
        expect(box).not.toBeNull();
        tops.push(box!.y);
      }
      expect(tops).toEqual([...tops].sort((left, right) => left - right));
    }).toPass({ timeout: 10_000 });
    const stored = await withE2EDb((db) =>
      db
        .select({ name: events.name, position: events.position })
        .from(events)
        .where(eq(events.tripId, currentTrip.id))
        .orderBy(events.position)
    );
    expect(stored).toEqual(names.map((name, position) => ({ name, position })));
  }
);

Then("the order should be {string} then {string}", async ({ page, scenario }, first: string, second: string) => {
  await expect(async () => {
    const firstRow = page.locator('[id^="event-"]').filter({ hasText: first }).first();
    const secondRow = page.locator('[id^="event-"]').filter({ hasText: second }).first();
    await expect(firstRow).toBeVisible();
    await expect(secondRow).toBeVisible();
    const firstBox = await firstRow.boundingBox();
    const secondBox = await secondRow.boundingBox();
    expect(firstBox).not.toBeNull();
    expect(secondBox).not.toBeNull();
    expect(firstBox!.y).toBeLessThan(secondBox!.y);
  }).toPass({ timeout: 10_000 });

  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Current scenario trip is missing.");

  await expect(async () => {
    await withE2EDb(async (db) => {
      const orderedEvents = await db
        .select({ name: events.name, position: events.position })
        .from(events)
        .where(eq(events.tripId, currentTrip.id))
        .orderBy(events.position);

      expect(orderedEvents).toHaveLength(2);
      expect(orderedEvents[0].name).toBe(first);
      expect(orderedEvents[1].name).toBe(second);
    });
  }).toPass({ timeout: 10_000 });
});

async function firstDayId(tripId: string): Promise<string> {
  const [firstDay] = await withE2EDb((db) =>
    db
      .select({ id: days.id })
      .from(days)
      .where(and(eq(days.tripId, tripId), eq(days.dayNumber, 1)))
  );
  return firstDay.id;
}

async function noteIdOf(row: Locator): Promise<string> {
  const rowId = await row.getAttribute("id");
  if (!rowId?.startsWith("note-")) throw new Error(`Unexpected note row id ${rowId}.`);
  return rowId.slice("note-".length);
}

async function savedNoteVisible(page: Page, content: string): Promise<void> {
  // The draft row stays mounted (id note-draft, its textarea matching hasText) until the saved note arrives, so wait
  // for the saved row; a following gesture would otherwise race the in-flight write.
  await expect(page.locator('[id^="note-"]:not(#note-draft)').filter({ hasText: content })).toBeVisible({
    timeout: 10_000,
  });
}

// The draft's own ID becomes the note ID, so the POST path is only known by day. Arm before Enter and await after, or a
// reload aborts the still-in-flight request.
When("I add a note {string}", async ({ page, scenario }, content: string) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Current scenario trip is missing.");
  const created = waitForApiResponse(page, {
    method: "POST",
    path: `/api/v1/days/${await firstDayId(currentTrip.id)}/notes`,
  });
  await page
    .getByRole("button", { name: /add a place/i })
    .first()
    .click();
  await page.getByTitle("Add note").click();
  await page.getByPlaceholder("Add a note…").fill(content);
  await page.keyboard.press("Enter");
  await created;
  await savedNoteVisible(page, content);
});

When("I add a note {string} below {string}", async ({ page, scenario }, content: string, above: string) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Current scenario trip is missing.");
  const created = waitForApiResponse(page, {
    method: "POST",
    path: `/api/v1/days/${await firstDayId(currentTrip.id)}/notes`,
  });
  const aboveRow = page.locator('[id^="event-"]').filter({ hasText: above }).first();
  await aboveRow.locator('xpath=following::button[@title="Insert item here"][1]').click();
  await page.getByTitle("Add note").click();
  await page.getByPlaceholder("Add a note…").fill(content);
  await page.keyboard.press("Enter");
  await created;
  await savedNoteVisible(page, content);
});

Then("the note {string} should be visible on the timeline", async ({ page }, content: string) => {
  await expect(page.locator('[id^="note-"]').filter({ hasText: content })).toBeVisible();
});

Then("the note {string} should not be visible", async ({ page }, content: string) => {
  await expect(page.locator('[id^="note-"]').filter({ hasText: content })).toHaveCount(0);
});

When("I edit the note {string} to {string}", async ({ page }, oldContent: string, newContent: string) => {
  const noteEl = page.locator('[id^="note-"]').filter({ hasText: oldContent }).first();
  const saved = waitForApiResponse(page, {
    method: "PATCH",
    path: `/api/v1/itinerary-notes/${await noteIdOf(noteEl)}`,
  });
  await noteEl.getByRole("button", { name: oldContent, exact: true }).click();
  const textarea = noteEl.locator("textarea");
  await textarea.fill(newContent);
  await page.keyboard.press("Enter");
  await saved;
});

When("I delete the note {string}", async ({ page }, content: string) => {
  const noteEl = page.locator('[id^="note-"]').filter({ hasText: content }).first();
  const deleted = waitForApiResponse(page, {
    method: "DELETE",
    path: `/api/v1/itinerary-notes/${await noteIdOf(noteEl)}`,
  });
  await noteEl.hover();
  await noteEl.getByTitle("Delete note").click();
  await deleted;
});

Then("the note {string} persists after reload", async ({ page }, content: string) => {
  await reloadPage(page);
  await openFirstDay(page);
  await expect(page.locator('[id^="note-"]').filter({ hasText: content })).toBeVisible();
});

Then("the note {string} is gone after reload", async ({ page, scenario }, content: string) => {
  const currentTrip = scenario.currentTrip;
  if (!currentTrip) throw new Error("Current scenario trip is missing.");
  await reloadPage(page);
  await openFirstDay(page);
  await expect(page.locator('[id^="note-"]').filter({ hasText: content })).toHaveCount(0);
  const stored = await withE2EDb((db) =>
    db
      .select({ id: itineraryNotes.id })
      .from(itineraryNotes)
      .innerJoin(days, eq(days.id, itineraryNotes.dayId))
      .where(and(eq(days.tripId, currentTrip.id), eq(itineraryNotes.content, content)))
  );
  expect(stored).toHaveLength(0);
});

async function expectTimelineOrder(page: Page, expected: string): Promise<void> {
  await expect(async () => {
    const kinds = await page.locator(TIMELINE_ITEMS).evaluateAll((nodes) => nodes.map((node) => node.id.split("-")[0]));
    expect(kinds.join(", ")).toBe(expected);
  }).toPass({ timeout: 10_000 });
}

Then("after reload the timeline reads {string}", async ({ page }, expected: string) => {
  await reloadPage(page);
  await openFirstDay(page);
  await expectTimelineOrder(page, expected);
});

Then("the timeline reads {string}", async ({ page }, expected: string) => {
  await expectTimelineOrder(page, expected);
});

When("I add the day note {string}", async ({ page, scenario }, note: string) => {
  const saved = armDayPatch(page, await dayIdOf(scenario.currentTrip!.id, 1));
  await page.getByRole("button", { name: "Add a note", exact: true }).first().click();
  await page.getByPlaceholder("Add a note", { exact: true }).fill(note);
  await page.keyboard.press("Enter");
  await saved;
});

Then("the day note {string} is saved and shown after reload", async ({ page, scenario }, note: string) => {
  await reloadPage(page);
  await expect(page.getByRole("button", { name: note, exact: true })).toBeVisible();
  const [day] = await withE2EDb((db) =>
    db
      .select({ subtitle: days.subtitle })
      .from(days)
      .where(and(eq(days.tripId, scenario.currentTrip!.id), eq(days.dayNumber, 1)))
  );
  expect(day.subtitle).toBe(note);
});

When("I clear the day note {string}", async ({ page, scenario }, note: string) => {
  const saved = armDayPatch(page, await dayIdOf(scenario.currentTrip!.id, 1));
  await page.getByRole("button", { name: note, exact: true }).click();
  await page.getByPlaceholder("Add a note", { exact: true }).fill("");
  await page.keyboard.press("Enter");
  await saved;
});

Then("the first day shows no note after reload", async ({ page, scenario }) => {
  await reloadPage(page);
  await expect(page.getByRole("button", { name: "Add a note", exact: true }).first()).toBeVisible();
  const [day] = await withE2EDb((db) =>
    db
      .select({ subtitle: days.subtitle })
      .from(days)
      .where(and(eq(days.tripId, scenario.currentTrip!.id), eq(days.dayNumber, 1)))
  );
  expect(day.subtitle).toBeNull();
});

Given("the viewport is 375 by 812", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
});

Then(
  "the {string} row's Time, Cost, and Docs chips and Address segments each measure at least 44 by 44 pixels",
  async ({ page }, eventName: string) => {
    const row = actionBarGeometryRow(page, eventName);
    await expect(row).toBeVisible();

    await expectControlAtLeast44px(row.getByRole("button", { name: /9:00\s*AM/i }));
    await expectControlAtLeast44px(
      row.getByRole("button", {
        name: formatCurrencyChipAmount(ACTION_BAR_GEOMETRY_EXPENSE_AMOUNT, ACTION_BAR_GEOMETRY_EXPENSE_CURRENCY),
      })
    );
    await expectControlAtLeast44px(row.getByRole("button", { name: /doc/i }));
    await expectControlAtLeast44px(row.getByRole("button", { name: /open directions to/i }));
    await expectControlAtLeast44px(row.getByRole("button", { name: "Edit location" }));
  }
);

Then(
  "the {string} row's Attach chip and empty Address button each measure at least 44 by 44 pixels",
  async ({ page }, eventName: string) => {
    const row = actionBarGeometryRow(page, eventName);
    await expect(row).toBeVisible();

    await expectControlAtLeast44px(row.getByRole("button", { name: "Attach", exact: true }));
    await expectControlAtLeast44px(row.getByRole("button", { name: /add location/i }));
  }
);

Then("the untimed event asks for trip dates before a time", async ({ page }) => {
  // A time is stored as a full timestamp, so a day without a date can't hold one; the chip says so
  // instead of opening a dialog whose save would be silently dropped.
  await expect(page.getByText("Set dates to add a time")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Add time$/ })).toHaveCount(0);
});

When("I open the first day", async ({ page }) => {
  await openFirstDay(page);
});

function placeCostRow(page: Page, eventName: string): Locator {
  return page.locator('[id^="event-"]').filter({ hasText: eventName }).first();
}

When(
  "I add a {string} {string} cost in the {string} category to the event {string}",
  async ({ page, scenario }, amount: string, currency: string, category: string, eventName: string) => {
    await addLinkedCost(page, placeCostRow(page, eventName), scenario.currentTrip!.id, { amount, currency, category });
  }
);

When(
  "I change the cost of the event {string} from {string} {string} to {string}",
  async ({ page }, eventName: string, currency: string, current: string, amount: string) => {
    await editLinkedCost(
      page,
      placeCostRow(page, eventName),
      formatCurrencyChipAmount(Number(current), currency),
      amount
    );
  }
);

When(
  "I remove the cost of {string} {string} from the event {string}",
  async ({ page }, currency: string, current: string, eventName: string) => {
    await removeLinkedCost(page, placeCostRow(page, eventName), formatCurrencyChipAmount(Number(current), currency));
  }
);

When("I reload the browser page and reopen the first day", async ({ page }) => {
  await reloadPage(page);
  await page.waitForLoadState("domcontentloaded");
  await openFirstDay(page);
});

Then(
  "the event {string} shows a cost of {string} {string}",
  async ({ page }, eventName: string, currency: string, amount: string) => {
    await expectLinkedCostChip(placeCostRow(page, eventName), amount, currency);
  }
);

Then("the event {string} shows no cost", async ({ page }, eventName: string) => {
  await expectNoLinkedCost(placeCostRow(page, eventName));
});

When("I return to the Itinerary tab and reopen the first day", async ({ page }) => {
  await page.getByRole("button", { name: "Itinerary", exact: true }).click();
  await openFirstDay(page);
});
