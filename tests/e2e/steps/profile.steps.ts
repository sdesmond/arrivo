import {
  expect,
  request,
  type APIRequestContext,
  type BrowserContext,
  type Page,
  type Request,
  type Route,
} from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { collaborators, invitations, trips } from "../../../src/db/schema";
import { withE2EDb } from "../e2e-db";
import { After, Given, When, Then } from "../fixtures";
import type { ScenarioUserRecord } from "../scenario-fixture";
import { waitForApiResponse } from "../api-response";
import { reloadPage } from "../page-reload";

interface ProfileMutationTraffic {
  observed: string[];
  legacy: string[];
  createdIds: Map<string, string>;
  capture: (request: Request) => void;
}

const profileMutationTraffic = new WeakMap<Page, ProfileMutationTraffic>();
const profileCollections = ["/api/v1/me/loyalty-numbers", "/api/v1/me/wishlist", "/api/v1/me/companions"];

Given("I track profile mutation requests", async ({ page }) => {
  const observed: string[] = [];
  const legacy: string[] = [];
  const createdIds = new Map<string, string>();
  const origin = new URL(page.url()).origin;
  const capture = (request: Request) => {
    const url = new URL(request.url());
    if (url.origin !== origin) return;
    const method = request.method();
    const path = url.pathname;
    if (method === "POST" && path === "/profile" && request.headers()["next-action"]) {
      legacy.push(`${method} ${path}`);
    }
    if (!["PATCH", "POST", "PUT", "DELETE"].includes(method) || !/^\/api\/v1\/me(?:\/|$)/.test(path)) return;
    if (method === "POST" && profileCollections.includes(path)) {
      createdIds.set(path, request.postDataJSON().id);
    }
    observed.push(`${method} ${path}`);
  };
  profileMutationTraffic.set(page, { observed, legacy, createdIds, capture });
  page.on("request", capture);
});

Then("the migrated profile requests should use only their expected v1 mutations", async ({ page }) => {
  const { observed, legacy, createdIds, capture } = profileMutationTraffic.get(page)!;
  page.off("request", capture);
  expect(legacy, "Legacy profile server-action requests").toEqual([]);
  const [loyalty, wishlist, companions] = profileCollections;
  for (const path of profileCollections) {
    expect(createdIds.get(path), `Client ID created at ${path}`).toMatch(/^[\da-f-]{36}$/i);
  }
  expect(observed).toEqual([
    "PATCH /api/v1/me",
    "PUT /api/v1/me/avatar",
    "PATCH /api/v1/me",
    `POST ${loyalty}`,
    `POST ${wishlist}`,
    `POST ${companions}`,
    `PATCH ${companions}/${createdIds.get(companions)}`,
    `DELETE ${companions}/${createdIds.get(companions)}`,
    `DELETE ${loyalty}/${createdIds.get(loyalty)}`,
    `DELETE ${wishlist}/${createdIds.get(wishlist)}`,
    "DELETE /api/v1/me/avatar",
  ]);
});

Given("I am on the profile page", async ({ page, scenario }) => {
  await scenario.signIn(page);
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/profile/);
});

