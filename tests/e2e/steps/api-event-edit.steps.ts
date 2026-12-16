import { expect, type APIResponse, type Page } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { days, events } from "../../../src/db/schema";
import { withE2EDb } from "../e2e-db";
import { apiClient } from "../anonymous-api";
import { Given, When, Then } from "../fixtures";
import { reloadPage } from "../page-reload";
import { headers, storedDayOrder } from "../api-support";

// ── Event edit API ──────────────────────────────────────────────────────────
interface EventApiState {
  ids: { scheduled: string; "day-less": string };
  tripId: string;
  dayId: string;
  /** The version a "client" read, remembered before another client saves. */
  readVersion?: number;
  response?: APIResponse;
  keyedBodies: unknown[];
  key: string;
  orderBefore?: Awaited<ReturnType<typeof storedDayOrder>>;
}
const eventStates = new WeakMap<Page, EventApiState>();
function eventState(page: Page): EventApiState {
  const value = eventStates.get(page);
  if (!value) throw new Error("Event API fixture missing");
  return value;
}
function eventKind(kind: string): "scheduled" | "day-less" {
  if (kind !== "scheduled" && kind !== "day-less") throw new Error(`Unknown event kind "${kind}".`);
  return kind;
}
Given("scenario-owned scheduled and day-less events for the event API", async ({ page, scenario }) => {
  const tripId = scenario.currentTrip!.id;
  let dayId = "";
  const ids = await withE2EDb(async (database) => {
    const [day] = await database
      .select({ id: days.id })
      .from(days)
      .where(and(eq(days.tripId, tripId), eq(days.dayNumber, 1)));
    dayId = day.id;
    const [scheduled] = await database
      .insert(events)
      .values({
        tripId,
        dayId: day.id,
        name: "API dinner",
        position: 10,
        startAt: new Date("2026-08-02T19:00:00.000Z"),
        locationName: "API bistro",
        locationAddress: "1 API St",
        note: "API note",
        confirmationNumber: "API123",
      })
      .returning({ id: events.id });
    const [dayLess] = await database
      .insert(events)
      .values({ tripId, dayId: null, name: "API floating", position: 0, note: "API float note" })
      .returning({ id: events.id });
    return { scheduled: scheduled.id, "day-less": dayLess.id };
  });
  eventStates.set(page, { ids, tripId, dayId, keyedBodies: [], key: `e2e-event-${randomUUID()}` });
});
function eventUrl(eventId: string) {
  return `/api/v1/events/${eventId}`;
}
When("I patch the {string} event through the event API with:", async ({ page }, kind: string, body: string) => {
  const current = eventState(page);
  current.response = await (
    await apiClient(page)
  ).patch(eventUrl(current.ids[eventKind(kind)]), {
    headers: headers(page),
    data: JSON.parse(body),
  });
});
When("I submit event API case {string}", async ({ page }, testCase: string) => {
  const current = eventState(page);
  const bodies: Record<string, unknown> = {
    "blank-name": { name: "   " },
    "null-name": { name: null },
    "bad-latitude": { locationLat: 91 },
    "unknown-key": { colour: "red" },
    "position-key": { position: 3 },
  };
  let eventId = current.ids.scheduled;
  if (testCase === "linked-id") eventId = `linked-${randomUUID()}`;
  if (testCase === "malformed-id") eventId = "not-a-uuid";
  current.response = await (
    await apiClient(page)
  ).patch(eventUrl(eventId), {
    headers: headers(page),
    data: bodies[testCase] ?? { name: "Valid name" },
  });
});
Then("the event API returns {int}", async ({ page }, status: number) => {
  const response = eventState(page).response!;
  expect(response.status()).toBe(status);
  expect(response.headers()["cache-control"]).toBe("no-store");
});
Then("the event API returns {int} with code {string}", async ({ page }, status: number, code: string) => {
  const response = eventState(page).response!;
  expect(response.status()).toBe(status);
  expect(response.headers()["cache-control"]).toBe("no-store");
  const body = await response.json();
  expect(body.error.code).toBe(code);
  if (code === "validation_failed") expect(body.error.fields).toBeDefined();
  if (code === "forbidden") expect(body.error.requiredRole).toBe("editor");
});
async function storedEvent(eventId: string) {
  const [row] = await withE2EDb((database) => database.select().from(events).where(eq(events.id, eventId)));
  return {
    name: row.name,
    note: row.note,
    dayId: row.dayId,
    startAt: row.startAt?.toISOString() ?? null,
    endAt: row.endAt?.toISOString() ?? null,
    locationName: row.locationName,
    locationAddress: row.locationAddress,
    locationLat: row.locationLat,
    locationLng: row.locationLng,
    confirmationNumber: row.confirmationNumber,
  };
}
Then("the {string} event is stored as:", async ({ page }, kind: string, expected: string) => {
  expect(await storedEvent(eventState(page).ids[eventKind(kind)])).toMatchObject(JSON.parse(expected));
});
Then("after reload the {string} event is stored as:", async ({ page }, kind: string, expected: string) => {
  await reloadPage(page);
  expect(await storedEvent(eventState(page).ids[eventKind(kind)])).toMatchObject(JSON.parse(expected));
});
When("I send the keyed {string} event edit {string} twice", async ({ page }, kind: string, name: string) => {
  const current = eventState(page);
  current.keyedBodies = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await (
      await apiClient(page)
    ).patch(eventUrl(current.ids[eventKind(kind)]), {
      headers: { ...headers(page), "idempotency-key": current.key },
      data: { name },
    });
    expect(response.status()).toBe(200);
    current.keyedBodies.push(await response.json());
  }
});
Then("both keyed event edits return identical JSON naming {string}", async ({ page }, name: string) => {
  const [first, second] = eventState(page).keyedBodies as { name: string }[];
  expect(second).toEqual(first);
  expect(first.name).toBe(name);
});
When("I reuse the event edit key with the name {string}", async ({ page }, name: string) => {
  const current = eventState(page);
  current.response = await (
    await apiClient(page)
  ).patch(eventUrl(current.ids.scheduled), {
    headers: { ...headers(page), "idempotency-key": current.key },
    data: { name },
  });
});

