// An app client over `/api/v1`: it signs in for tokens, sends only `Authorization: Bearer`, and never holds a cookie.
// Its request context is separate from the page's so no browser cookie or web header can leak into a request.
import { expect, request, type APIRequestContext, type APIResponse, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { Secret, TOTP } from "otpauth";
import { users } from "../../../src/db/schema";
import { withE2EDb } from "../e2e-db";
import { After, Given, Then, When } from "../fixtures";
import { itemUrl, state } from "../api-support";

interface AppClient {
  api: APIRequestContext;
  sessionToken?: string;
  deviceToken?: string;
  last?: APIResponse;
}
const clients = new WeakMap<Page, AppClient>();
const TOTP_SECRET_KEY = "mfa:totp-secret";
const SESSION_PATH = "/api/v1/auth/session";
const JSON_HEADERS = { "content-type": "application/json" };

After(async ({ page }) => {
  await clients.get(page)?.api.dispose();
  clients.delete(page);
});

async function appClient(page: Page): Promise<AppClient> {
  let client = clients.get(page);
  if (!client) {
    client = {
      api: await request.newContext({
        baseURL: new URL(page.url()).origin,
        storageState: { cookies: [], origins: [] },
      }),
    };
    clients.set(page, client);
  }
  return client;
}

const bearer = (client: AppClient) => ({ authorization: `Bearer ${client.sessionToken}` });

Given("my account is an app admin", async ({ scenario }) => {
  const user = scenario.currentUser!;
  await withE2EDb((database) => database.update(users).set({ role: "admin" }).where(eq(users.id, user.id)));
});

When("the app signs in through the API as {string}", async ({ page, scenario }, label: string) => {
  const client = await appClient(page);
  const response = await client.api.post(SESSION_PATH, {
    headers: { ...JSON_HEADERS, "x-arrivo-client": "app" },
    data: { client: "app", username: scenario.currentUser!.username, password: process.env.E2E_PASSWORD!, label },
  });
  client.last = response;
  if (response.status() !== 200) return;
  const body = await response.json();
  client.sessionToken = body.sessionToken;
  client.deviceToken = body.deviceToken;
});

When("the app answers the two-factor step through the API as {string}", async ({ page, scenario }, label: string) => {
  const client = await appClient(page);
  const { mfaTicket } = await client.last!.json();
  const secret = Secret.fromBase32(scenario.getValue<string>(TOTP_SECRET_KEY)!);
  const response = await client.api.post(`${SESSION_PATH}/mfa`, {
    headers: { ...JSON_HEADERS, "x-arrivo-client": "app" },
    data: { client: "app", code: new TOTP({ secret, digits: 6, period: 30 }).generate(), mfaTicket, label },
  });
  client.last = response;
  if (response.status() !== 200) return;
  const body = await response.json();
  client.sessionToken = body.sessionToken;
  client.deviceToken = body.deviceToken;
});

Then("the app sign-in answers 200 with a session token, a device token and no cookie", async ({ page }) => {
  const client = clients.get(page)!;
  expect(client.last!.status()).toBe(200);
  expect(client.last!.headers()["set-cookie"]).toBeUndefined();
  const body = await client.last!.json();
  expect(body).toEqual({ mfaRequired: false, sessionToken: expect.any(String), deviceToken: expect.any(String) });
  expect(body.sessionToken).not.toBe(body.deviceToken);
});

Then("the app sign-in answers 200 asking for a second factor with a ticket and no cookie", async ({ page }) => {
  const client = clients.get(page)!;
  expect(client.last!.status()).toBe(200);
  expect(client.last!.headers()["set-cookie"]).toBeUndefined();
  expect(await client.last!.json()).toEqual({ mfaRequired: true, mfaTicket: expect.any(String) });
});

Then(
  "the app reads and writes a trip and reads an admin endpoint with only its bearer token",
  async ({ page, scenario }) => {
    const client = clients.get(page)!;
    const read = await client.api.get(`/api/v1/trips/${scenario.currentTrip!.id}`, { headers: bearer(client) });
    expect(read.status()).toBe(200);
    const write = await client.api.patch(itemUrl(state(page).itemId), {
      headers: { ...JSON_HEADERS, ...bearer(client) },
      data: { isChecked: true },
    });
    expect(write.status()).toBe(200);
    expect((await write.json()).isChecked).toBe(true);
    const admin = await client.api.get("/api/v1/admin/overview/users", { headers: bearer(client) });
    expect(admin.status()).toBe(200);
    for (const response of [read, write, admin]) expect(response.headers()["set-cookie"]).toBeUndefined();
  }
);

When("the app signs out through the API with its bearer token", async ({ page }) => {
  const client = clients.get(page)!;
  client.last = await client.api.delete(SESSION_PATH, { headers: { ...JSON_HEADERS, ...bearer(client) }, data: {} });
});

Then("the app sign-out answers 200 and sets no cookie", async ({ page }) => {
  const { last } = clients.get(page)!;
  expect(last!.status()).toBe(200);
  expect(await last!.json()).toEqual({ signedOut: true, redirectTo: "/sign-in" });
  expect(last!.headers()["set-cookie"]).toBeUndefined();
});

Then("the app's bearer token is refused with 401 unauthenticated", async ({ page, scenario }) => {
  const client = clients.get(page)!;
  const response = await client.api.get(`/api/v1/trips/${scenario.currentTrip!.id}`, { headers: bearer(client) });
  expect(response.status()).toBe(401);
  expect((await response.json()).error.code).toBe("unauthenticated");
});

When("a request carries both the app's bearer token and the browser's session cookie", async ({ page, scenario }) => {
  const client = clients.get(page)!;
  // The page's request client attaches the signed-in browser's cookies.
  client.last = await page.request.get(`/api/v1/trips/${scenario.currentTrip!.id}`, { headers: bearer(client) });
});

Then("the API answers 400 bad_request", async ({ page }) => {
  const { last } = clients.get(page)!;
  expect(last!.status()).toBe(400);
  expect((await last!.json()).error.code).toBe("bad_request");
});
