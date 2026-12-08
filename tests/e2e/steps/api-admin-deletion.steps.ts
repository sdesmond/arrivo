import { expect, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { users } from "../../../src/db/schema";
import { apiClient } from "../anonymous-api";
import { withE2EDb } from "../e2e-db";
import { Then, When } from "../fixtures";
import { isSessionCookieName } from "../session-cookie";
import type { ScenarioFixtureContext } from "../scenario-fixture";
import {
  addedAccounts,
  addedUsername,
  jsonHeaders,
  latest,
  otherMember,
  responses,
  USERS_PATH,
} from "../api-admin-support";

const PREVIEW_KEY = "api-admin:fingerprint";

When("I preview deleting my own account through the admin API", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  const response = await (
    await apiClient(page)
  ).get(`/api/v1/admin/users/${user.id}/deletion`, {
    headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin },
  });
  responses.get(page)!.push(response);
  if (response.ok()) scenario.setValue(PREVIEW_KEY, (await response.json()).fingerprint);
});

async function deleteOwnAccount(page: Page, accountId: string, fingerprint: string) {
  responses
    .get(page)!
    .push(
      await (
        await apiClient(page)
      ).post(`/api/v1/admin/users/${accountId}/delete`, { headers: jsonHeaders(page), data: { fingerprint } })
    );
}

When("I delete my own account through the admin API with the previewed fingerprint", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  await deleteOwnAccount(page, user.id, scenario.getValue<string>(PREVIEW_KEY)!);
});

When(
  "I delete my own account through the admin API with the fingerprint {string}",
  async ({ page, scenario }, fingerprint: string) => {
    const user = await scenario.ensureCurrentUser();
    await deleteOwnAccount(page, user.id, fingerprint);
  }
);

Then("the admin API answered 200 with a deletion preview", async ({ page }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({ setupComplete: true });
  expect(typeof body.fingerprint).toBe("string");
  expect(body).not.toHaveProperty("trips");
});

Then("the admin API answered 200 with an unfinished deletion preview", async ({ page }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({ setupComplete: false });
  expect(typeof body.fingerprint).toBe("string");
});

Then("the admin API answered 200 with a sign-out redirect", async ({ page }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ signedOut: true, redirectTo: "/sign-in" });
});

// The proxy re-issues the session cookie on every request, so the response can carry that Set-Cookie before the
// clearing one. A browser applies the last Set-Cookie per name, so that is the one that must expire the cookie.
Then("the admin API response expires the session cookie", async ({ page }) => {
  const lastByName = new Map<string, string>();
  for (const header of latest(page).headersArray()) {
    if (header.name.toLowerCase() !== "set-cookie") continue;
    const name = header.value.slice(0, header.value.indexOf("="));
    if (isSessionCookieName(name)) lastByName.set(name, header.value);
  }
  expect(lastByName.size).toBeGreaterThan(0);
  for (const value of lastByName.values()) expect(value).toMatch(/max-age=0|expires=thu, 01 jan 1970/i);
});

Then("a follow-up admin API call is unauthenticated", async ({ page }) => {
  const response = await (
    await apiClient(page)
  ).get("/api/v1/me", { headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin } });
  expect(response.status()).toBe(401);
  expect((await response.json()).error.code).toBe("unauthenticated");
});

Then("the admin API error is stale", async ({ page }) => {
  expect((await latest(page).json()).error.stale).toBe(true);
});

const accountsFor = (id: string) =>
  withE2EDb((database) => database.select({ id: users.id }).from(users).where(eq(users.id, id)));

Then("the admin API account is gone", async ({ scenario }) => {
  expect(await accountsFor((await scenario.ensureCurrentUser()).id)).toEqual([]);
});

Then("the admin API account still exists", async ({ scenario }) => {
  const { id } = await scenario.ensureCurrentUser();
  expect(await accountsFor(id)).toEqual([{ id }]);
});

// Deleting someone else: the target is the other completed member or the account the scenario just added.
const TARGET_ID_KEY = "api-admin:deletionTargetId";
async function targetId(scenario: ScenarioFixtureContext, which: string) {
  // The id is remembered at preview time: after the delete the account no longer resolves by name.
  const known = scenario.getValue<string>(`${TARGET_ID_KEY}:${which}`);
  if (known) return known;
  const id =
    which === "the other member" ? otherMember(scenario).id : (await addedAccounts(addedUsername(scenario)))[0].id;
  scenario.setValue(`${TARGET_ID_KEY}:${which}`, id);
  return id;
}

When("I preview deleting {string} through the admin API", async ({ page, scenario }, which: string) => {
  const id = await targetId(scenario, which);
  const response = await (
    await apiClient(page)
  ).get(`${USERS_PATH}/${id}/deletion`, {
    headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin },
  });
  responses.get(page)!.push(response);
  if (response.ok()) scenario.setValue(PREVIEW_KEY, (await response.json()).fingerprint);
});

When(
  "I delete {string} through the admin API with the previewed fingerprint",
  async ({ page, scenario }, which: string) => {
    const id = await targetId(scenario, which);
    responses.get(page)!.push(
      await (
        await apiClient(page)
      ).post(`${USERS_PATH}/${id}/delete`, {
        headers: jsonHeaders(page),
        data: { fingerprint: scenario.getValue<string>(PREVIEW_KEY)! },
      })
    );
  }
);

Then("the admin API answered 200 with the deleted identity of {string}", async ({ page, scenario }, which: string) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.userId).toBe(await targetId(scenario, which));
  expect(typeof body.username).toBe("string");
  expect(body).not.toHaveProperty("signedOut");
});

Then("the admin API account of {string} is gone", async ({ scenario }, which: string) => {
  expect(await accountsFor(await targetId(scenario, which))).toEqual([]);
});

Then("the admin API still has the signed-in admin", async ({ scenario }) => {
  const { id } = await scenario.ensureCurrentUser();
  expect(await accountsFor(id)).toEqual([{ id }]);
});
