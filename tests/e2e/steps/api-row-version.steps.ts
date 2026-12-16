import { expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import {
  checklistItems,
  days,
  documents,
  events,
  expenses,
  itineraryChecklists,
  itineraryNotes,
  notes,
  packingItems,
  reservations,
  tripPackingLists,
  trips,
} from "../../../src/db/schema";
import { apiClient } from "../anonymous-api";
import { headers } from "../api-support";
import { withE2EDb, type E2EDb } from "../e2e-db";
import { Given, Then, When } from "../fixtures";

/** Stored version of every trip-content row of one trip, keyed by table and row id. */
type VersionMap = Map<string, number>;

const remembered = new WeakMap<Page, VersionMap>();

async function readVersions(database: E2EDb, tripId: string): Promise<VersionMap> {
  const versions: VersionMap = new Map();
  const add = (table: string, rows: { id: string; version: number }[]) => {
    for (const row of rows) versions.set(`${table}:${row.id}`, row.version);
  };
  const tripSelection = { id: trips.id, version: trips.version };
  add("trips", await database.select(tripSelection).from(trips).where(eq(trips.id, tripId)));
  const dayRows = await database
    .select({ id: days.id, version: days.version })
    .from(days)
    .where(eq(days.tripId, tripId));
  add("days", dayRows);
  const dayIds = dayRows.map((row) => row.id);
  add(
    "events",
    await database.select({ id: events.id, version: events.version }).from(events).where(eq(events.tripId, tripId))
  );
  add(
    "reservations",
    await database
      .select({ id: reservations.id, version: reservations.version })
      .from(reservations)
      .where(eq(reservations.tripId, tripId))
  );
  add(
    "expenses",
    await database
      .select({ id: expenses.id, version: expenses.version })
      .from(expenses)
      .where(eq(expenses.tripId, tripId))
  );
  add(
    "documents",
    await database
      .select({ id: documents.id, version: documents.version })
      .from(documents)
      .where(eq(documents.tripId, tripId))
  );
  add(
    "trip_packing_lists",
    await database
      .select({ id: tripPackingLists.id, version: tripPackingLists.version })
      .from(tripPackingLists)
      .where(eq(tripPackingLists.tripId, tripId))
  );
  add(
    "packing_items",
    await database
      .select({ id: packingItems.id, version: packingItems.version })
      .from(packingItems)
      .where(eq(packingItems.tripId, tripId))
  );
  add(
    "notes",
    await database.select({ id: notes.id, version: notes.version }).from(notes).where(eq(notes.tripId, tripId))
  );
  if (dayIds.length > 0) {
    const checklistRows = await database
      .select({ id: itineraryChecklists.id, version: itineraryChecklists.version })
      .from(itineraryChecklists)
      .where(inArray(itineraryChecklists.dayId, dayIds));
    add("itinerary_checklists", checklistRows);
    add(
      "itinerary_notes",
      await database
        .select({ id: itineraryNotes.id, version: itineraryNotes.version })
        .from(itineraryNotes)
        .where(inArray(itineraryNotes.dayId, dayIds))
    );
    if (checklistRows.length > 0) {
      add(
        "checklist_items",
        await database
          .select({ id: checklistItems.id, version: checklistItems.version })
          .from(checklistItems)
          .where(
            inArray(
              checklistItems.checklistId,
              checklistRows.map((row) => row.id)
            )
          )
      );
    }
  }
  return versions;
}

function storedVersions(tripId: string): Promise<VersionMap> {
  return withE2EDb((database) => readVersions(database, tripId));
}

Given("I remember the stored row versions of the trip", async ({ page, scenario }) => {
  remembered.set(page, await storedVersions(scenario.currentTrip!.id));
});

function earlierVersions(page: Page): VersionMap {
  const earlier = remembered.get(page);
  if (!earlier) throw new Error("Row versions were not remembered");
  return earlier;
}

Then("no stored row version of the trip has changed", async ({ page, scenario }) => {
  const earlier = earlierVersions(page);
  expect(earlier.size).toBeGreaterThan(1);
  expect(await storedVersions(scenario.currentTrip!.id)).toEqual(earlier);
});

Then("the stored trip and each of its days rose by one version", async ({ page, scenario }) => {
  const earlier = earlierVersions(page);
  const later = await storedVersions(scenario.currentTrip!.id);
  const risen = [...later].filter(([key, version]) => version !== earlier.get(key));
  expect(risen.length).toBeGreaterThan(1);
  for (const [key, version] of risen) expect([key, version]).toEqual([key, earlier.get(key)! + 1]);
  expect(risen.map(([key]) => key.split(":")[0]).sort()).toEqual(
    ["trips", ...[...earlier.keys()].filter((key) => key.startsWith("days:")).map(() => "days")].sort()
  );
});

Then(
  "the checklist item API item is at version {int} and its checklist at version {int}",
  async ({ scenario }, itemVersion: number, checklistVersion: number) => {
    const versions = await storedVersions(scenario.currentTrip!.id);
    const checklistRows = [...versions].filter(([key]) => key.startsWith("itinerary_checklists:"));
    const itemRows = [...versions].filter(([key]) => key.startsWith("checklist_items:"));
    expect(itemRows.length).toBeGreaterThan(0);
    expect(itemRows.map(([, version]) => version)).toContain(itemVersion);
    expect(checklistRows.every(([, version]) => version === checklistVersion)).toBe(true);
  }
);

Then(
  "the trip snapshot lists the event {string} at version {int}",
  async ({ page, scenario }, name: string, version: number) => {
    const response = await (
      await apiClient(page)
    ).get(`/api/v1/trips/${scenario.currentTrip!.id}`, { headers: headers(page) });
    expect(response.status()).toBe(200);
    const snapshot = (await response.json()) as {
      days: { events: { name: string; version: number }[] }[];
      unscheduledEvents: { name: string; version: number }[];
    };
    const listed = [...snapshot.days.flatMap((day) => day.events), ...snapshot.unscheduledEvents].filter(
      (event) => event.name === name
    );
    expect(listed.map((event) => event.version)).toEqual([version]);
  }
);

Then(
  "exactly {int} stored rows rose by one version, all in {string}",
  async ({ page, scenario }, count: number, tables: string) => {
    const earlier = earlierVersions(page);
    const later = await storedVersions(scenario.currentTrip!.id);
    // A row that was deleted or created since has no earlier or later version to compare.
    const risen = [...earlier].flatMap(([key, version]) => {
      const now = later.get(key);
      return now !== undefined && now !== version ? [{ key, step: now - version }] : [];
    });
    expect(risen.filter((row) => row.step !== 1)).toEqual([]);
    expect(risen).toHaveLength(count);
    expect([...new Set(risen.map((row) => row.key.split(":")[0]))].sort()).toEqual(tables.split(",").sort());
  }
);

When("I POST a reservation that ends after the trip does", async ({ page, scenario }) => {
  const endDate = scenario.currentTrip!.endDate;
  if (!endDate) throw new Error("The scenario trip has no end date");
  const day = new Date(`${endDate}T00:00:00.000Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  const response = await (
    await apiClient(page)
  ).post(`/api/v1/trips/${scenario.currentTrip!.id}/reservations`, {
    headers: headers(page),
    data: {
      id: randomUUID(),
      type: "other",
      provider: "Row version tour",
      startAt: `${day.toISOString().slice(0, 10)}T10:00:00.000Z`,
    },
  });
  expect(response.status()).toBe(200);
});

Given("a packing section with two items and one ungrouped item", async ({ page, scenario }) => {
  const tripId = scenario.currentTrip!.id;
  const [section] = await withE2EDb((database) =>
    database
      .insert(packingItems)
      .values({ tripId, name: "Gear", position: 0, isLabel: true })
      .returning({ id: packingItems.id })
  );
  await withE2EDb((database) =>
    database.insert(packingItems).values([
      { tripId, name: "Hat", position: 1, labelId: section.id },
      { tripId, name: "Boots", position: 2, labelId: section.id },
      { tripId, name: "Passport", position: 3 },
    ])
  );
  sections.set(page, section.id);
});

const sections = new WeakMap<Page, string>();

When("I remove the packing section and ungroup its items", async ({ page, scenario }) => {
  const response = await (
    await apiClient(page)
  ).delete(`/api/v1/packing-items/${sections.get(page)}/section`, {
    headers: headers(page),
    data: { tripId: scenario.currentTrip!.id, mode: "move-items-to-ungrouped" },
  });
  expect(response.status()).toBe(204);
});
