// One phone walking the whole `/api/v1` flow on a single session. Its request context is separate from the page's and
// never sends a cookie or `x-arrivo-client` after sign-in, so only the bearer token can authorize anything.
import { randomUUID } from "node:crypto";
import { expect, request, type APIRequestContext, type APIResponse, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { Secret, TOTP } from "otpauth";
import { checklistItems, idempotencyKeys, notes } from "../../../src/db/schema";
import { withE2EDb } from "../e2e-db";
import { After, Then, When } from "../fixtures";
import { itemUrl, state } from "../api-support";

interface Phone {
  api: APIRequestContext;
  origin: string;
  signIn?: APIResponse;
  token?: string;
  deviceToken?: string;
  meta?: APIResponse;
  trips?: APIResponse;
  snapshot?: APIResponse;
  repeat?: APIResponse;
  keyed: APIResponse[];
  keyedBodies: unknown[];
  noteId: string;
  replayKey?: string;
  readVersion?: number;
  stale?: APIResponse;
  stream?: { controller: AbortController; response: Response; reader: ReadableStreamDefaultReader<Uint8Array> };
  received: string;
  download?: Response;
  documentUrl?: string;
  afterSignOut?: APIResponse;
}
const phones = new WeakMap<Page, Phone>();
const TOTP_SECRET_KEY = "mfa:totp-secret";
const SESSION_PATH = "/api/v1/auth/session";
const JSON_HEADERS = { "content-type": "application/json" };
const PDF_BYTES = Buffer.from("%PDF-1.4 e2e phone flow document");
const STREAM_WAIT_MS = 15_000;
const OTHER_CLIENT_TEXT = "Changed by another client";

After(async ({ page }) => {
  const phone = phones.get(page);
  phone?.stream?.controller.abort();
  await phone?.api.dispose();
  phones.delete(page);
});

function phoneOf(page: Page): Phone {
  const phone = phones.get(page);
  if (!phone) throw new Error("The phone has not signed in for this scenario.");
  return phone;
}
const bearer = (phone: Phone) => ({ authorization: `Bearer ${phone.token}` });

async function storedItem(itemId: string) {
  const [row] = await withE2EDb((database) =>
    database
      .select({ version: checklistItems.version, content: checklistItems.content })
      .from(checklistItems)
      .where(eq(checklistItems.id, itemId))
  );
  return row;
}

function versionInSnapshot(node: unknown, id: string): number {
  const found = findById(node, id);
  if (typeof found?.version !== "number") throw new Error(`The snapshot does not carry item ${id} with a version`);
  return found.version;
}
function findById(node: unknown, id: string): { version?: unknown } | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findById(child, id);
      if (hit) return hit;
    }
  } else if (node && typeof node === "object") {
    if ((node as { id?: unknown }).id === id) return node as { version?: unknown };
    for (const child of Object.values(node)) {
      const hit = findById(child, id);
      if (hit) return hit;
    }
  }
  return undefined;
}