When("I click the user area in the sidebar", async ({ page }) => {
  await page.getByRole("button", { name: "Account menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
});

Then("I should be on the profile page", async ({ page }) => {
  await expect(page).toHaveURL(/\/profile/);
});

When("I navigate to the Traveler section", async ({ page }) => {
  await page.getByRole("tab", { name: "Traveler" }).click();
});

When("I navigate to the Preferences section", async ({ page }) => {
  await page.getByRole("tab", { name: "Preferences" }).click();
  // Verify the panel actually switched (Base UI Tabs can set data-active on the
  // trigger without switching the panel under load — see profile-page-client.tsx)
  await expect(page.getByRole("tabpanel", { name: "Preferences" })).toBeVisible({ timeout: 5000 });
});

When("I update my name to {string}", async ({ page }, name: string) => {
  const nameInput = page.locator("#profile-name");
  await nameInput.clear();
  await nameInput.fill(name);
});

When("I save my Account details", async ({ page }) => {
  const saved = waitForApiResponse(page, { method: "PATCH", path: "/api/v1/me" });
  await page.getByRole("button", { name: "Save" }).click();
  await saved;
});

Then("my name {string} should appear in the sidebar", async ({ page }, name: string) => {
  await expect(page.getByRole("button", { name: "Account menu", exact: true })).toContainText(name);
});

const RENAMED_USERNAME_KEY = "renamedUsername";

When("I change my username to a new one and save", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  const username = scenario.uniqueUsername("renamed");
  scenario.setValue(RENAMED_USERNAME_KEY, username);

  const usernameInput = page.locator("#profile-username");
  await expect(usernameInput).toHaveValue(user.username);
  await usernameInput.fill(username);
  const saved = waitForApiResponse(page, { method: "PATCH", path: "/api/v1/me" });
  await page.getByRole("button", { name: "Save" }).click();
  await saved;
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(0);
  scenario.setCurrentUser({ ...user, username });
});

Then("the sidebar should show my new username", async ({ page, scenario }) => {
  const username = scenario.getValue<string>(RENAMED_USERNAME_KEY)!;
  await expect(page.getByRole("button", { name: "Account menu", exact: true })).toContainText(`@${username}`);
});

Then("I can sign in with my new username", async ({ page, scenario }) => {
  const username = scenario.getValue<string>(RENAMED_USERNAME_KEY)!;
  await page.getByRole("textbox", { name: "Username" }).fill(username);
  await page.getByRole("textbox", { name: "Password" }).fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/trips");
});

When("I set currency to {string}", async ({ page }, currency: string) => {
  await page.getByRole("button", { name: /Currency:/i }).click();
  await page.getByRole("textbox", { name: "Search currencies" }).fill(currency);
  await page.getByRole("option", { name: new RegExp(`${currency}$`, "i") }).click();
});

When("I save the Preferences section", async ({ page }) => {
  const saved = waitForApiResponse(page, { method: "PATCH", path: "/api/v1/me" });
  await page.getByRole("button", { name: "Save" }).click();
  await saved;
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(0);
});

Then("the currency preference should persist after reload", async ({ page }) => {
  await reloadPage(page);
  await page.getByRole("tab", { name: "Preferences" }).click();
  await expect(page.getByRole("button", { name: /Currency: Euro EUR/i })).toBeVisible();
});

When("I set the default transit mode to {string}", async ({ page }, mode: string) => {
  await page.getByRole("button", { name: mode, exact: true }).click();
});

When("I set the walk threshold to {string}", async ({ page }, threshold: string) => {
  await page.getByRole("combobox", { name: "Walk if closer than" }).click();
  await page.getByRole("option", { name: threshold }).click();
});

When("I choose the highest budget warning threshold", async ({ page }) => {
  await page.getByRole("combobox", { name: "Warning %" }).click();
  const maxWarning = page.getByRole("option", { name: "90%", exact: true });
  await expect(maxWarning).toBeVisible();
  await expect(page.getByRole("option", { name: "100%", exact: true })).toHaveCount(0);
  await maxWarning.click();
});

Then(
  "the budget thresholds should be {string} warning and {string} danger",
  async ({ page }, warning: string, danger: string) => {
    for (const [label, value] of [
      ["Warning %", warning],
      ["Danger %", danger],
    ]) {
      await page.getByRole("combobox", { name: label }).click();
      await expect(page.getByRole("option", { name: value, exact: true })).toHaveAttribute("aria-selected", "true");
      await page.keyboard.press("Escape");
    }
  }
);

Then("the transit mode should show {string}", async ({ page }, mode: string) => {
  await expect(page.getByRole("button", { name: mode, exact: true })).toHaveAttribute("aria-pressed", "true");
});

Then("the walk threshold should show {string}", async ({ page }, threshold: string) => {
  await expect(page.getByRole("combobox", { name: "Walk if closer than" })).toContainText(threshold);
});

Then("the Account section should be active", async ({ page }) => {
  await expect(page.getByRole("tab", { name: "Account" })).toHaveAttribute("aria-selected", "true");
});

Then("the Account content should be visible", async ({ page }) => {
  await expect(page.locator("#profile-name")).toBeVisible();
});

Then("the Traveler content should be visible", async ({ page }) => {
  await expect(page.getByText("Loyalty Numbers")).toBeVisible();
});

Then("the Account content should not be visible", async ({ page }) => {
  await expect(page.locator("#profile-name")).not.toBeVisible();
});

When("I navigate to the Appearance section", async ({ page }) => {
  await page.getByRole("tab", { name: "Appearance" }).click();
});

When("I select {string} as the font size", async ({ page }, size: string) => {
  await page.getByRole("combobox", { name: /font size/i }).click();
  await page.getByRole("option", { name: size }).click();
});

Then("the font size select should show {string}", async ({ page }, size: string) => {
  await expect(page.getByRole("combobox", { name: /font size/i })).toContainText(size, { ignoreCase: true });
});

Then("the font size should use {int} pixels with scale {string}", async ({ page }, pixels: number, scale: string) => {
  await expect
    .poll(() =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--font-size-base").trim())
    )
    .toBe(`${pixels}px`);
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--font-scale").trim()))
    .toBe(scale);
});

When("I reload the page", async ({ page }) => {
  await reloadPage(page);
});

When("I type in the name field", async ({ page }) => {
  const nameInput = page.locator("#profile-name");
  await nameInput.fill("Dirty Name");
});

When("I save my Account details while typing more in the name field", async ({ page }) => {
  // Hold the save so the extra keystroke lands while it is in flight, as it does on a slow connection.
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const holdSave = async (route: Route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    await held;
    return route.continue();
  };
  await page.route("**/api/v1/me", holdSave);
  try {
    const saved = waitForApiResponse(page, { method: "PATCH", path: "/api/v1/me" });
    await page.getByRole("button", { name: "Save" }).click();
    const nameInput = page.locator("#profile-name");
    await nameInput.press("End");
    await nameInput.pressSequentially("!");
    release();
    await saved;
  } finally {
    release();
    await page.unroute("**/api/v1/me", holdSave);
  }
});

Then("leaving the Account section for Traveler should ask to confirm", async ({ page }) => {
  const dialog = new Promise<string>((resolve) =>
    page.once("dialog", async (opened) => {
      resolve(opened.message());
      await opened.dismiss();
    })
  );
  await page.getByRole("tab", { name: "Traveler" }).click();
  expect(await dialog).toContain("unsaved changes");
});

Then("I should still be on the Account section", async ({ page }) => {
  await expect(page.getByRole("tab", { name: "Account" })).toHaveAttribute("aria-selected", "true");
});

When("I accept the unsaved-changes dialog when switching to the Preferences section", async ({ page }) => {
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("tab", { name: "Preferences" }).click();
});

Then("I should be on the Preferences section", async ({ page }) => {
  await expect(page.getByRole("tab", { name: "Preferences" })).toHaveAttribute("aria-selected", "true");
});

When("I accept the unsaved-changes dialog when switching to the Traveler section", async ({ page }) => {
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("tab", { name: "Traveler" }).click();
});

Then("switching to the Traveler section should not show a warning", async ({ page }) => {
  let dialogFired = false;
  page.once("dialog", () => {
    dialogFired = true;
  });
  await page.getByRole("tab", { name: "Traveler" }).click();
  await expect(page.getByText("Loyalty Numbers")).toBeVisible();
  expect(dialogFired).toBe(false);
});

Then("I should see the loyalty number {string}", async ({ page }, memberNumber: string) => {
  await expect(page.getByText(memberNumber)).toBeVisible();
});

When("I click the copy button for the loyalty number", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy member number" }).click();
});

