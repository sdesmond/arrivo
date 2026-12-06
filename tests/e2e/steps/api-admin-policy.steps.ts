import { expect, type Page } from "@playwright/test";
import type { PasswordPolicy } from "../../../src/data/types";
import { apiClient } from "../anonymous-api";
import { Then, When } from "../fixtures";
import { jsonHeaders, latest, responses } from "../api-admin-support";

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
