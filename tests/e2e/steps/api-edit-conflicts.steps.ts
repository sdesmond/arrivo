import { expect, type APIResponse, type Page } from "@playwright/test";
import { and, desc, eq } from "drizzle-orm";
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
import { E2E_TRIP_START_DATE } from "../e2e-seed-data";
import { withE2EDb } from "../e2e-db";
import { apiClient } from "../anonymous-api";
import { headers } from "../api-support";
import { Given, Then, When } from "../fixtures";

interface StoredRow {
  version: number;
  text: string | null;
}
/** One trip-content resource: how to seed a row, address it, edit it as another client would, and read it back. */
interface Resource {
  seed(tripId: string): Promise<string>;
  url(id: string): string;
  patchBody(tripId: string, text: string): Record<string, unknown>;
  deleteBody(tripId: string): Record<string, unknown>;
  read(id: string): Promise<StoredRow | undefined>;
  write(id: string, text: string): Promise<void>;
}

async function firstId(query: Promise<{ id: string }[]>): Promise<string> {
  const [row] = await query;
  if (!row) throw new Error("The scenario trip has no row of this kind");
  return row.id;
}
async function firstRow(query: Promise<StoredRow[]>): Promise<StoredRow | undefined> {
  return (await query)[0];
}

const RESOURCES: Record<string, Resource> = {
  trip: {
    seed: async (tripId) => tripId,
    url: (id) => `/api/v1/trips/${id}`,
    patchBody: (_tripId, text) => ({ name: text }),
    deleteBody: () => ({}),
    read: (id) =>
      withE2EDb((database) =>
        firstRow(database.select({ version: trips.version, text: trips.name }).from(trips).where(eq(trips.id, id)))
      ),
    write: (id, text) =>
      withE2EDb(async (database) => {
        await database.update(trips).set({ name: text }).where(eq(trips.id, id));
      }),
  },
  day: {
    // The last day, which has no content in the scenario trip, so a fresh delete succeeds.
    seed: (tripId) =>
      withE2EDb((database) =>
        firstId(
          database
            .select({ id: days.id })
            .from(days)
            .where(eq(days.tripId, tripId))
            .orderBy(desc(days.dayNumber))
            .limit(1)
        )
      ),
    url: (id) => `/api/v1/days/${id}`,
    patchBody: (_tripId, text) => ({ label: text }),
    deleteBody: (tripId) => ({ tripId }),
    read: (id) =>
      withE2EDb((database) =>
        firstRow(database.select({ version: days.version, text: days.label }).from(days).where(eq(days.id, id)))
      ),
    write: (id, text) =>
      withE2EDb(async (database) => {
        await database.update(days).set({ label: text }).where(eq(days.id, id));
      }),
  },
  "day-note": {
    seed: (tripId) =>
      withE2EDb((database) =>
        firstId(
          database
            .select({ id: itineraryNotes.id })
            .from(itineraryNotes)
            .innerJoin(days, eq(itineraryNotes.dayId, days.id))
            .where(eq(days.tripId, tripId))
            .limit(1)
        )
      ),
    url: (id) => `/api/v1/itinerary-notes/${id}`,
    patchBody: (_tripId, text) => ({ content: text }),
    deleteBody: (tripId) => ({ tripId }),
    read: (id) =>
      withE2EDb((database) =>
        firstRow(
          database
            .select({ version: itineraryNotes.version, text: itineraryNotes.content })
            .from(itineraryNotes)
            .where(eq(itineraryNotes.id, id))
        )
      ),
    write: (id, text) =>
      withE2EDb(async (database) => {
        await database.update(itineraryNotes).set({ content: text }).where(eq(itineraryNotes.id, id));
      }),
  },
  checklist: {
    seed: (tripId) =>
      withE2EDb((database) =>
        firstId(
          database
            .select({ id: itineraryChecklists.id })
            .from(itineraryChecklists)
            .innerJoin(days, eq(itineraryChecklists.dayId, days.id))
            .where(eq(days.tripId, tripId))
            .limit(1)
        )
      ),
    url: (id) => `/api/v1/checklists/${id}`,
    patchBody: (_tripId, text) => ({ title: text }),
    deleteBody: (tripId) => ({ tripId }),
    read: (id) =>
      withE2EDb((database) =>
        firstRow(
          database
            .select({ version: itineraryChecklists.version, text: itineraryChecklists.title })
            .from(itineraryChecklists)
            .where(eq(itineraryChecklists.id, id))
        )
      ),
    write: (id, text) =>
      withE2EDb(async (database) => {
        await database.update(itineraryChecklists).set({ title: text }).where(eq(itineraryChecklists.id, id));
      }),
  },
  "checklist-item": {
    seed: (tripId) =>
      withE2EDb((database) =>
        firstId(
          database
            .select({ id: checklistItems.id })
            .from(checklistItems)
            .innerJoin(itineraryChecklists, eq(checklistItems.checklistId, itineraryChecklists.id))
            .innerJoin(days, eq(itineraryChecklists.dayId, days.id))
            .where(eq(days.tripId, tripId))
            .limit(1)
        )
      ),
    url: (id) => `/api/v1/checklist-items/${id}`,
    patchBody: (_tripId, text) => ({ content: text }),
    deleteBody: (tripId) => ({ tripId }),
    read: (id) =>
      withE2EDb((database) =>
        firstRow(
          database
            .select({ version: checklistItems.version, text: checklistItems.content })
            .from(checklistItems)
            .where(eq(checklistItems.id, id))
        )
      ),
    write: (id, text) =>
      withE2EDb(async (database) => {
        await database.update(checklistItems).set({ content: text }).where(eq(checklistItems.id, id));
      }),
  },
  "trip-note": {
    seed: (tripId) =>
      withE2EDb((database) =>
        firstId(
          database
            .insert(notes)
            .values({ tripId, position: 0, title: "Edit conflict note" })
            .returning({ id: notes.id })
        )
      ),
    url: (id) => `/api/v1/notes/${id}`,
    patchBody: (_tripId, text) => ({ title: text }),
    deleteBody: (tripId) => ({ tripId }),
    read: (id) =>
      withE2EDb((database) =>
        firstRow(database.select({ version: notes.version, text: notes.title }).from(notes).where(eq(notes.id, id)))
      ),
    write: (id, text) =>
      withE2EDb(async (database) => {
        await database.update(notes).set({ title: text }).where(eq(notes.id, id));
      }),
  },
  reservation: {
    seed: (tripId) =>
      withE2EDb((database) =>
        firstId(
          database
            .insert(reservations)
            .values({ tripId, type: "other", provider: "Edit conflict tour" })
            .returning({ id: reservations.id })
        )
      ),
    url: (id) => `/api/v1/reservations/${id}`,
    patchBody: (_tripId, text) => ({ provider: text }),
    deleteBody: () => ({}),
    read: (id) =>
      withE2EDb((database) =>
        firstRow(
          database
            .select({ version: reservations.version, text: reservations.provider })
            .from(reservations)
            .where(eq(reservations.id, id))
        )
      ),
    write: (id, text) =>
      withE2EDb(async (database) => {
        await database.update(reservations).set({ provider: text }).where(eq(reservations.id, id));
      }),
  },
  expense: {
    seed: (tripId) =>
      withE2EDb((database) =>
        firstId(
          database
            .insert(expenses)
            .values({
              tripId,
              category: "food",
              amount: "10.00",
              currency: "USD",
              date: E2E_TRIP_START_DATE,
              note: "Edit conflict lunch",
            })
            .returning({ id: expenses.id })
        )
      ),
    url: (id) => `/api/v1/expenses/${id}`,
    patchBody: (_tripId, text) => ({ note: text }),
    deleteBody: () => ({}),
    read: (id) =>
      withE2EDb((database) =>
        firstRow(
          database.select({ version: expenses.version, text: expenses.note }).from(expenses).where(eq(expenses.id, id))
        )
      ),
    write: (id, text) =>
      withE2EDb(async (database) => {
        await database.update(expenses).set({ note: text }).where(eq(expenses.id, id));
      }),
  },
  document: {
    seed: (tripId) =>
      withE2EDb((database) =>
        firstId(
          database
            .insert(documents)
            .values({ tripId, name: "edit-conflict.pdf", kind: "pdf" })
            .returning({ id: documents.id })
        )
      ),
    url: (id) => `/api/v1/documents/${id}`,
    patchBody: (_tripId, text) => ({ name: text }),
    deleteBody: (tripId) => ({ tripId }),
    read: (id) =>
      withE2EDb((database) =>
        firstRow(
          database
            .select({ version: documents.version, text: documents.name })
            .from(documents)
            .where(eq(documents.id, id))
        )
      ),
    write: (id, text) =>
      withE2EDb(async (database) => {
        await database.update(documents).set({ name: text }).where(eq(documents.id, id));
      }),
  },
  "packing-list": {
    seed: (tripId) =>
      withE2EDb((database) =>
        firstId(
          database
            .insert(tripPackingLists)
            .values({ tripId, name: "Edit conflict list", position: 0 })
            .returning({ id: tripPackingLists.id })
        )
      ),
    url: (id) => `/api/v1/packing-lists/${id}`,
    patchBody: (tripId, text) => ({ tripId, name: text }),
    deleteBody: (tripId) => ({ tripId }),
    read: (id) =>
      withE2EDb((database) =>
        firstRow(
          database
            .select({ version: tripPackingLists.version, text: tripPackingLists.name })
            .from(tripPackingLists)
            .where(eq(tripPackingLists.id, id))
        )
      ),
    write: (id, text) =>
      withE2EDb(async (database) => {
        await database.update(tripPackingLists).set({ name: text }).where(eq(tripPackingLists.id, id));
      }),
  },
  "packing-item": {
    seed: (tripId) =>
      withE2EDb((database) =>
        firstId(
          database
            .insert(packingItems)
            .values({ tripId, name: "Edit conflict socks", position: 0 })
            .returning({ id: packingItems.id })
        )
      ),
    url: (id) => `/api/v1/packing-items/${id}`,
    patchBody: (_tripId, text) => ({ name: text }),
    deleteBody: (tripId) => ({ tripId }),
    read: (id) =>
      withE2EDb((database) =>
        firstRow(
          database
            .select({ version: packingItems.version, text: packingItems.name })
            .from(packingItems)
            .where(eq(packingItems.id, id))
        )
      ),
    write: (id, text) =>
      withE2EDb(async (database) => {
        await database.update(packingItems).set({ name: text }).where(eq(packingItems.id, id));
      }),
  },
};