When("I use a profile viewport width of {int} pixels", async ({ page }, width: number) => {
  await page.setViewportSize({ width, height: 900 });
});

Then("document number copy buttons should be hidden", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Copy passport number", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy known traveler number", exact: true })).toHaveCount(0);
});

When(
  "I enter passport number {string} and known traveler number {string}",
  async ({ page }, passportNumber: string, knownTravelerNumber: string) => {
    await page.getByLabel("Passport number", { exact: true }).fill(passportNumber);
    await page
      .getByLabel("Known traveler number (TSA PreCheck / Global Entry)", { exact: true })
      .fill(knownTravelerNumber);
  }
);

Then(
  "I can copy passport number {string} and known traveler number {string}",
  async ({ page }, passportNumber: string, knownTravelerNumber: string) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    for (const [label, value] of [
      ["Copy passport number", passportNumber],
      ["Copy known traveler number", knownTravelerNumber],
    ]) {
      const button = page.getByRole("button", { name: label, exact: true });
      await button.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(value);
      const bounds = await button.boundingBox();
      expect(bounds!.width).toBeGreaterThanOrEqual(44);
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
  }
);

When("I save my travel documents", async ({ page }) => {
  const saved = waitForApiResponse(page, { method: "PATCH", path: "/api/v1/me" });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await saved;
});

