import { expect, type Locator, type Page } from "@playwright/test";
import { Given, Then, When } from "../fixtures";
import { waitForApiResponse } from "../api-response";
import { eq } from "drizzle-orm";
import { trips } from "../../../src/db/schema";
import { withE2EDb } from "../e2e-db";
import { reloadPage } from "../page-reload";

const STUB_PHOTOGRAPHER_NAME = "Stub Photographer 1";
const STUB_PHOTOGRAPHER_URL = "https://unsplash.com/@stub-photographer-1";
const COVER_UPLOAD_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0Q0AAAAASUVORK5CYII=",
  "base64"
);

async function applyFirstStubCoverPhoto(page: Page): Promise<void> {
  const editCoverItem = page.getByRole("menuitem", { name: "Edit Cover" });
  await openCoverOptionsMenu(page);
  await expect(editCoverItem).toBeVisible({ timeout: 5000 });
  await editCoverItem.click();
  const pickerDialog = page.getByRole("dialog");
  const stubPhotoButton = pickerDialog.locator('button[title="Stub Photographer 1"]');
  const searchInput = pickerDialog.getByRole("combobox", { name: "Search location for photos" });
  await expect(pickerDialog).toBeVisible();
  await pickerDialog.getByRole("tab", { name: "Search" }).click();
  await searchInput.fill("Paris");
  await expect(page.getByText("Paris, France")).toBeVisible({ timeout: 10_000 });
  const searched = waitForApiResponse(page, { method: "GET", path: "/api/v1/cover-images" });
  await page.getByText("Paris, France").click();
  await searched;
  await expect(stubPhotoButton).toBeVisible({ timeout: 15_000 });
  const saved = waitForApiResponse(page, { method: "PUT", path: "/api/v1" + new URL(page.url()).pathname + "/cover" });
  await stubPhotoButton.click();
  await saved;
  await expect(pickerDialog).not.toBeVisible();
}

async function expectImageRendered(image: Locator): Promise<void> {
  await expect
    .poll(
      () =>
        image.evaluate(
          (element) => element instanceof HTMLImageElement && element.complete && element.naturalWidth > 0
        ),
      { timeout: 10_000 }
    )
    .toBe(true);
}

async function openCoverOptionsMenu(page: Page): Promise<void> {
  const editCoverItem = page.getByRole("menuitem", { name: "Edit Cover" });

  const trigger = page.getByTitle("Cover options");
  // A click on the server-rendered trigger before hydration, or while the last menu is still closing, opens nothing.
  await expect(async () => {
    await expect(trigger).toBeEnabled({ timeout: 1_000 });
    if (!(await editCoverItem.isVisible())) await trigger.click();
    await expect(editCoverItem).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

Given("I have an existing trip with a photo destination", async ({ page, scenario }) => {
  await scenario.signIn(page);
  await scenario.ensureCurrentTrip("threeDayTrip", {
    trip: {
      destinationName: "Paris, France",
      destinationCountry: "France",
      destinationCountryCode: "FR",
    },
  });
  await scenario.gotoCurrentTrip(page);
});

Given("I already selected the first stub cover photo", async ({ page }) => {
  await applyFirstStubCoverPhoto(page);
});

When("I open the cover options menu", async ({ page }) => {
  await openCoverOptionsMenu(page);
});

When("I choose the first stub cover photo", async ({ page }) => {
  await applyFirstStubCoverPhoto(page);
});

When("I open the cover attribution dialog", async ({ page }) => {
  await page.getByRole("menuitem", { name: "Info" }).click();
});

Then("the cover attribution dialog shows the stub photographer", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: STUB_PHOTOGRAPHER_NAME })).toBeVisible();
  await expect(dialog.getByRole("link", { name: "View on Unsplash" })).toHaveAttribute("href", STUB_PHOTOGRAPHER_URL);
});

When("I remove the current cover photo", async ({ page }) => {
  const tripPath = new URL(page.url()).pathname;
  const saved = waitForApiResponse(page, { method: "DELETE", path: "/api/v1" + tripPath + "/cover" });
  // The mutation re-enables the trigger when the DELETE answers, but its router refresh commits later and
  // closes a menu reopened in between; wait for that refresh so the next step opens a settled menu.
  const refreshed = page.waitForResponse(
    (response) => new URL(response.url()).pathname === tripPath && response.request().headers().rsc === "1",
    { timeout: 15_000 }
  );
  await page.getByRole("menuitem", { name: "Remove Cover" }).click();
  await saved;
  await refreshed;
});

Then("the cover options menu hides remove and info actions", async ({ page }) => {
  // Reopen and assert together, so a late re-render that closes the menu is retried rather than failed.
  await expect(async () => {
    await openCoverOptionsMenu(page);
    await expect(page.getByRole("menuitem", { name: "Edit Cover" })).toBeVisible({ timeout: 1_000 });
    await expect(page.getByRole("menuitem", { name: "Remove Cover" })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: "Info" })).toHaveCount(0);
  }).toPass({ timeout: 15_000 });
});

