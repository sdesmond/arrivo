// Sign-out over `/api/v1`. The Background signs in a scenario-owned account, so ending its session affects no other.
import { expect, type APIResponse, type Page } from "@playwright/test";
import { Then, When } from "../fixtures";
import { headers } from "../api-support";

const responses = new WeakMap<Page, APIResponse>();

When("I sign out through the API", async ({ page }) => {
  responses.set(page, await page.request.delete("/api/v1/auth/session", { headers: headers(page), data: {} }));
});

Then("the sign-out API says to go to sign-in", async ({ page }) => {
  const response = responses.get(page)!;
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ signedOut: true, redirectTo: "/sign-in" });
});

Then("the sign-out API refuses the replayed cookie", async ({ page }) => {
  const response = responses.get(page)!;
  expect(response.status()).toBe(401);
  expect((await response.json()).error.code).toBe("unauthenticated");
});