Then(
  "my travel document fields should show {string} and {string}",
  async ({ page }, passportNumber: string, knownTravelerNumber: string) => {
    await expect(page.getByLabel("Passport number", { exact: true })).toHaveValue(passportNumber);
    await expect(page.getByLabel("Known traveler number (TSA PreCheck / Global Entry)", { exact: true })).toHaveValue(
      knownTravelerNumber
    );
  }
);

Then("no inline save success message should appear", async ({ page }) => {
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(0);
});

When("I add a wishlist destination named {string}", async ({ page }, name: string) => {
  const input = page.getByPlaceholder("e.g. Kyoto, Japan");
  await input.fill(name);
  const saved = waitForApiResponse(page, { method: "POST", path: "/api/v1/me/wishlist" });
  await input.press("Enter");
  await saved;
  await expect(page.getByRole("tabpanel", { name: "Traveler" }).getByText(name, { exact: true })).toBeVisible();
});

When("I expand the companion {string}", async ({ page }, name: string) => {
  await page.getByRole("button", { name: `Edit ${name}`, exact: true }).click();
});

Then(
  "{word} icon controls should be at least 44 pixels and fit within the viewport",
  async ({ page }, section: string) => {
    const panel = page.getByRole("tabpanel", { name: section === "Companion" ? "Companions" : section });
    const controls = panel.getByRole("button", { name: /^(Copy member number|Remove|Edit |Collapse )/ });
    await expect(controls).toHaveCount(section === "Traveler" ? 3 : 2);
    for (const control of await controls.all()) {
      await expect(control).toBeVisible();
      const bounds = await control.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.width).toBeGreaterThanOrEqual(44);
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      page.viewportSize()!.width
    );
  }
);

Then("I see the copied to clipboard toast", async ({ page }) => {
  await expect(page.getByText("Copied to clipboard")).toBeVisible();
});

When("I navigate to the Companions section", async ({ page }) => {
  await page.getByRole("tab", { name: "Companions" }).click();
});

Then("I should see the companion {string}", async ({ page }, name: string) => {
  await expect(page.getByText(name)).toBeVisible();
});

When("I add a companion named {string}", async ({ page }, name: string) => {
  const panel = page.getByRole("tabpanel", { name: "Companions" });
  await panel.getByRole("textbox", { name: "Companion name" }).fill(name);
  const added = waitForApiResponse(page, { method: "POST", path: "/api/v1/me/companions" });
  await panel.getByRole("button", { name: "Add", exact: true }).click();
  await added;
});

When("I remove the companion {string}", async ({ page }, name: string) => {
  const removed = waitForCompanionResponse(page, "DELETE");
  await page.getByRole("button", { name: `Remove ${name}` }).click();
  await removed;
});

async function waitForCompanionResponse(page: Page, method: "PATCH" | "DELETE") {
  const response = await page.waitForResponse(
    (candidate) =>
      candidate.request().method() === method && new URL(candidate.url()).pathname.startsWith("/api/v1/me/companions/")
  );
  expect(response.status()).toBe(method === "PATCH" ? 200 : 204);
}

When("I clear the companion age and save", async ({ page }) => {
  const panel = page.getByRole("tabpanel", { name: "Companions" });
  await panel.getByRole("spinbutton", { name: "Age" }).clear();
  const saved = waitForCompanionResponse(page, "PATCH");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await saved;
});

When("I set the companion age to {int} and save", async ({ page }, age: number) => {
  const panel = page.getByRole("tabpanel", { name: "Companions" });
  await panel.getByRole("spinbutton", { name: "Age" }).fill(String(age));
  const saved = waitForCompanionResponse(page, "PATCH");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await saved;
});

Then("the companion age should be {string}", async ({ page }, age: string) => {
  await expect(page.getByRole("tabpanel", { name: "Companions" }).getByRole("spinbutton", { name: "Age" })).toHaveValue(
    age
  );
});