async function readUntil(phone: Phone, marker: string): Promise<void> {
  const { reader } = phone.stream!;
  const decoder = new TextDecoder();
  const deadline = Date.now() + STREAM_WAIT_MS;
  while (!phone.received.includes(marker)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error(`Timed out waiting for ${marker} in the stream; got: ${phone.received}`);
    const chunk = await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Timed out waiting for ${marker}`)), remaining)
      ),
    ]);
    if (chunk.done) throw new Error(`The stream closed before ${marker}; got: ${phone.received}`);
    phone.received += decoder.decode(chunk.value, { stream: true });
  }
}

When("the phone signs in through the API and answers the second factor", async ({ page, scenario }) => {
  const origin = new URL(page.url()).origin;
  const api = await request.newContext({ baseURL: origin, storageState: { cookies: [], origins: [] } });
  const phone: Phone = { api, origin, keyed: [], keyedBodies: [], noteId: randomUUID(), received: "" };
  phones.set(page, phone);
  const first = await api.post(SESSION_PATH, {
    headers: { ...JSON_HEADERS, "x-arrivo-client": "app" },
    data: {
      client: "app",
      username: scenario.currentUser!.username,
      password: process.env.E2E_PASSWORD!,
      label: "E2E phone flow",
    },
  });
  expect(first.status()).toBe(200);
  const { mfaRequired, mfaTicket } = await first.json();
  expect(mfaRequired).toBe(true);
  const secret = Secret.fromBase32(scenario.getValue<string>(TOTP_SECRET_KEY)!);
  phone.signIn = await api.post(`${SESSION_PATH}/mfa`, {
    headers: { ...JSON_HEADERS, "x-arrivo-client": "app" },
    data: {
      client: "app",
      code: new TOTP({ secret, digits: 6, period: 30 }).generate(),
      mfaTicket,
      label: "E2E phone flow",
    },
  });
  if (phone.signIn.status() !== 200) return;
  const body = await phone.signIn.json();
  phone.token = body.sessionToken;
  phone.deviceToken = body.deviceToken;
});

Then("the phone holds a session token and a device token and no cookie", async ({ page }) => {
  const phone = phoneOf(page);
  expect(phone.signIn!.status()).toBe(200);
  expect(phone.signIn!.headers()["set-cookie"]).toBeUndefined();
  expect(phone.token).toEqual(expect.any(String));
  expect(phone.deviceToken).toEqual(expect.any(String));
  expect(phone.token).not.toBe(phone.deviceToken);
});

When("the phone reads the API metadata and lists its trips", async ({ page }) => {
  const phone = phoneOf(page);
  phone.meta = await phone.api.get("/api/v1/meta");
  phone.trips = await phone.api.get("/api/v1/trips", { headers: bearer(phone) });
});

Then("the phone sees the app-sessions capability and its trip", async ({ page, scenario }) => {
  const phone = phoneOf(page);
  expect(phone.meta!.status()).toBe(200);
  expect((await phone.meta!.json()).capabilities).toContain("app-sessions");
  expect(phone.trips!.status()).toBe(200);
  const { trips } = await phone.trips!.json();
  expect(trips.map((entry: { trip: { id: string } }) => entry.trip.id)).toContain(scenario.currentTrip!.id);
  expect(phone.trips!.headers()["set-cookie"]).toBeUndefined();
});

When("the phone reads the trip snapshot and repeats it with the ETag", async ({ page, scenario }) => {
  const phone = phoneOf(page);
  const url = `/api/v1/trips/${scenario.currentTrip!.id}`;
  phone.snapshot = await phone.api.get(url, { headers: bearer(phone) });
  const etag = phone.snapshot.headers().etag;
  phone.repeat = await phone.api.get(url, { headers: { ...bearer(phone), "if-none-match": etag ?? "" } });
});

Then("the phone gets the trip with an ETag and then 304 without a body", async ({ page, scenario }) => {
  const phone = phoneOf(page);
  expect(phone.snapshot!.status()).toBe(200);
  const etag = phone.snapshot!.headers().etag;
  expect(etag).toBeTruthy();
  expect((await phone.snapshot!.json()).trip.id).toBe(scenario.currentTrip!.id);
  expect(phone.repeat!.status()).toBe(304);
  expect(await phone.repeat!.text()).toBe("");
  expect(phone.repeat!.headers().etag).toBe(etag);
});

When("the phone sends the same keyed note write twice", async ({ page, scenario }) => {
  const phone = phoneOf(page);
  const key = `e2e-phone-${randomUUID()}`;
  phone.replayKey = key;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await phone.api.post(`/api/v1/trips/${scenario.currentTrip!.id}/notes`, {
      headers: { ...JSON_HEADERS, ...bearer(phone), "idempotency-key": key },
      data: { id: phone.noteId, title: "Phone note" },
    });
    phone.keyed.push(response);
    phone.keyedBodies.push(await response.json());
  }
});

Then("the second answer is the stored response and one note row exists", async ({ page }) => {
  const phone = phoneOf(page);
  const statuses = phone.keyed.map((response) => response.status());
  expect(statuses[0]).toBeLessThan(300);
  expect(statuses[1]).toBe(statuses[0]);
  expect(phone.keyedBodies[1]).toEqual(phone.keyedBodies[0]);
  const rows = await withE2EDb((database) =>
    database.select({ id: notes.id }).from(notes).where(eq(notes.id, phone.noteId))
  );
  expect(rows).toHaveLength(1);
  // The second request was served from the stored replay record, not run again.
  const records = await withE2EDb((database) =>
    database
      .select({ key: idempotencyKeys.key })
      .from(idempotencyKeys)
      .where(eq(idempotencyKeys.key, `api:v1:${phone.replayKey}`))
  );
  expect(records).toHaveLength(1);
});

When("another client changes the checklist item after the phone read it", async ({ page }) => {
  const phone = phoneOf(page);
  const itemId = state(page).itemId;
  // The phone's own copy: the version the item carries in the snapshot it read earlier.
  phone.readVersion = versionInSnapshot(await phone.snapshot!.json(), itemId);
  await withE2EDb(async (database) => {
    await database.update(checklistItems).set({ content: OTHER_CLIENT_TEXT }).where(eq(checklistItems.id, itemId));
  });
  expect((await storedItem(itemId)).version).toBe(phone.readVersion + 1);
});

When("the phone edits the checklist item with the version it read", async ({ page }) => {
  const phone = phoneOf(page);
  phone.stale = await phone.api.patch(itemUrl(state(page).itemId), {
    headers: { ...JSON_HEADERS, ...bearer(phone), "if-match": `"${phone.readVersion}"` },
    data: { content: "Phone edit from a stale copy" },
  });
});

Then(
  "the phone gets 412 with code {string} and the row keeps the other client's value",
  async ({ page }, code: string) => {
    const phone = phoneOf(page);
    expect(phone.stale!.status()).toBe(412);
    expect((await phone.stale!.json()).error.code).toBe(code);
    expect((await storedItem(state(page).itemId)).content).toBe(OTHER_CLIENT_TEXT);
  }
);

When("the phone opens the trip stream and edits the checklist item", async ({ page, scenario }) => {
  const phone = phoneOf(page);
  const controller = new AbortController();
  const response = await fetch(new URL(`/api/trips/${scenario.currentTrip!.id}/events`, phone.origin), {
    headers: bearer(phone),
    redirect: "manual",
    signal: controller.signal,
  });
  expect(response.status).toBe(200);
  phone.stream = { controller, response, reader: response.body!.getReader() };
  await readUntil(phone, '"heartbeat"');
  const edit = await phone.api.patch(itemUrl(state(page).itemId), {
    headers: { ...JSON_HEADERS, ...bearer(phone) },
    data: { isChecked: true },
  });
  expect(edit.status()).toBe(200);
});

Then("the phone receives an {string} event for the trip", async ({ page, scenario }, type: string) => {
  const phone = phoneOf(page);
  await readUntil(phone, `"type":"${type}"`);
  expect(phone.received).toContain(`"tripId":"${scenario.currentTrip!.id}"`);
});

When("the phone uploads a PDF and downloads it from its stored URL", async ({ page, scenario }) => {
  const phone = phoneOf(page);
  const upload = await phone.api.post(`/api/v1/trips/${scenario.currentTrip!.id}/documents`, {
    headers: bearer(phone),
    multipart: { file: { name: "phone.pdf", mimeType: "application/pdf", buffer: PDF_BYTES } },
  });
  expect(upload.status()).toBe(200);
  phone.documentUrl = (await upload.json()).url;
  expect(phone.documentUrl).toMatch(/^\/api\/storage\//);
  phone.download = await fetch(new URL(phone.documentUrl!, phone.origin), {
    headers: bearer(phone),
    redirect: "manual",
  });
});

Then("the phone gets the same bytes", async ({ page }) => {
  const { download } = phoneOf(page);
  expect(download!.status).toBe(200);
  expect(download!.headers.get("content-type")).toBe("application/pdf");
  expect(Buffer.from(await download!.arrayBuffer())).toEqual(PDF_BYTES);
});

When("the phone signs out and reuses its token", async ({ page, scenario }) => {
  const phone = phoneOf(page);
  const signOut = await phone.api.delete(SESSION_PATH, { headers: { ...JSON_HEADERS, ...bearer(phone) }, data: {} });
  expect(signOut.status()).toBe(200);
  expect(signOut.headers()["set-cookie"]).toBeUndefined();
  phone.afterSignOut = await phone.api.get(`/api/v1/trips/${scenario.currentTrip!.id}`, { headers: bearer(phone) });
});

Then("the phone is refused with 401 and code {string}", async ({ page }, code: string) => {
  const phone = phoneOf(page);
  expect(phone.afterSignOut!.status()).toBe(401);
  expect((await phone.afterSignOut!.json()).error.code).toBe(code);
});