When("I open the cover picker from the cover options menu", async ({ page }) => {
  await openCoverOptionsMenu(page);
  await page.getByRole("menuitem", { name: "Edit Cover" }).click();
});

When("I select the Paris map from the cover search", async ({ page }) => {
  const pickerDialog = page.getByRole("dialog");
  await pickerDialog.getByRole("tab", { name: "Search" }).click();

  const searched = waitForApiResponse(page, { method: "GET", path: "/api/v1/locations/search" });
  await pickerDialog.getByRole("combobox", { name: "Search location for photos" }).fill("Paris");
  const searchParams = new URL((await searched).url()).searchParams;
  expect(searchParams.get("query")).toBe("Paris");
  expect(searchParams.get("mode")).toBe("destination");
  expect(searchParams.get("sessionToken")).toBeTruthy();

  const retrieved = waitForApiResponse(page, { method: "GET", path: "/api/v1/locations/retrieve" });
  await pickerDialog.getByRole("option", { name: "Paris, France", exact: true }).click();
  const retrieveParams = new URL((await retrieved).url()).searchParams;
  expect(retrieveParams.get("mapboxId")).toBe("stub-paris-id");
  expect(retrieveParams.get("sessionToken")).toBe(searchParams.get("sessionToken"));

  const saved = waitForApiResponse(page, {
    method: "PUT",
    path: "/api/v1" + new URL(page.url()).pathname + "/cover",
  });
  await pickerDialog.getByRole("button", { name: "Map view of Paris, France" }).click();
  await saved;
  await expect(pickerDialog).not.toBeVisible();
});

Then("the Paris map cover persists after reload", async ({ page }) => {
  await reloadPage(page);
  const coverImage = page.locator('img[role="presentation"]').first();
  await expect(coverImage).toHaveAttribute("src", /^\/api\/v1\/maps\/static\?/);
  const coverUrl = new URL((await coverImage.getAttribute("src"))!, page.url());
  expect(coverUrl.searchParams.get("lng")).toBe("2.3488");
  expect(coverUrl.searchParams.get("lat")).toBe("48.8534");
  await expectImageRendered(coverImage);
});

When("I reload the trip detail page", async ({ page }) => {
  await reloadPage(page);
});

When("I upload a new cover image from the picker", async ({ page }) => {
  const pickerDialog = page.getByRole("dialog");
  await expect(pickerDialog).toBeVisible();
  await pickerDialog.getByRole("tab", { name: "Upload" }).click();
  // Arm before the gesture: the reload that follows must not abort the in-flight upload.
  const uploaded = waitForApiResponse(page, {
    method: "POST",
    path: "/api/v1" + new URL(page.url()).pathname + "/cover/image",
  });
  await pickerDialog.locator("#cover-upload-input").setInputFiles({
    name: "e2e-cover.png",
    mimeType: "image/png",
    buffer: COVER_UPLOAD_PNG,
  });
  await uploaded;
  await expect(pickerDialog).not.toBeVisible({ timeout: 10000 });
});

When("I try to upload an invalid cover file from the picker", async ({ page }) => {
  const pickerDialog = page.getByRole("dialog");
  await expect(pickerDialog).toBeVisible();
  await pickerDialog.getByRole("tab", { name: "Upload" }).click();
  await pickerDialog.locator("#cover-upload-input").setInputFiles({
    name: "e2e-cover.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from("<svg></svg>"),
  });
});

Then("the cover picker defaults to the Custom tab", async ({ page }) => {
  await expect(page.getByRole("tab", { name: "Custom", selected: true })).toBeVisible();
});

Then("the uploaded cover image persists after reloading the page", async ({ page }) => {
  await reloadPage(page);
  const coverImage = page.locator('img[role="presentation"]').first();
  await expect(coverImage).toHaveAttribute("src", /\/api\/storage\/trip-covers\//);
  await expectImageRendered(coverImage);
  await page.getByTitle("Cover options").click();
  await expect(page.getByRole("menuitem", { name: "Remove Cover" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Info" })).not.toBeVisible();
});

Then("I see the cover upload error {string}", async ({ page }, message: string) => {
  await expect(page.getByText(message)).toBeVisible({ timeout: 10_000 });
});

Then("the cover picker remains open", async ({ page }) => {
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });
});

Then("I see no cover image editing controls", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Cover image")).not.toBeVisible();
  await expect(dialog.getByRole("button", { name: "Edit cover image" })).not.toBeVisible();
  await expect(dialog.getByRole("button", { name: "Remove image" })).not.toBeVisible();
});

Then("the selected stub cover persists after reload", async ({ page, scenario }) => {
  await reloadPage(page);
  // TripCover deliberately does not render data URLs; the offline search stub is still persisted with attribution.
  const [trip] = await withE2EDb((database) =>
    database.select().from(trips).where(eq(trips.id, scenario.currentTrip!.id))
  );
  expect(trip.coverImageUrl).toMatch(/^data:image\/svg\+xml/);
  expect(trip.coverPhotographer).toBe(STUB_PHOTOGRAPHER_NAME);
  expect(trip.coverPhotographerUrl).toBe(STUB_PHOTOGRAPHER_URL);
});