// ── If-Match (stale event edit) ─────────────────────────────────────────────
async function storedVersion(eventId: string): Promise<number | undefined> {
  const [row] = await withE2EDb((database) =>
    database.select({ version: events.version }).from(events).where(eq(events.id, eventId))
  );
  return row?.version;
}
function remembered(page: Page): number {
  const { readVersion } = eventState(page);
  if (readVersion === undefined) throw new Error("No event version remembered");
  return readVersion;
}
const MALFORMED_IF_MATCH: Record<string, string> = {
  "bare-number": "1",
  weak: 'W/"1"',
  star: "*",
  zero: '"0"',
  "non-integer": '"a"',
  list: '"1","2"',
};
When("a client reads the {string} event version", async ({ page }, kind: string) => {
  const current = eventState(page);
  current.readVersion = await storedVersion(current.ids[eventKind(kind)]);
  expect(current.readVersion).toBeGreaterThan(0);
});
async function patchWithIfMatch(page: Page, kind: string, ifMatch: string, body: string, key?: string) {
  const current = eventState(page);
  current.response = await (
    await apiClient(page)
  ).patch(eventUrl(current.ids[eventKind(kind)]), {
    headers: { ...headers(page), "if-match": ifMatch, ...(key ? { "idempotency-key": key } : {}) },
    data: JSON.parse(body),
  });
}
When(
  "I patch the {string} event with the version it read through the event API with:",
  async ({ page }, kind: string, body: string) => {
    await patchWithIfMatch(page, kind, `"${remembered(page)}"`, body);
  }
);
When(
  "I patch the {string} event with the version it read and a key through the event API with:",
  async ({ page }, kind: string, body: string) => {
    await patchWithIfMatch(page, kind, `"${remembered(page)}"`, body, eventState(page).key);
  }
);
When(
  "I patch the {string} event with the If-Match case {string} through the event API with:",
  async ({ page }, kind: string, testCase: string, body: string) => {
    await patchWithIfMatch(page, kind, MALFORMED_IF_MATCH[testCase], body);
  }
);
Then("the event API response carries the version after the one it read", async ({ page }) => {
  const body = await eventState(page).response!.json();
  expect(body.version).toBe(remembered(page) + 1);
});
Then("the {string} event version is {int} past the one it read", async ({ page }, kind: string, offset: number) => {
  const current = eventState(page);
  expect(await storedVersion(current.ids[eventKind(kind)])).toBe(remembered(page) + offset);
});
Then("the keyed retry returns the stored response of the first save", async ({ page }) => {
  const current = eventState(page);
  const first = (await current.response!.json()) as { name: string; version: number };
  await patchWithIfMatch(page, "scheduled", `"${remembered(page)}"`, JSON.stringify({ name: first.name }), current.key);
  expect(current.response!.status()).toBe(200);
  expect(await current.response!.json()).toEqual(first);
});
When("the day of the events is reordered through the day order API", async ({ page }) => {
  const current = eventState(page);
  const order = await storedDayOrder(current.dayId);
  const response = await (
    await apiClient(page)
  ).put(`/api/v1/days/${current.dayId}/order`, {
    headers: headers(page),
    data: { items: [...order].reverse() },
  });
  expect(response.status()).toBe(200);
});
When("I send a day reorder through the day order API with an If-Match header", async ({ page }) => {
  const current = eventState(page);
  current.orderBefore = await storedDayOrder(current.dayId);
  current.response = await (
    await apiClient(page)
  ).put(`/api/v1/days/${current.dayId}/order`, {
    headers: { ...headers(page), "if-match": '"1"' },
    data: { items: [...current.orderBefore].reverse() },
  });
});
Then("the day order is not changed", async ({ page }) => {
  const current = eventState(page);
  expect(await storedDayOrder(current.dayId)).toEqual(current.orderBefore);
});
async function deleteWithIfMatch(page: Page, kind: string, ifMatch: string) {
  const current = eventState(page);
  current.response = await (
    await apiClient(page)
  ).delete(eventUrl(current.ids[eventKind(kind)]), {
    headers: { ...headers(page), "if-match": ifMatch },
    data: { tripId: current.tripId },
  });
}
When("I delete the {string} event with the version it read through the event API", async ({ page }, kind: string) => {
  await deleteWithIfMatch(page, kind, `"${remembered(page)}"`);
});
When(
  "I delete the {string} event with the If-Match case {string} through the event API",
  async ({ page }, kind: string, testCase: string) => {
    await deleteWithIfMatch(page, kind, MALFORMED_IF_MATCH[testCase]);
  }
);
Then("the {string} event still exists", async ({ page }, kind: string) => {
  expect(await storedVersion(eventState(page).ids[eventKind(kind)])).toBeDefined();
});
Then("the {string} event no longer exists", async ({ page }, kind: string) => {
  expect(await storedVersion(eventState(page).ids[eventKind(kind)])).toBeUndefined();
});
