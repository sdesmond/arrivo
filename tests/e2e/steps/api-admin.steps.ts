import { expect, type APIResponse, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import type { PasswordPolicy } from "../../../src/data/types";
import { users } from "../../../src/db/schema";
import { apiClient, markAnonymousApiRole } from "../anonymous-api";
import { withE2EDb } from "../e2e-db";
import { Given, Then, When } from "../fixtures";

const responses = new WeakMap<Page, APIResponse[]>();

function latest(page: Page): APIResponse {
  const response = responses.get(page)?.at(-1);
  if (!response) throw new Error("No admin API response recorded");
  return response;
}

Given("I am signed in as a non-admin for the admin API", async ({ page, scenario }) => {
  await scenario.ensureCurrentUser({ user: { role: "member" } });
  await scenario.signIn(page);
  await page.goto("/trips");
  responses.set(page, []);
});

Given("I am signed in as an admin for the admin API", async ({ page, scenario }) => {
  await scenario.ensureCurrentUser({ user: { role: "admin" } });
  await scenario.signIn(page);
  await page.goto("/trips");
  responses.set(page, []);
});

Given("I am signed out for the admin API", async ({ page }) => {
  await markAnonymousApiRole(page);
});

When("I read the {string} Overview metric through the admin API", async ({ page }, metric: string) => {
  const response = await (
    await apiClient(page)
  ).get(`/api/v1/admin/overview/${metric}`, {
    headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin },
  });
  responses.get(page)!.push(response);
});

Then("the admin API answered {int} with code {string}", async ({ page }, status: number, code: string) => {
  const response = latest(page);
  expect(response.status()).toBe(status);
  expect((await response.json()).error.code).toBe(code);
});

Then("the admin API error names no required role", async ({ page }) => {
  expect((await latest(page).json()).error).not.toHaveProperty("requiredRole");
});

Then("the admin API answered 200 with an ok number metric", async ({ page }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.status).toBe("ok");
  expect(typeof body.value).toBe("number");
  expect(Date.parse(body.checkedAt)).not.toBeNaN();
});

const PREVIEW_KEY = "api-admin:fingerprint";
const jsonHeaders = (page: Page) => ({
  "x-arrivo-client": "web",
  "content-type": "application/json",
  origin: new URL(page.url()).origin,
});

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
    if (header.name.toLowerCase() !== "set-cookie" || !/session-token/.test(header.value)) continue;
    lastByName.set(header.value.slice(0, header.value.indexOf("=")), header.value);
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

const POLICY_PATH = "/api/v1/admin/security/password-policy";
const MFA_PATH = "/api/v1/admin/security/mfa-policy";

When("I read the password policy through the admin API", async ({ page }) => {
  responses
    .get(page)!
    .push(
      await (
        await apiClient(page)
      ).get(POLICY_PATH, { headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin } })
    );
});

const POLICY_KEY = "api-admin:policy";

When("I record the password policy through the admin API", async ({ page, scenario }) => {
  const response = await (
    await apiClient(page)
  ).get(POLICY_PATH, { headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin } });
  responses.get(page)!.push(response);
  if (response.ok()) scenario.setValue(POLICY_KEY, await response.json());
});

// Saves are relative to the recorded policy, so a scenario never depends on what an earlier one left behind.
async function savePolicy(
  page: Page,
  scenario: { getValue<T>(key: string): T | undefined },
  change: { minLength: number | "next"; expectedOffset: number }
) {
  const recorded = scenario.getValue<PasswordPolicy>(POLICY_KEY)!;
  const minLength = change.minLength === "next" ? recorded.minLength + 1 : change.minLength;
  responses.get(page)!.push(
    await (
      await apiClient(page)
    ).put(POLICY_PATH, {
      headers: jsonHeaders(page),
      data: {
        policy: { ...recorded, minLength },
        expected: { ...recorded, minLength: recorded.minLength + change.expectedOffset },
      },
    })
  );
}

When("I save a password policy one character longer through the admin API", async ({ page, scenario }) => {
  await savePolicy(page, scenario, { minLength: "next", expectedOffset: 0 });
});

When("I save a password policy against a stale expectation through the admin API", async ({ page, scenario }) => {
  await savePolicy(page, scenario, { minLength: "next", expectedOffset: 5 });
});

When("I save a password policy with minimum length 1 through the admin API", async ({ page, scenario }) => {
  await savePolicy(page, scenario, { minLength: 1, expectedOffset: 0 });
});

When("I restore the recorded password policy through the admin API", async ({ page, scenario }) => {
  const recorded = scenario.getValue<PasswordPolicy>(POLICY_KEY)!;
  const current = await (
    await apiClient(page)
  ).get(POLICY_PATH, { headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin } });
  responses
    .get(page)!
    .push(
      await (
        await apiClient(page)
      ).put(POLICY_PATH, { headers: jsonHeaders(page), data: { policy: recorded, expected: await current.json() } })
    );
});

When(
  "I save the MFA policy as {string} expecting {string} through the admin API",
  async ({ page }, required: string, expected: string) => {
    responses.get(page)!.push(
      await (
        await apiClient(page)
      ).put(MFA_PATH, {
        headers: jsonHeaders(page),
        data: { required: required === "on", expected: expected === "on" },
      })
    );
  }
);

Then("the admin API answered 200 with the recorded policy", async ({ page, scenario }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual(scenario.getValue<PasswordPolicy>(POLICY_KEY));
});

Then("the admin API answered 200 with the recorded minimum length plus one", async ({ page, scenario }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect((await response.json()).minLength).toBe(scenario.getValue<PasswordPolicy>(POLICY_KEY)!.minLength + 1);
});

Then("the admin API answered 200 with MFA policy {string}", async ({ page }, state: string) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ required: state === "on" });
});

Then("the admin API error names the {string} field", async ({ page }, field: string) => {
  expect(Object.keys((await latest(page).json()).error.fields)).toContain(field);
});
