import { expect, type APIResponse, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { userWishlistDestinations, users } from "../../../src/db/schema";
import { apiClient, markAnonymousApiRole } from "../anonymous-api";
import { withE2EDb } from "../e2e-db";
import { Given, Then, When } from "../fixtures";

interface ProfileApiState {
  userId: string;
  username: string;
  name: string;
  otherUsername?: string;
  responses: APIResponse[];
}
const states = new WeakMap<Page, ProfileApiState>();
function state(page: Page): ProfileApiState {
  const current = states.get(page);
  if (!current) throw new Error("Profile API state missing");
  return current;
}
function writeHeaders(page: Page, key?: string) {
  return {
    "x-arrivo-client": "web",
    "content-type": "application/json",
    origin: new URL(page.url()).origin,
    ...(key ? { "Idempotency-Key": key } : {}),
  };
}
async function patchProfile(page: Page, data: Record<string, unknown>, key?: string): Promise<void> {
  const response = await (await apiClient(page)).patch("/api/v1/me", { headers: writeHeaders(page, key), data });
  state(page).responses.push(response);
}
async function storedUser(userId: string) {
  const [row] = await withE2EDb((database) =>
    database.select({ name: users.name, username: users.username }).from(users).where(eq(users.id, userId))
  );
  return row;
}

Given(
  "a signed-in user with loyalty numbers, wishlist destinations and companions for the profile API",
  async ({ page, scenario }) => {
    // Inserted out of order so a position sort, not insertion order, produces the expected list.
    const user = await scenario.ensureCurrentUser({
      loyaltyNumbers: [
        { programName: "Second Air", memberNumber: "S-2", position: 1 },
        { programName: "First Air", memberNumber: "F-1", position: 0 },
      ],
      companions: [
        { name: "Second Companion", age: 40, position: 1 },
        { name: "First Companion", age: 30, position: 0 },
      ],
    });
    await withE2EDb((database) =>
      database.insert(userWishlistDestinations).values([
        { userId: user.id, name: "Second Place", position: 1 },
        { userId: user.id, name: "First Place", position: 0 },
      ])
    );
    await scenario.signIn(page);
    await page.goto("/profile");
    states.set(page, { userId: user.id, username: user.username, name: user.name, responses: [] });
  }
);

Given("I am signed out for the profile API", async ({ page }) => {
  await markAnonymousApiRole(page);
});

Given("a different user exists for the profile API", async ({ page, scenario }) => {
  const other = await scenario.materialize({ user: { setCurrent: false } });
  state(page).otherUsername = other.user!.username;
});

When("I read my profile through the API", async ({ page }) => {
  const response = await (
    await apiClient(page)
  ).get("/api/v1/me", { headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin } });
  state(page).responses.push(response);
});

When("I patch my profile through the API with an unknown key and a new name", async ({ page }) => {
  await patchProfile(page, { name: "Should Not Save", role: "admin" });
});

When("I patch my username to the different user's username through the API", async ({ page }) => {
  await patchProfile(page, { username: state(page).otherUsername });
});

When("I patch my name through the API twice with the same key and the name changes in between", async ({ page }) => {
  const current = state(page);
  const key = randomUUID();
  await patchProfile(page, { name: "First Write" }, key);
  await withE2EDb((database) =>
    database.update(users).set({ name: "Changed Between" }).where(eq(users.id, current.userId))
  );
  await patchProfile(page, { name: "First Write" }, key);
});

Then("the profile API answered {int}", async ({ page }, status: number) => {
  expect(state(page).responses.at(-1)!.status()).toBe(status);
});

Then("the profile API answered {int} with code {string}", async ({ page }, status: number, code: string) => {
  const response = state(page).responses.at(-1)!;
  expect(response.status()).toBe(status);
  expect((await response.json()).error.code).toBe(code);
});

Then("the profile has no credential fields", async ({ page }) => {
  const body = await state(page).responses.at(-1)!.json();
  for (const forbidden of ["passwordHash", "totpSecret", "totpPendingSecret", "recoveryCodes", "role"]) {
    expect(body).not.toHaveProperty(forbidden);
  }
  expect(body.username).toBe(state(page).username);
});

Then("the profile lists loyalty numbers, wishlist destinations and companions in position order", async ({ page }) => {
  const body = await state(page).responses.at(-1)!.json();
  expect(body.loyaltyNumbers.map((item: { programName: string }) => item.programName)).toEqual([
    "First Air",
    "Second Air",
  ]);
  expect(body.wishlistDestinations.map((item: { name: string }) => item.name)).toEqual(["First Place", "Second Place"]);
  expect(body.companions.map((item: { name: string }) => item.name)).toEqual(["First Companion", "Second Companion"]);
});

Then("my stored name is unchanged", async ({ page }) => {
  const current = state(page);
  expect((await storedUser(current.userId)).name).toBe(current.name);
});

Then("my stored username is unchanged", async ({ page }) => {
  const current = state(page);
  expect((await storedUser(current.userId)).username).toBe(current.username);
});

Then("both profile API answers are the same 200 response", async ({ page }) => {
  const [first, second] = state(page).responses;
  expect(first.status()).toBe(200);
  expect(second.status()).toBe(200);
  expect(await second.json()).toEqual(await first.json());
  expect(await first.json()).toMatchObject({ name: "First Write" });
});

Then("my stored name is the change made between the two requests", async ({ page }) => {
  expect((await storedUser(state(page).userId)).name).toBe("Changed Between");
});
