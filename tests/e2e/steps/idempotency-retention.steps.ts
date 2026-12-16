import { randomUUID } from "node:crypto";
import { expect, request, type APIRequestContext, type APIResponse, type Page } from "@playwright/test";
import { and, eq, inArray } from "drizzle-orm";
import { idempotencyKeys } from "../../../src/db/schema";
import { IDEMPOTENCY_RETENTION_MS } from "../../../src/lib/idempotency-retention";
import { After, Given, Then, When } from "../fixtures";
import { withE2EDb } from "../e2e-db";
import { createIdempotencyRetentionFixture, type IdempotencyRetentionFixture } from "../idempotency-retention-fixture";

const DAY_MS = 24 * 60 * 60 * 1000;
const FIXTURE_KEY = "idempotencyRetentionFixture";
const RECORDS_KEY = "idempotencyRetentionRecords";

interface ReplayRecords {
  userId: string;
  expired: string;
  live: string;
}

function storedKeys(records: ReplayRecords) {
  return withE2EDb(async (database) =>
    (
      await database
        .select({ key: idempotencyKeys.key })
        .from(idempotencyKeys)
        .where(
          and(eq(idempotencyKeys.userId, records.userId), inArray(idempotencyKeys.key, [records.expired, records.live]))
        )
    ).map((row) => row.key)
  );
}

/** An app holding only a bearer token, with its own request context so no browser cookie can ride along. */
interface RetryClient {
  api: APIRequestContext;
  token: string;
  tripId: string;
  noteId: string;
  replayKey: string;
  first?: unknown;
  response?: APIResponse;
}
const clients = new WeakMap<Page, RetryClient>();
const bearer = (client: RetryClient) => ({
  authorization: `Bearer ${client.token}`,
  "content-type": "application/json",
});

function retryClient(page: Page): RetryClient {
  const client = clients.get(page);
  if (!client) throw new Error("The app has not signed in for this scenario.");
  return client;
}

const notesUrl = (client: RetryClient) => `/api/v1/trips/${client.tripId}/notes`;
const noteBody = (client: RetryClient) => ({ id: client.noteId, title: "Retry note" });
const recordKeyFor = (client: RetryClient) => `api:v1:${client.replayKey}`;
const deletionKeyFor = (client: RetryClient) => `deleted:trip-note:${client.noteId}`;

function sendCreate(client: RetryClient, withKey: boolean) {
  return client.api.post(notesUrl(client), {
    headers: { ...bearer(client), ...(withKey ? { "idempotency-key": client.replayKey } : {}) },
    data: noteBody(client),
  });
}

/** Moves a stored record's clock back, as if it had been written `days` ago. */
async function ageRecord(userId: string, key: string, days: number) {
  const createdAt = new Date(Date.now() - days * DAY_MS);
  await withE2EDb(async (database) => {
    const [row] = await database
      .select({ result: idempotencyKeys.result })
      .from(idempotencyKeys)
      .where(and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.key, key)));
    expect(row, `no stored record for ${key}`).toBeDefined();
    const result = row.result as Record<string, unknown>;
    // A replay envelope carries its own expiry; a deletion record has none.
    const aged =
      typeof result.expiresAt === "string"
        ? { ...result, expiresAt: new Date(createdAt.getTime() + IDEMPOTENCY_RETENTION_MS).toISOString() }
        : result;
    await database
      .update(idempotencyKeys)
      .set({ createdAt, result: aged })
      .where(and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.key, key)));
  });
}

async function storedCreatedAt(userId: string, key: string): Promise<Date | undefined> {
  return withE2EDb(async (database) => {
    const [row] = await database
      .select({ createdAt: idempotencyKeys.createdAt })
      .from(idempotencyKeys)
      .where(and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.key, key)));
    return row?.createdAt;
  });
}

After(async ({ page, scenario }) => {
  const client = clients.get(page);
  if (client) {
    await client.api.dispose();
    clients.delete(page);
  }
  const userId = scenario.currentUser?.id;
  if (client && userId) {
    await withE2EDb((database) =>
      database
        .delete(idempotencyKeys)
        .where(
          and(
            eq(idempotencyKeys.userId, userId),
            inArray(idempotencyKeys.key, [recordKeyFor(client), deletionKeyFor(client)])
          )
        )
    );
  }

  await scenario.getValue<IdempotencyRetentionFixture>(FIXTURE_KEY)?.close();
  const records = scenario.getValue<ReplayRecords>(RECORDS_KEY);
  if (records) {
    await withE2EDb((database) =>
      database
        .delete(idempotencyKeys)
        .where(
          and(eq(idempotencyKeys.userId, records.userId), inArray(idempotencyKeys.key, [records.expired, records.live]))
        )
    );
  }
});