When("I reload the profile page on the Companions section", async ({ page }) => {
  await reloadPage(page);
  await page.getByRole("tab", { name: "Companions" }).click();
});

Then("the companion age should be empty and nationality should be {string}", async ({ page }, nationality: string) => {
  const panel = page.getByRole("tabpanel", { name: "Companions" });
  await expect(panel.getByRole("spinbutton", { name: "Age" })).toHaveValue("");
  await expect(panel.getByRole("textbox", { name: "Nationality" })).toHaveValue(nationality);
});

Then("the companion {string} should not be visible", async ({ page }, name: string) => {
  await expect(page.getByText(name)).not.toBeVisible();
});

// ── Security tab and session revocation (also used by mfa.feature) ──────────

const SECOND_DEVICE_KEY = "profile:second-device";

When("I navigate to the Account section", async ({ page }) => {
  await page.getByRole("tab", { name: "Account" }).click();
  await expect(page.getByRole("tabpanel", { name: "Account" })).toBeVisible();
});

When("I open the Security section", async ({ page }) => {
  await page.getByRole("tab", { name: "Security" }).click();
  await expect(page.getByRole("tabpanel", { name: "Security" })).toBeVisible();
});

Given("I am also signed in on a second device", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  const secondDevice = await scenario.openSecondSession(page);
  scenario.setValue(SECOND_DEVICE_KEY, secondDevice);
  await scenario.signInAsUser(secondDevice.page, user.username);
});

When("I change my password to {string}", async ({ page, scenario }, newPassword: string) => {
  await page.getByRole("button", { name: "Change password" }).click();
  await page.getByLabel("Current password").fill(process.env.E2E_PASSWORD!);
  await page.getByLabel("New password", { exact: true }).fill(newPassword);
  await page.getByLabel("Confirm new password").fill(newPassword);
  await page.getByRole("button", { name: "Update password" }).click();
  await page.waitForURL("**/sign-in?notice=*");
  scenario.signOut();
});

When("I sign out all devices", async ({ page, scenario }) => {
  await page.getByRole("button", { name: "Sign out all devices" }).click();
  await page.waitForURL("**/sign-in?notice=*");
  scenario.signOut();
});

Then("I should see the sign-in notice {string}", async ({ page }, text: string) => {
  await expect(page.getByRole("status")).toContainText(text);
});

Then("my second device should be signed out", async ({ scenario }) => {
  const secondDevice = scenario.getValue<{ context: BrowserContext; page: Page }>(SECOND_DEVICE_KEY);
  if (!secondDevice) throw new Error("No second device was opened in this scenario.");
  try {
    await secondDevice.page.goto("/trips");
    await expect(secondDevice.page).toHaveURL(/\/sign-in/);
  } finally {
    await secondDevice.context.close();
  }
});

When("I sign out my other browser", async ({ page }) => {
  // The list was rendered before the second device signed in.
  await reloadPage(page);
  await page.getByRole("tab", { name: "Security" }).click();
  const otherBrowser = page
    .getByRole("list", { name: "Your sessions" })
    .getByRole("listitem")
    .filter({ hasNotText: "This browser" });
  await expect(otherBrowser).toHaveCount(1);
  const response = page.waitForResponse(
    (candidate) => candidate.request().method() === "DELETE" && candidate.url().includes("/api/v1/me/sessions/")
  );
  await otherBrowser.getByRole("button", { name: /^Sign out / }).click();
  expect((await response).status()).toBe(204);
  await expect(otherBrowser).toHaveCount(0);
});

// An app signs in over the API with its own request context (no browser cookies), so it holds a bearer session.
const appSessions = new WeakMap<Page, { api: APIRequestContext; tokens: Map<string, string> }>();

After(async ({ page }) => {
  await appSessions.get(page)?.api.dispose();
  appSessions.delete(page);
});

Given("an app is also signed in through the API as {string}", async ({ page, scenario }, label: string) => {
  const user = await scenario.ensureCurrentUser();
  const api = await request.newContext({
    baseURL: new URL(page.url()).origin,
    storageState: { cookies: [], origins: [] },
  });
  const response = await api.post("/api/v1/auth/session", {
    headers: { "content-type": "application/json", "x-arrivo-client": "app" },
    data: { client: "app", username: user.username, password: process.env.E2E_PASSWORD!, label },
  });
  expect(response.status()).toBe(200);
  appSessions.set(page, { api, tokens: new Map([[label, (await response.json()).sessionToken]]) });
});

