import { expect } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { packingItems, packingTemplateItems, packingTemplates, tripPackingLists } from "../../../src/db/schema";
import { withE2EDb } from "../e2e-db";
import { E2E_TRIP_ALT_START_DATE, E2E_TRIP_ALT_THIRD_DATE } from "../e2e-seed-data";
import { Given, Then, When } from "../fixtures";

async function seedSaveAsTemplateItems(tripId: string): Promise<void> {
  await withE2EDb(async (db) => {
    await db.delete(packingItems).where(eq(packingItems.tripId, tripId));
    await db.delete(tripPackingLists).where(eq(tripPackingLists.tripId, tripId));
    const rows = (await db
      .insert(tripPackingLists)
      .values({ tripId, name: "Main", position: 0 })
      .returning({ id: tripPackingLists.id })) as { id: string }[];
    const listId = rows[0]?.id ?? null;
    await db.insert(packingItems).values([
      { tripId, listId, name: "Passport", isLabel: false, done: false, position: 0, labelId: null },
      { tripId, listId, name: "Toothbrush", isLabel: false, done: true, position: 1, labelId: null },
    ]);
  });
}

Given("I am signed in as the save-template user", async ({ page, scenario }) => {
  await scenario.signIn(page);
});

Given("I have a trip with packing items for save-as-template", async ({ scenario }) => {
  const trip = await scenario.ensureCurrentTrip("threeDayTrip", {
    trip: {
      name: "E2E Save Template Trip",
      startDate: E2E_TRIP_ALT_START_DATE,
      endDate: E2E_TRIP_ALT_THIRD_DATE,
    },
  });
  await seedSaveAsTemplateItems(trip.id);
});

When("I open the packing tab for the save-template trip", async ({ page, scenario }) => {
  await scenario.gotoCurrentTrip(page);
  await page.getByRole("button", { name: "Packing" }).click();
  await expect(page.getByRole("button", { name: "New List" })).toBeVisible({ timeout: 10_000 });
  // Navigate into the first named list so PackingListView actions are accessible
  const firstRenameBtn = page.getByRole("button", { name: /^Rename "/ }).first();
  if (await firstRenameBtn.isVisible({ timeout: 500 }).catch(() => false)) {
    const ariaLabel = (await firstRenameBtn.getAttribute("aria-label")) ?? "";
    const listName = ariaLabel.replace(/^Rename "/, "").replace(/"$/, "");
    if (listName) {
      await page.getByText(listName, { exact: true }).first().click();
      await expect(page.getByRole("button", { name: "List options" })).toBeVisible({ timeout: 10_000 });
    }
  }
});

When("I save the packing list as template named {string}", async ({ page }, name: string) => {
  await page.getByRole("button", { name: "List options" }).click();
  await page.getByText("Save as template").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 5_000 });
  await dialog.getByLabel("Template name").fill(name);
  await dialog.getByRole("button", { name: "Save template" }).click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });
  await page.waitForLoadState("domcontentloaded");
});

Given("the save-template trip also has a second packing list", async ({ scenario }) => {
  const tripId = scenario.currentTrip!.id;
  await withE2EDb(async (db) => {
    const rows = (await db
      .insert(tripPackingLists)
      .values({ tripId, name: "Extra", position: 1 })
      .returning({ id: tripPackingLists.id })) as { id: string }[];
    const listId = rows[0]!.id;
    await db.insert(packingItems).values([
      { tripId, listId, name: "Sunscreen", isLabel: false, done: false, position: 0, labelId: null },
      { tripId, listId, name: "Camera", isLabel: false, done: false, position: 1, labelId: null },
      { tripId, listId, name: "Charger", isLabel: false, done: false, position: 2, labelId: null },
    ]);
  });
});

When("I open the save-as-template dialog", async ({ page }) => {
  await page.getByRole("button", { name: "List options" }).click();
  await page.getByText("Save as template").click();
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 5_000 });
});

When("I submit the save dialog without a name", async () => {
  // The save button is disabled when name is empty — this step verifies that state.
  // There is nothing more to do; the assertion step checks the button is disabled.
});

Then("I should see the save-template success feedback", async ({ page }) => {
  await expect(page.getByText("Template saved")).toBeVisible({ timeout: 10_000 });
});

Then("the template library should contain {string}", async ({ page }, name: string) => {
  await page.goto("/packing");
  await expect(page.getByRole("heading", { name: "Packing Templates" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(name)).toBeVisible({ timeout: 10_000 });
});

Then("I should see the template name validation error", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  const saveBtn = dialog.getByRole("button", { name: "Save template" });
  await expect(saveBtn).toBeDisabled();
});

Then("the packing tab still shows {string}", async ({ page }, name: string) => {
  await expect(page.locator("[data-packing-kind]").filter({ hasText: name }).first()).toBeVisible({ timeout: 5_000 });
});

Then("the saved template should have no checked items", async ({ page }) => {
  await page.goto("/packing");
  await expect(page.getByRole("heading", { name: "Packing Templates" })).toBeVisible({ timeout: 10_000 });
  const templateLink = page.getByRole("link", { name: /Checked Test/ });
  await templateLink.click();
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0, { timeout: 10_000 });
});

Then("the save dialog announces {int} items", async ({ page }, count: number) => {
  await expect(page.getByRole("dialog").getByText(`${count} items will be saved`)).toBeVisible({ timeout: 5_000 });
});

When("I confirm the save dialog with the name {string}", async ({ page }, name: string) => {
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Template name").fill(name);
  await dialog.getByRole("button", { name: "Save template" }).click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });
  await expect(page.getByText("Template saved")).toBeVisible({ timeout: 10_000 });
});

Then(
  "the template {string} holds exactly {string} and {string}",
  async ({ scenario }, name: string, first: string, second: string) => {
    await expect
      .poll(async () =>
        withE2EDb(async (db) => {
          const templates = await db
            .select({ id: packingTemplates.id })
            .from(packingTemplates)
            .where(and(eq(packingTemplates.name, name), eq(packingTemplates.userId, scenario.currentUser!.id)));
          if (templates.length !== 1) return `templates:${templates.length}`;
          const items = await db
            .select({ text: packingTemplateItems.text, position: packingTemplateItems.position })
            .from(packingTemplateItems)
            .where(eq(packingTemplateItems.templateId, templates[0]!.id))
            .orderBy(packingTemplateItems.position);
          return items.map((item) => item.text);
        })
      )
      .toEqual([first, second]);
  }
);
