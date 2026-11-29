import { expect, type Page } from "@playwright/test";
import { After, Given, Then, When } from "../fixtures";
import { waitForApiResponse } from "../api-response";
import { waitForLiveSyncResponse } from "../live-sync";

const SECOND_TAB_PAGE_KEY = "tripLiveRefreshSecondTabPage";
const CONTRIBUTOR_PAGE_KEY = "tripLiveRefreshContributorPage";
const CONTRIBUTOR_NAME_KEY = "tripLiveRefreshContributorName";

async function openFirstDay(page: Page): Promise<void> {
  const dayToggles = page.locator("button").filter({ hasText: /\d+ stops/ });
  const firstDayToggle = dayToggles.first();

  await expect(firstDayToggle).toBeVisible();

  if ((await firstDayToggle.getAttribute("aria-expanded")) === "false") {
    await firstDayToggle.click();
  }

  await expect(page.getByRole("button", { name: /add a place/i }).first()).toBeVisible();
}

async function editLastEventName(page: Page, newName: string): Promise<void> {
  const row = page.locator('[id^="event-"]').last();
  const rowId = await row.getAttribute("id");
  await row.hover();
  await row.locator("button").first().click();
  await page.locator(`#${rowId}`).getByRole("textbox").fill(newName);
  await page.keyboard.press("Enter");
}

async function openTripWithLiveSync(page: Page, tripId: string): Promise<void> {
  const liveSyncReady = waitForLiveSyncResponse(page, `/api/trips/${tripId}/events`);
  await Promise.all([page.goto(`/trips/${tripId}`), liveSyncReady]);
  await page.waitForURL(/\/trips\/.+/);
}

When("I open the trip in a second tab", async ({ page, scenario }) => {
  const trip = await scenario.ensureCurrentTrip();
  await openTripWithLiveSync(page, trip.id);
  await openFirstDay(page);

  const secondTabPage = await page.context().newPage();
  await openTripWithLiveSync(secondTabPage, trip.id);
  await openFirstDay(secondTabPage);
  scenario.setValue(SECOND_TAB_PAGE_KEY, secondTabPage);
});

When("in the second tab I edit the event name to {string}", async ({ scenario }, newName: string) => {
  const secondTabPage = scenario.getValue<Page>(SECOND_TAB_PAGE_KEY);
  if (!secondTabPage) throw new Error("No second tab is open for this scenario.");
  await editLastEventName(secondTabPage, newName);
});

Then("the trip page shows {string} without reloading", async ({ page }, name: string) => {
  await expect(page.locator('[id^="event-"]').filter({ hasText: name }).first()).toBeVisible({ timeout: 10_000 });
});

Given("I have a trip with an editor contributor viewing it in their own session", async ({ page, scenario }) => {
  const trip = await scenario.ensureCurrentTrip();
  const contributor = await scenario.seedCollaborator(trip.id, "Live Refresh Contributor", "LR", "editor");

  const { page: contributorPage } = await scenario.openSecondSession(page);
  await scenario.signInAsUser(contributorPage, contributor.username);

  await openTripWithLiveSync(contributorPage, trip.id);
  await expect(contributorPage.getByRole("button", { name: "Budget", exact: true })).toBeVisible();

  scenario.setValue(CONTRIBUTOR_PAGE_KEY, contributorPage);
  scenario.setValue(CONTRIBUTOR_NAME_KEY, contributor.name);
});