function sessionRow(page: Page, label: string) {
  return page.getByRole("list", { name: "Your sessions" }).getByRole("listitem").filter({ hasText: label });
}

Then("my session list shows {string} as an app", async ({ page }, label: string) => {
  // The list was rendered before the app signed in.
  await reloadPage(page);
  await page.getByRole("tab", { name: "Security" }).click();
  const row = sessionRow(page, label);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("App");
});

When("I sign out the app {string}", async ({ page }, label: string) => {
  const response = page.waitForResponse(
    (candidate) => candidate.request().method() === "DELETE" && candidate.url().includes("/api/v1/me/sessions/")
  );
  await sessionRow(page, label)
    .getByRole("button", { name: `Sign out ${label}` })
    .click();
  expect((await response).status()).toBe(204);
  await expect(sessionRow(page, label)).toHaveCount(0);
});

Then("the app {string} should be signed out", async ({ page }, label: string) => {
  const { api, tokens } = appSessions.get(page)!;
  const response = await api.get("/api/v1/me", { headers: { authorization: `Bearer ${tokens.get(label)}` } });
  expect(response.status()).toBe(401);
});

const SHARED_TRIP_COLLABORATORS_KEY = "sharedTripCollaborators";

function requireSharedTripId(scenario: { currentTrip?: { id: string } }): string {
  const tripId = scenario.currentTrip?.id;
  if (!tripId) throw new Error("No shared trip was seeded in this scenario.");
  return tripId;
}

Given(
  "I own the shared trip {string} with editor {string} and viewer {string}",
  async ({ scenario }, tripName: string, editorName: string, viewerName: string) => {
    const trip = await scenario.ensureCurrentTrip("datelessTrip", { trip: { name: tripName } });
    const editor = await scenario.seedCollaborator(trip.id, editorName, editorName.slice(0, 2).toUpperCase(), "editor");
    // seedCollaborator only seeds editors/managers; the viewer is a second materialized account added by hand.
    const { user: viewer } = await scenario.materialize({
      user: {
        overrides: { user: { name: viewerName, initials: viewerName.slice(0, 2).toUpperCase() } },
        setCurrent: false,
      },
    });
    if (!viewer) throw new Error(`Failed to materialize the viewer "${viewerName}".`);
    await withE2EDb(async (db) => {
      await db.insert(collaborators).values({
        tripId: trip.id,
        userId: viewer.id,
        name: viewer.name,
        initials: viewer.initials,
        role: "viewer",
        isCreator: false,
      });
    });
    scenario.setValue<Record<string, ScenarioUserRecord>>(SHARED_TRIP_COLLABORATORS_KEY, {
      [editorName]: editor,
      [viewerName]: viewer,
    });
  }
);

Given("I have a pending invite out on my shared trip", async ({ scenario }) => {
  const inviter = await scenario.ensureCurrentUser();
  const tripId = requireSharedTripId(scenario);
  const { user: invitee } = await scenario.materialize({
    user: { overrides: { user: { name: "Pending Invitee", initials: "PI" } }, setCurrent: false },
  });
  if (!invitee) throw new Error("Failed to materialize the pending invitee.");
  await withE2EDb(async (db) => {
    await db.insert(invitations).values({
      tripId,
      inviteeId: invitee.id,
      role: "editor",
      status: "pending",
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      invitedBy: inviter.id,
    });
  });
});

When("I open the delete account dialog", async ({ page }) => {
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByRole("dialog", { name: "Delete account?" })).toBeVisible();
});

When("I try to delete my account with the password {string}", async ({ page }, password: string) => {
  const dialog = page.getByRole("dialog", { name: "Delete account?" });
  await dialog.getByLabel("Current password").fill(password);
  const response = page.waitForResponse(
    (reply) => new URL(reply.url()).pathname === "/api/v1/me/delete" && reply.request().method() === "POST",
    { timeout: 20_000 }
  );
  await dialog.getByRole("button", { name: "Delete account" }).click();
  expect((await response).status()).toBe(422);
});