Given("I have an expired replay record and a live one", async ({ scenario }) => {
  const user = await scenario.ensureCurrentUser();
  const records: ReplayRecords = {
    userId: user.id,
    expired: `api:v1:expired-${randomUUID()}`,
    live: `api:v1:live-${randomUUID()}`,
  };
  const now = Date.now();
  await withE2EDb((database) =>
    database.insert(idempotencyKeys).values([
      {
        key: records.expired,
        userId: user.id,
        result: {},
        createdAt: new Date(now - IDEMPOTENCY_RETENTION_MS - 60_000),
      },
      { key: records.live, userId: user.id, result: {}, createdAt: new Date(now - 60_000) },
    ])
  );
  scenario.setValue(RECORDS_KEY, records);
});

Then("my expired replay record is deleted", async ({ scenario }) => {
  const records = scenario.getValue<ReplayRecords>(RECORDS_KEY)!;
  await expect.poll(() => storedKeys(records)).not.toContain(records.expired);
});

Then("my live replay record is kept", async ({ scenario }) => {
  const records = scenario.getValue<ReplayRecords>(RECORDS_KEY)!;
  expect(await storedKeys(records)).toEqual([records.live]);
});

Given("an isolated idempotency key table", async ({ scenario }) => {
  scenario.setValue(FIXTURE_KEY, await createIdempotencyRetentionFixture());
});

Then("the replay record sweep verifies {string}", async ({ scenario }, testCase: string) => {
  await scenario.getValue<IdempotencyRetentionFixture>(FIXTURE_KEY)!.verify(testCase);
});

Given("an app holds only a bearer token for my account and trip", async ({ page, scenario }) => {
  await scenario.signIn(page);
  const trip = await scenario.ensureCurrentTrip();
  await page.goto("/trips");
  const origin = new URL(page.url()).origin;
  const api = await request.newContext({ baseURL: origin, storageState: { cookies: [], origins: [] } });
  const response = await api.post("/api/v1/auth/session", {
    headers: { "content-type": "application/json", "x-arrivo-client": "app" },
    data: {
      client: "app",
      username: scenario.currentUser!.username,
      password: process.env.E2E_PASSWORD!,
      label: "Retry window app",
    },
  });
  expect(response.status()).toBe(200);
  clients.set(page, {
    api,
    token: (await response.json()).sessionToken,
    tripId: trip.id,
    noteId: randomUUID(),
    replayKey: randomUUID(),
  });
});

When("the app sends a keyed create of a trip note", async ({ page }) => {
  const client = retryClient(page);
  const response = await sendCreate(client, true);
  expect(response.status()).toBe(200);
  client.first = await response.json();
});

When("that replay record is {int} days old", async ({ page, scenario }, days: number) => {
  const client = retryClient(page);
  await ageRecord(scenario.currentUser!.id, recordKeyFor(client), days);
});

When("the app retries the same keyed create", async ({ page }) => {
  const client = retryClient(page);
  client.response = await sendCreate(client, true);
});

Then("the retry returns the stored response and leaves the record untouched", async ({ page, scenario }) => {
  const client = retryClient(page);
  expect(client.response!.status()).toBe(200);
  expect(await client.response!.json()).toEqual(client.first);
  const createdAt = await storedCreatedAt(scenario.currentUser!.id, recordKeyFor(client));
  expect(Date.now() - createdAt!.getTime()).toBeGreaterThan(28 * DAY_MS);
});

Then("the retry runs again and replaces the record", async ({ page, scenario }) => {
  const client = retryClient(page);
  expect(client.response!.status()).toBe(200);
  const createdAt = await storedCreatedAt(scenario.currentUser!.id, recordKeyFor(client));
  expect(Date.now() - createdAt!.getTime()).toBeLessThan(DAY_MS);
});

When("the app deletes that trip note", async ({ page }) => {
  const client = retryClient(page);
  const response = await client.api.delete(`/api/v1/notes/${client.noteId}`, {
    headers: bearer(client),
    data: { tripId: client.tripId },
  });
  expect(response.status()).toBe(204);
});

When("that deletion record is {int} days old", async ({ page, scenario }, days: number) => {
  const client = retryClient(page);
  await ageRecord(scenario.currentUser!.id, deletionKeyFor(client), days);
});

When("the app creates the trip note with the same id again", async ({ page }) => {
  const client = retryClient(page);
  client.response = await sendCreate(client, false);
});

Then("the create is refused with 409 conflict", async ({ page }) => {
  const client = retryClient(page);
  expect(client.response!.status()).toBe(409);
  expect((await client.response!.json()).error.code).toBe("conflict");
});

Then("the create succeeds", async ({ page }) => {
  expect(retryClient(page).response!.status()).toBe(200);
});

When("the app requests its trip with its bearer token", async ({ page }) => {
  const client = retryClient(page);
  const response = await client.api.get(`/api/v1/trips/${client.tripId}`, { headers: bearer(client) });
  expect(response.status()).toBe(200);
});
