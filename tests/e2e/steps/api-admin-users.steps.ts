import { expect, type APIResponse, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { users } from "../../../src/db/schema";
import { apiClient } from "../anonymous-api";
import { withE2EDb } from "../e2e-db";
import { Given, Then, When } from "../fixtures";
import {
  MEMBER_KEY,
  UNKNOWN_USER_ID,
  USERS_PATH,
  addedAccounts,
  addedUsername,
  jsonHeaders,
  latest,
  otherMember,
  responses,
} from "../api-admin-support";

async function postAddUser(
  page: Page,
  username: string,
  extraHeaders: Record<string, string> = {}
): Promise<APIResponse> {
  return (await apiClient(page)).post(USERS_PATH, {
    headers: { ...jsonHeaders(page), ...extraHeaders },
    data: { username },
  });
}

async function rememberAdded(
  scenario: Parameters<typeof addedUsername>[0] & { registerCleanup(handle: { entity: "user"; id: string }): void }
) {
  for (const record of await addedAccounts(addedUsername(scenario))) {
    scenario.registerCleanup({ entity: "user", id: record.id });
  }
}

When("I add a fresh user through the admin API", async ({ page, scenario }) => {
  const response = await postAddUser(page, addedUsername(scenario));
  responses.get(page)!.push(response);
  await rememberAdded(scenario);
});

When("I add a fresh user through the admin API with an Idempotency-Key", async ({ page, scenario }) => {
  responses
    .get(page)!
    .push(
      await postAddUser(page, addedUsername(scenario), { "idempotency-key": "0b0f6e0e-3a5d-4c1c-9f6e-0a1b2c3d4e5f" })
    );
  await rememberAdded(scenario);
});

When("I add the same user again in upper case through the admin API", async ({ page, scenario }) => {
  responses.get(page)!.push(await postAddUser(page, addedUsername(scenario).toUpperCase()));
});

When("I check a username through the admin API", async ({ page }) => {
  responses.get(page)!.push(
    await (
      await apiClient(page)
    ).get(`${USERS_PATH}/availability?username=anyone`, {
      headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin },
    })
  );
});

When("I check the added username in upper case through the admin API", async ({ page, scenario }) => {
  const username = addedUsername(scenario).toUpperCase();
  responses.get(page)!.push(
    await (
      await apiClient(page)
    ).get(`${USERS_PATH}/availability?${new URLSearchParams({ username: ` ${username} ` })}`, {
      headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin },
    })
  );
});

Then("the admin API answered 200 with a setup link for the added user", async ({ page, scenario }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.username).toBe(addedUsername(scenario));
  expect(new URL(body.setupUrl).pathname).toBe("/account-setup/open");
  expect(Date.parse(body.expiresAt)).not.toBeNaN();
});

Then("the added user is a pending account", async ({ scenario }) => {
  const records = await addedAccounts(addedUsername(scenario));
  expect(records).toHaveLength(1);
  expect(records[0].passwordHash === null).toBe(true);
});

Then("the added user has exactly one account", async ({ scenario }) => {
  expect(await addedAccounts(addedUsername(scenario))).toHaveLength(1);
});

Then("no account exists for the added user", async ({ scenario }) => {
  expect(await addedAccounts(addedUsername(scenario))).toEqual([]);
});

Then("the admin API reports the username unavailable", async ({ page }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ available: false });
});

Given("another completed member exists for the admin API", async ({ scenario }) => {
  const { user } = await scenario.materialize({ user: { overrides: { user: { role: "member" } }, setCurrent: false } });
  if (!user) throw new Error("Failed to create member.");
  scenario.setValue(MEMBER_KEY, user);
});

async function putUser(page: Page, id: string, suffix: string, data: unknown) {
  responses
    .get(page)!
    .push(await (await apiClient(page)).put(`${USERS_PATH}/${id}/${suffix}`, { headers: jsonHeaders(page), data }));
}

When("I set the role of the other member to {string} through the admin API", async ({ page, scenario }, role: string) =>
  putUser(page, otherMember(scenario).id, "role", { role })
);

When("I set the role of the added user to {string} through the admin API", async ({ page, scenario }, role: string) => {
  const [record] = await addedAccounts(addedUsername(scenario));
  await putUser(page, record.id, "role", { role });
});

When("I set the role of an unknown user to {string} through the admin API", async ({ page }, role: string) =>
  putUser(page, UNKNOWN_USER_ID, "role", { role })
);

When(
  "I require MFA for the other member expecting {string} through the admin API",
  async ({ page, scenario }, expected: string) =>
    putUser(page, otherMember(scenario).id, "mfa-requirement", { required: true, expected: expected === "true" })
);

When("I require MFA for an unknown user expecting {string} through the admin API", async ({ page }, expected: string) =>
  putUser(page, UNKNOWN_USER_ID, "mfa-requirement", { required: true, expected: expected === "true" })
);

Then("the admin API answered 200 with the role {string} changed", async ({ page }, role: string) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ role, changed: true });
});

Then("the admin API answered 200 with the role {string} unchanged", async ({ page }, role: string) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ role, changed: false });
});

Then("the other member is stored with the role {string}", async ({ scenario }, role: string) => {
  const [record] = await withE2EDb((database) =>
    database
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, otherMember(scenario).id))
  );
  expect(record.role).toBe(role);
});

Then("the admin API answered 200 with MFA requirement {string}", async ({ page }, state: string) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ required: state === "on" });
});

async function postRawBody(page: Page, body: string) {
  responses.get(page)!.push(await (await apiClient(page)).post(USERS_PATH, { headers: jsonHeaders(page), data: body }));
}

When("I send malformed JSON to the admin add-user route", async ({ page }) => postRawBody(page, "{"));

When("I send a non-object JSON body to the admin add-user route", async ({ page }) => postRawBody(page, "[]"));