interface ConflictState {
  resource: Resource;
  tripId: string;
  id: string;
  /** The version a "client" read, remembered before another client changes the row. */
  readVersion?: number;
  response?: APIResponse;
  eventId?: string;
}
const conflictStates = new WeakMap<Page, ConflictState>();
function conflictState(page: Page): ConflictState {
  const value = conflictStates.get(page);
  if (!value) throw new Error("Edit conflict fixture missing");
  return value;
}
function readVersion(page: Page): number {
  const { readVersion: version } = conflictState(page);
  if (version === undefined) throw new Error("No version remembered");
  return version;
}
async function storedRow(page: Page): Promise<StoredRow | undefined> {
  const current = conflictState(page);
  return current.resource.read(current.id);
}
async function patch(page: Page, text: string, ifMatch: string | undefined) {
  const current = conflictState(page);
  current.response = await (
    await apiClient(page)
  ).patch(current.resource.url(current.id), {
    headers: ifMatch === undefined ? headers(page) : { ...headers(page), "if-match": ifMatch },
    data: current.resource.patchBody(current.tripId, text),
  });
}
async function remove(page: Page, ifMatch: string) {
  const current = conflictState(page);
  current.response = await (
    await apiClient(page)
  ).delete(current.resource.url(current.id), {
    headers: { ...headers(page), "if-match": ifMatch },
    data: current.resource.deleteBody(current.tripId),
  });
}