Then("the delete account dialog should say the password is incorrect", async ({ page }) => {
  const dialog = page.getByRole("dialog", { name: "Delete account?" });
  await expect(dialog.getByRole("alert")).toHaveText("Current password is incorrect.");
  await expect(dialog.getByLabel("Current password")).toHaveAttribute("aria-invalid", "true");
});

Then("my account should still exist", async ({ page }) => {
  await expect(page).not.toHaveURL(/\/sign-in/);
  await reloadPage(page);
  await expect(page).toHaveURL(/\/profile/);
});

When("I choose {string} for {string}", async ({ page }, optionLabel: string, tripName: string) => {
  const picker = page.getByRole("dialog").getByRole("combobox", { name: new RegExp(tripName) });
  await picker.click();
  await page.getByRole("option", { name: optionLabel }).click();
  await expect(picker).toContainText(optionLabel);
});

When("I confirm deleting my account", async ({ page, scenario }) => {
  await page.getByRole("dialog").getByLabel("Current password").fill(process.env.E2E_PASSWORD!);
  const response = page.waitForResponse(
    (reply) => new URL(reply.url()).pathname === "/api/v1/me/delete" && reply.request().method() === "POST",
    { timeout: 20_000 }
  );
  await page.getByRole("dialog").getByRole("button", { name: "Delete account" }).click();
  expect((await response).status()).toBe(200);
  await expect(page).toHaveURL(/\/sign-in$/);
  scenario.signOut();
});

Then("{string} should own my shared trip as its manager", async ({ scenario }, heirName: string) => {
  const tripId = requireSharedTripId(scenario);
  const heir = scenario.getValue<Record<string, ScenarioUserRecord>>(SHARED_TRIP_COLLABORATORS_KEY)?.[heirName];
  if (!heir) throw new Error(`"${heirName}" was not seeded on the shared trip.`);

  const { trip, heirMembership } = await withE2EDb(async (db) => {
    const [tripRow] = await db.select({ ownerId: trips.ownerId }).from(trips).where(eq(trips.id, tripId));
    const [membership] = await db
      .select({ role: collaborators.role, isCreator: collaborators.isCreator })
      .from(collaborators)
      .where(and(eq(collaborators.tripId, tripId), eq(collaborators.userId, heir.id)));
    return { trip: tripRow, heirMembership: membership };
  });

  expect(trip?.ownerId).toBe(heir.id);
  expect(heirMembership).toEqual({ role: "manager", isCreator: true });
});

Then("my shared trip should have no pending invites", async ({ scenario }) => {
  const tripId = requireSharedTripId(scenario);
  const pending = await withE2EDb((db) =>
    db
      .select({ id: invitations.id })
      .from(invitations)
      .where(and(eq(invitations.tripId, tripId), eq(invitations.status, "pending")))
  );
  expect(pending).toEqual([]);
});

Then("my shared trip should no longer exist", async ({ scenario }) => {
  const tripId = requireSharedTripId(scenario);
  const remaining = await withE2EDb((db) => db.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)));
  expect(remaining).toEqual([]);
});

// A valid 1x1 PNG; the server re-encodes it to a 256x256 WebP.
const AVATAR_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const AVATAR_URL_KEY = "avatarUrl";
const AVATAR_URL_PREFIX = "/api/storage/user-avatars/";

function sidebarAvatar(page: Page) {
  return page.getByRole("button", { name: "Account menu", exact: true }).locator("img");
}

function profileAvatar(page: Page) {
  return page.getByRole("tabpanel", { name: "Account" }).locator('[data-slot="profile-avatar"] img');
}

When("I upload a profile photo", async ({ page, scenario }) => {
  const saved = waitForApiResponse(page, { method: "PUT", path: "/api/v1/me/avatar" });
  await page.locator('input[type="file"][accept="image/jpeg,image/png,image/webp"]').setInputFiles({
    name: "avatar.png",
    mimeType: "image/png",
    buffer: Buffer.from(AVATAR_PNG_BASE64, "base64"),
  });
  await saved;
  await expect(profileAvatar(page)).toHaveAttribute("src", new RegExp(`^${AVATAR_URL_PREFIX}`));
  scenario.setValue(AVATAR_URL_KEY, await profileAvatar(page).getAttribute("src"));
});

