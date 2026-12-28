// An app client over the live-update streams and stored files: it signs in for a token and sends only
// `Authorization: Bearer`, with a separate request context so no browser cookie can leak into a request.
import { expect, request, type APIRequestContext, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { After, Given, Then, When } from "../fixtures";
import { itemUrl, state } from "../api-support";

interface LiveClient {
  api: APIRequestContext;
  origin: string;
  token?: string;
  documentUrl?: string;
  createdTripId?: string;
  stream?: { controller: AbortController; response: Response; reader: ReadableStreamDefaultReader<Uint8Array> };
  received: string;
  outcome?: Response;
}
const clients = new WeakMap<Page, LiveClient>();
const SESSION_PATH = "/api/v1/auth/session";
const JSON_HEADERS = { "content-type": "application/json" };
const PDF_BYTES = Buffer.from("%PDF-1.4 e2e live updates document");
const STREAM_WAIT_MS = 15_000;

After(async ({ page }) => {
  const client = clients.get(page);
  client?.stream?.controller.abort();
  await client?.api.dispose();
  clients.delete(page);
});

function liveClient(page: Page): LiveClient {
  const client = clients.get(page);
  if (!client) throw new Error("The app has not signed in for this scenario.");
  return client;
}

const bearer = (client: LiveClient) => ({ authorization: `Bearer ${client.token}` });

function resourcePath(client: LiveClient, resource: string, tripId: string): string {
  if (resource === "trip stream") return `/api/trips/${tripId}/events`;
  if (resource === "user stream") return "/api/users/me/events";
  if (resource === "stored document") return client.documentUrl!;
  throw new Error(`Unknown live-update resource: ${resource}`);
}

async function credentialHeaders(client: LiveClient, credential: string): Promise<Record<string, string>> {
  switch (credential) {
    case "no credentials":
      return {};
    case "its bearer token":
      return bearer(client);
    case "an unknown bearer token":
      return { authorization: "Bearer not-a-session-token" };
    case "a bearer token and a session cookie":
      return { ...bearer(client), cookie: "arrivo_session=anything" };
    case "a revoked bearer token": {
      const signOut = await client.api.delete(SESSION_PATH, {
        headers: { ...JSON_HEADERS, ...bearer(client) },
        data: {},
      });
      expect(signOut.status()).toBe(200);
      return bearer(client);
    }
    default:
      throw new Error(`Unknown credential: ${credential}`);
  }
}

// `redirect: "manual"` so a sign-in redirect shows up as a 3xx instead of being followed to a 200 page.
function open(client: LiveClient, path: string, headers: Record<string, string>, signal?: AbortSignal) {
  return fetch(new URL(path, client.origin), { headers, redirect: "manual", signal });
}

async function readUntil(
  client: LiveClient,
  marker: string,
  matches = (received: string) => received.includes(marker)
): Promise<void> {
  const { reader } = client.stream!;
  const decoder = new TextDecoder();
  const deadline = Date.now() + STREAM_WAIT_MS;
  while (!matches(client.received)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error(`Timed out waiting for ${marker} in the stream; got: ${client.received}`);
    const chunk = await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Timed out waiting for ${marker}`)), remaining)
      ),
    ]);
    if (chunk.done) throw new Error(`The stream closed before ${marker}; got: ${client.received}`);
    client.received += decoder.decode(chunk.value, { stream: true });
  }
}

Given("the app signs in over the API holding only a bearer token", async ({ page, scenario }) => {
  const origin = new URL(page.url()).origin;
  const api = await request.newContext({ baseURL: origin, storageState: { cookies: [], origins: [] } });
  const response = await api.post(SESSION_PATH, {
    headers: { ...JSON_HEADERS, "x-arrivo-client": "app" },
    data: {
      client: "app",
      username: scenario.currentUser!.username,
      password: process.env.E2E_PASSWORD!,
      label: "Live updates app",
    },
  });
  expect(response.status()).toBe(200);
  clients.set(page, { api, origin, token: (await response.json()).sessionToken, received: "" });
});

Given("the app uploads a PDF trip document through the API", async ({ page, scenario }) => {
  const client = liveClient(page);
  const response = await client.api.post(`/api/v1/trips/${scenario.currentTrip!.id}/documents`, {
    headers: bearer(client),
    multipart: { file: { name: "live.pdf", mimeType: "application/pdf", buffer: PDF_BYTES } },
  });
  expect(response.status()).toBe(200);
  client.documentUrl = (await response.json()).url;
  expect(client.documentUrl).toMatch(/^\/api\/storage\//);
});

async function openStream(page: Page, path: string): Promise<void> {
  const client = liveClient(page);
  const controller = new AbortController();
  const response = await open(client, path, bearer(client), controller.signal);
  expect(response.status).toBe(200);
  client.stream = { controller, response, reader: response.body!.getReader() };
}

When("the app opens the trip live-update stream", async ({ page, scenario }) => {
  await openStream(page, `/api/trips/${scenario.currentTrip!.id}/events`);
});

When("the app opens the user live-update stream", async ({ page }) => {
  await openStream(page, "/api/users/me/events");
});

Then("the stream answers 200 as an event stream and sends a heartbeat first", async ({ page }) => {
  const client = liveClient(page);
  expect(client.stream!.response.headers.get("content-type")).toBe("text/event-stream");
  await readUntil(client, '"heartbeat"');
  expect(client.received.startsWith("data: ")).toBe(true);
  expect(client.received).toContain('"heartbeat"');
});

When("I create another trip in my browser session", async ({ page, scenario }) => {
  const client = liveClient(page);
  const id = randomUUID();
  const response = await page.request.post("/api/v1/trips", {
    headers: { ...JSON_HEADERS, "x-arrivo-client": "web", origin: client.origin },
    data: { id, name: scenario.uniqueName("Live updates") },
  });
  expect(response.status()).toBe(200);
  scenario.registerCleanup({ entity: "trip", id });
  client.createdTripId = (await response.json()).id;
  expect(client.createdTripId).toBe(id);
});

Then("the user stream delivers a membership change for the new trip", async ({ page }) => {
  const client = liveClient(page);
  await readUntil(client, "membership-changed", (received) => {
    const frames = received.split("\n\n");
    frames.pop(); // The trailing fragment may still be incomplete.
    return frames.some((frame) => {
      if (!frame.startsWith("data: ")) return false;
      const event = JSON.parse(frame.slice("data: ".length));
      return event.type === "membership-changed" && event.tripId === client.createdTripId;
    });
  });
});

Then("the app finds the new trip in its trip list", async ({ page }) => {
  const client = liveClient(page);
  const response = await client.api.get("/api/v1/trips", { headers: bearer(client) });
  expect(response.status()).toBe(200);
  expect((await response.json()).trips).toContainEqual(
    expect.objectContaining({ trip: expect.objectContaining({ id: client.createdTripId }) })
  );
});

When("the app checks a checklist item through the API", async ({ page }) => {
  const client = liveClient(page);
  const response = await client.api.patch(itemUrl(state(page).itemId), {
    headers: { ...JSON_HEADERS, ...bearer(client) },
    data: { isChecked: true },
  });
  expect(response.status()).toBe(200);
});

Then("the stream delivers an {string} event for the trip", async ({ page, scenario }, type: string) => {
  const client = liveClient(page);
  await readUntil(client, `"type":"${type}"`);
  expect(client.received).toContain(`"tripId":"${scenario.currentTrip!.id}"`);
});

When("the app requests the {string} with its bearer token", async ({ page, scenario }, resource: string) => {
  const client = liveClient(page);
  client.outcome = await open(client, resourcePath(client, resource, scenario.currentTrip!.id), bearer(client));
});

When(
  "the app requests the {string} with {string}",
  async ({ page, scenario }, resource: string, credential: string) => {
    const client = liveClient(page);
    const headers = await credentialHeaders(client, credential);
    const controller = new AbortController();
    client.outcome = await open(
      client,
      resourcePath(client, resource, scenario.currentTrip!.id),
      headers,
      controller.signal
    );
    // A refused request has a small JSON body; a wrongly opened stream is closed by the abort in After.
    if (client.outcome.status === 200) controller.abort();
  }
);

Then("the stored document answers 200 with the uploaded bytes", async ({ page }) => {
  const { outcome } = liveClient(page);
  expect(outcome!.status).toBe(200);
  expect(outcome!.headers.get("content-type")).toBe("application/pdf");
  expect(Buffer.from(await outcome!.arrayBuffer())).toEqual(PDF_BYTES);
});

Then("the request answers {int} with code {string} and no redirect", async ({ page }, status: number, code: string) => {
  const { outcome } = liveClient(page);
  expect(outcome!.status).toBe(status);
  expect(outcome!.headers.get("location")).toBeNull();
  expect(outcome!.headers.get("content-type")).toContain("application/json");
  expect((await outcome!.json()).error.code).toBe(code);
});
