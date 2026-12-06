import { expect } from "@playwright/test";
import { apiClient, markAnonymousApiRole } from "../anonymous-api";
import { Given, Then, When } from "../fixtures";
import { latest, responses } from "../api-admin-support";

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