When("I demote the contributor to viewer and save", async ({ page, scenario }) => {
  const contributorName = scenario.getValue<string>(CONTRIBUTOR_NAME_KEY);
  if (!contributorName) throw new Error("No contributor is set up for this scenario.");

  await scenario.gotoCurrentTrip(page);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Share trip" })).toBeVisible();

  await page.getByLabel(`Role for ${contributorName}`).click();
  await page.getByRole("option", { name: "Viewer" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Share trip" })).toBeHidden();
});

Then("the contributor's open trip page no longer shows a {string} tab", async ({ scenario }, tabName: string) => {
  const contributorPage = scenario.getValue<Page>(CONTRIBUTOR_PAGE_KEY);
  if (!contributorPage) throw new Error("No contributor page is open for this scenario.");
  await expect(contributorPage.getByRole("button", { name: tabName, exact: true })).toHaveCount(0, {
    timeout: 10_000,
  });
});

Given(
  "I have a trip with a manager contributor who has the sharing dialog open in their own session",
  async ({ page, scenario }) => {
    const trip = await scenario.ensureCurrentTrip();
    const contributor = await scenario.seedCollaborator(trip.id, "Live Refresh Manager", "LM", "manager");

    const { page: contributorPage } = await scenario.openSecondSession(page);
    await scenario.signInAsUser(contributorPage, contributor.username);

    await openTripWithLiveSync(contributorPage, trip.id);
    await contributorPage.getByRole("button", { name: "Share", exact: true }).click();
    await expect(contributorPage.getByRole("heading", { name: "Share trip" })).toBeVisible();

    scenario.setValue(CONTRIBUTOR_PAGE_KEY, contributorPage);
    scenario.setValue(CONTRIBUTOR_NAME_KEY, contributor.name);
  }
);

When("I demote the manager contributor to editor and save", async ({ page, scenario }) => {
  const contributorName = scenario.getValue<string>(CONTRIBUTOR_NAME_KEY);
  if (!contributorName) throw new Error("No contributor is set up for this scenario.");

  await scenario.gotoCurrentTrip(page);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Share trip" })).toBeVisible();

  await page.getByLabel(`Role for ${contributorName}`).click();
  await page.getByRole("option", { name: "Editor" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Share trip" })).toBeHidden();
});

Then("the contributor's open trip page no longer shows the sharing dialog", async ({ scenario }) => {
  const contributorPage = scenario.getValue<Page>(CONTRIBUTOR_PAGE_KEY);
  if (!contributorPage) throw new Error("No contributor page is open for this scenario.");
  await expect(contributorPage.getByRole("heading", { name: "Share trip" })).not.toBeVisible({ timeout: 10_000 });
});

When("I delete the shared trip from its detail page with live sync connected", async ({ page, scenario }) => {
  const trip = await scenario.ensureCurrentTrip();
  await openTripWithLiveSync(page, trip.id);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Delete trip", exact: true }).click();
  const response = waitForApiResponse(page, { method: "DELETE", path: `/api/v1/trips/${trip.id}` });
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  expect((await response).status()).toBe(204);
});

Then("the owner returns to the trips list with no deletion dialog", async ({ page }) => {
  await expect(page).toHaveURL(/\/trips\/?$/, { timeout: 15_000 });
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});
Then("the contributor's open trip page redirects to the trips list with a deletion notice", async ({ scenario }) => {
  const contributorPage = scenario.getValue<Page>(CONTRIBUTOR_PAGE_KEY);
  if (!contributorPage) throw new Error("No contributor page is open for this scenario.");
  await contributorPage.waitForURL(/\/trips\/?$/, { timeout: 15_000 });
  await expect(contributorPage.getByText("This trip was deleted.")).toBeVisible();
});

After(async ({ scenario }) => {
  const secondTabPage = scenario.getValue<Page>(SECOND_TAB_PAGE_KEY);
  if (secondTabPage) {
    await secondTabPage.close();
    scenario.clearValue(SECOND_TAB_PAGE_KEY);
  }

  const contributorPage = scenario.getValue<Page>(CONTRIBUTOR_PAGE_KEY);
  if (contributorPage) {
    await contributorPage.context().close();
    scenario.clearValue(CONTRIBUTOR_PAGE_KEY);
  }
});

Given("I have a trip checklist with one unchecked live item", async ({ page, scenario }) => {
  await scenario.ensureCurrentTrip("threeDayTrip", {
    checklists: [
      {
        dayNumber: 1,
        position: 0,
        title: "Live API checklist",
        items: [{ text: "Live passport", position: 0, isChecked: false }],
      },
    ],
  });
  await scenario.signIn(page);
});
When("in the second tab I check the live checklist item", async ({ page, scenario }) => {
  const secondTabPage = scenario.getValue<Page>(SECOND_TAB_PAGE_KEY);
  if (!secondTabPage) throw new Error("No second tab is open.");
  scenario.setValue("checklistLiveDocumentOrigin", await page.evaluate(() => performance.timeOrigin));
  const checklist = secondTabPage.locator('[id^="checklist-"]').filter({ hasText: "Live API checklist" });
  await checklist.locator("button[aria-expanded]").click();
  const itemId = await checklist.locator("[data-checklist-item-id]").getAttribute("data-checklist-item-id");
  if (!itemId) throw new Error("Live checklist item missing.");
  const pending = waitForApiResponse(secondTabPage, { method: "PATCH", path: `/api/v1/checklist-items/${itemId}` });
  await checklist.getByTitle("Check item").click();
  await pending;
});
Then("the first tab shows checklist completion without reloading", async ({ page, scenario }) => {
  const checklist = page.locator('[id^="checklist-"]').filter({ hasText: "Live API checklist" });
  await expect(checklist.getByLabel("Complete")).toBeVisible({ timeout: 10000 });
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(
    scenario.getValue<number>("checklistLiveDocumentOrigin")
  );
});