Given("a {string} for the edit conflict API", async ({ page, scenario }, name: string) => {
  const resource = RESOURCES[name];
  if (!resource) throw new Error(`Unknown resource "${name}".`);
  const tripId = scenario.currentTrip!.id;
  conflictStates.set(page, { resource, tripId, id: await resource.seed(tripId) });
});
When("a client reads its version", async ({ page }) => {
  const row = await storedRow(page);
  if (!row) throw new Error("The row to read is gone");
  conflictState(page).readVersion = row.version;
});
When("another client changes it to {string}", async ({ page }, text: string) => {
  const current = conflictState(page);
  await current.resource.write(current.id, text);
  expect((await storedRow(page))!.version).toBe(readVersion(page) + 1);
});
When("I edit it to {string} with the version the client read", async ({ page }, text: string) => {
  await patch(page, text, `"${readVersion(page)}"`);
});
When("I edit it to {string} without an If-Match header", async ({ page }, text: string) => {
  await patch(page, text, undefined);
});
When("I send an edit that changes nothing with the version the client read", async ({ page }) => {
  await patch(page, (await storedRow(page))!.text ?? "", `"${readVersion(page)}"`);
});
When("I delete it with the version the client read", async ({ page }) => {
  await remove(page, `"${readVersion(page)}"`);
});
When("I delete it again with the version {string}", async ({ page }, version: string) => {
  await remove(page, `"${version}"`);
});
Then("the edit conflict API returns {int}", async ({ page }, status: number) => {
  const response = conflictState(page).response!;
  expect(response.status()).toBe(status);
  expect(response.headers()["cache-control"]).toBe("no-store");
});
Then("the edit conflict API returns {int} with code {string}", async ({ page }, status: number, code: string) => {
  const response = conflictState(page).response!;
  expect(response.status()).toBe(status);
  expect((await response.json()).error.code).toBe(code);
});
Then("its text is {string}", async ({ page }, text: string) => {
  expect((await storedRow(page))?.text).toBe(text);
});
Then("it still exists", async ({ page }) => {
  expect(await storedRow(page)).toBeDefined();
});
Then("it no longer exists", async ({ page }) => {
  expect(await storedRow(page)).toBeUndefined();
});