When("I remove my profile photo", async ({ page }) => {
  const removed = waitForApiResponse(page, { method: "DELETE", path: "/api/v1/me/avatar" });
  await page.getByRole("button", { name: "Remove photo" }).click();
  await removed;
});

Then("my profile photo should be shown on the profile page", async ({ page }) => {
  const photo = profileAvatar(page);
  await expect(photo).toBeVisible();
  // The auth-gated storage route must serve the re-encoded 256x256 WebP.
  await expect
    .poll(() => photo.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth === 256))
    .toBe(true);
});

Then("hovering my profile photo should reveal its {string} control", async ({ page }, label: string) => {
  const control = page.getByRole("button", { name: label, exact: true });
  await page.mouse.move(0, 0);
  await expect(control).toHaveCSS("opacity", "0");
  await control.hover();
  await expect(control).toHaveCSS("opacity", "1");
  // Part of the picture itself: the control sits inside the photo's bounds and is at least 44px.
  const photoBox = (await profileAvatar(page).boundingBox())!;
  const controlBox = (await control.boundingBox())!;
  expect(controlBox.width).toBeGreaterThanOrEqual(44);
  expect(controlBox.height).toBeGreaterThanOrEqual(44);
  expect(controlBox.x).toBeGreaterThanOrEqual(photoBox.x - 1);
  expect(controlBox.x + controlBox.width).toBeLessThanOrEqual(photoBox.x + photoBox.width + 1);
});

Then("the sidebar should show my profile photo", async ({ page }) => {
  await expect(sidebarAvatar(page)).toHaveAttribute("src", new RegExp(`^${AVATAR_URL_PREFIX}`));
});

Then("the sidebar should not show a profile photo", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Account menu", exact: true })).toBeVisible();
  await expect(sidebarAvatar(page)).toHaveCount(0);
});

Then("my initials should be shown instead of a profile photo", async ({ page }) => {
  await expect(profileAvatar(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Upload photo" })).toBeVisible();
  await expect(sidebarAvatar(page)).toHaveCount(0);
});

Then("the removed profile photo file should no longer be served", async ({ page, scenario }) => {
  const url = scenario.getValue<string>(AVATAR_URL_KEY)!;
  const response = await page.request.get(url);
  expect(response.status()).toBe(404);
});

When("I add the loyalty number {string} for {string}", async ({ page }, memberNumber: string, program: string) => {
  await page.getByPlaceholder("Program name").fill(program);
  const input = page.getByPlaceholder("Member #");
  await input.fill(memberNumber);
  const saved = waitForApiResponse(page, { method: "POST", path: "/api/v1/me/loyalty-numbers" });
  await input.press("Enter");
  await saved;
  await expect(page.getByRole("tabpanel", { name: "Traveler" }).getByText(memberNumber, { exact: true })).toBeVisible();
});

When("I remove the loyalty number for {string}", async ({ page }, program: string) => {
  const removed = page.waitForResponse(
    (response) =>
      response.request().method() === "DELETE" &&
      new URL(response.url()).pathname.startsWith("/api/v1/me/loyalty-numbers/") &&
      response.status() === 204
  );
  await page.getByRole("button", { name: `Remove ${program}`, exact: true }).click();
  await removed;
});

When("I remove the wishlist destination {string}", async ({ page }, name: string) => {
  const removed = page.waitForResponse(
    (response) =>
      response.request().method() === "DELETE" &&
      new URL(response.url()).pathname.startsWith("/api/v1/me/wishlist/") &&
      response.status() === 204
  );
  await page.getByRole("button", { name: `Remove ${name}`, exact: true }).click();
  await removed;
});

When("I reload the profile page on the Traveler section", async ({ page }) => {
  await reloadPage(page);
  await page.getByRole("tab", { name: "Traveler" }).click();
});

Then("the Traveler section should show {string}", async ({ page }, text: string) => {
  await expect(page.getByRole("tabpanel", { name: "Traveler" }).getByText(text, { exact: true })).toBeVisible();
});

Then("the Traveler section should not show {string}", async ({ page }, text: string) => {
  await expect(page.getByRole("tabpanel", { name: "Traveler" }).getByText(text, { exact: true })).toHaveCount(0);
});