// ── A trip date change moves an event ───────────────────────────────────────
Given("a client holds the {string} event of the trip", async ({ page, scenario }, name: string) => {
  const tripId = scenario.currentTrip!.id;
  const [event] = await withE2EDb((database) =>
    database
      .select({ id: events.id, version: events.version })
      .from(events)
      .where(and(eq(events.tripId, tripId), eq(events.name, name)))
  );
  if (!event) throw new Error(`The scenario trip has no event "${name}"`);
  conflictStates.set(page, {
    resource: RESOURCES.trip,
    tripId,
    id: tripId,
    readVersion: event.version,
    eventId: event.id,
  });
});
When("the trip is shortened to its first day, keeping events unscheduled", async ({ page }) => {
  const current = conflictState(page);
  const client = await apiClient(page);
  const url = `/api/v1/trips/${current.tripId}`;
  const preview = await client.patch(url, { headers: headers(page), data: { endDate: E2E_TRIP_START_DATE } });
  expect(preview.status()).toBe(409);
  const { confirmation } = (await preview.json()).error;
  const applied = await client.patch(url, {
    headers: headers(page),
    data: { endDate: E2E_TRIP_START_DATE, resolution: "keep-as-unscheduled", confirmation },
  });
  expect(applied.status()).toBe(200);
});
When("I rename the held event with the version the client read", async ({ page }) => {
  const current = conflictState(page);
  current.response = await (
    await apiClient(page)
  ).patch(`/api/v1/events/${current.eventId}`, {
    headers: { ...headers(page), "if-match": `"${readVersion(page)}"` },
    data: { name: "Renamed from a stale copy" },
  });
});
Then("the held event is unscheduled and not renamed", async ({ page }) => {
  const [event] = await withE2EDb((database) =>
    database
      .select({ name: events.name, dayId: events.dayId, version: events.version })
      .from(events)
      .where(eq(events.id, conflictState(page).eventId!))
  );
  expect(event.dayId).toBeNull();
  expect(event.name).not.toBe("Renamed from a stale copy");
  expect(event.version).toBeGreaterThan(readVersion(page));
});
