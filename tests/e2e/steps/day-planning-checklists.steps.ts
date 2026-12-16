import { expect, type Locator, type Page } from "@playwright/test";
import { waitForApiResponse } from "../api-response";
import { openFirstDay, TIMELINE_ITEMS } from "../day-planning-support";
import { When, Then } from "../fixtures";
import { reloadPage } from "../page-reload";

function getLatestChecklist(page: Page) {
  return page.locator('[id^="checklist-"]').last();
}

async function getChecklistId(checklist: Locator): Promise<string> {
  const elementId = await checklist.getAttribute("id");
  if (!elementId) throw new Error("Checklist id is missing.");
  return elementId.replace(/^checklist-/, "");
}

When("I add a checklist with item {string}", async ({ page }, itemContent: string) => {
  await page
    .getByRole("button", { name: /add a place/i })
    .first()
    .click();
  await page.getByTitle("Add checklist").click();
  await page.getByPlaceholder("Add an item…").fill(itemContent);
  await page.keyboard.press("Enter");
  // The draft placeholder also matches `[id^="checklist-"]`, so wait for the item's own
  // content to render — proof the server-confirmed checklist replaced the draft.
  await expect(getLatestChecklist(page).getByText(itemContent)).toBeVisible({ timeout: 10_000 });
});

Then("the checklist should be visible on the timeline", async ({ page }) => {
  await expect(getLatestChecklist(page)).toBeVisible();
});

When("I check all items in the checklist", async ({ page }) => {
  const checklist = getLatestChecklist(page);
  // The first <button> element is the header; the drag handle before it is a span with a button role
  const header = checklist.locator("button").first();
  const isExpanded = await checklist
    .locator('[placeholder="Add an item…"]')
    .isVisible()
    .catch(() => false);
  if (!isExpanded) {
    await header.click();
  }
  const uncheckedButtons = checklist.getByRole("button", { name: "Check item" });
  const uncheckedCount = await uncheckedButtons.count();
  for (let checkedCount = 1; checkedCount <= uncheckedCount; checkedCount += 1) {
    const itemRow = uncheckedButtons.first().locator("..");
    const itemId = await itemRow.getAttribute("data-checklist-item-id");
    if (!itemId) throw new Error("Checklist item id is missing.");
    const response = waitForApiResponse(page, { method: "PATCH", path: `/api/v1/checklist-items/${itemId}` });
    await uncheckedButtons.first().click();
    await response;
    if (checkedCount === uncheckedCount) {
      // The last check completes the checklist, which auto-collapses 600ms later and unmounts the
      // item rows, so a row count can miss that window under load. The header badge persists.
      await expect(checklist.getByLabel("Complete")).toBeVisible({ timeout: 10_000 });
    } else {
      await expect(checklist.getByRole("button", { name: "Uncheck item" })).toHaveCount(checkedCount, {
        timeout: 10_000,
      });
    }
  }
});

Then("the checklist should show the completion badge", async ({ page }) => {
  await expect(getLatestChecklist(page).getByLabel("Complete")).toBeVisible({ timeout: 10_000 });
});

When("I collapse the checklist", async ({ page }) => {
  const checklist = getLatestChecklist(page);
  const addInput = checklist.locator('[placeholder="Add an item…"]');
  if (await checklist.getByLabel("Complete").isVisible()) {
    // Completing a checklist auto-collapses it 600ms later (checklist-item.tsx). A header click
    // inside that window races the timer and can toggle it back open, so wait for the collapse.
    await expect(addInput).toBeHidden();
    return;
  }
  const isExpanded = await addInput.isVisible().catch(() => false);
  if (isExpanded) {
    await checklist.locator("button").first().click();
  }
});

Then("the checklist should be collapsed", async ({ page }) => {
  await expect(getLatestChecklist(page).locator('[placeholder="Add an item…"]')).not.toBeVisible();
});

When("I delete the checklist", async ({ page }) => {
  const checklist = getLatestChecklist(page);
  const checklistId = await getChecklistId(checklist);
  await checklist.hover();
  const response = waitForApiResponse(page, { method: "DELETE", path: `/api/v1/checklists/${checklistId}` });
  await checklist.getByTitle("Delete checklist").click();
  await response;
});

Then("the checklist stays deleted after reload", async ({ page }) => {
  await reloadPage(page);
  await openFirstDay(page);
  await expect(page.locator('[id^="checklist-"]')).toHaveCount(0);
});

When("I rename the checklist to {string}", async ({ page }, title: string) => {
  const checklist = getLatestChecklist(page);
  const checklistId = await getChecklistId(checklist);
  const response = waitForApiResponse(page, { method: "PATCH", path: `/api/v1/checklists/${checklistId}` });
  await checklist.getByRole("button", { name: "Add title..." }).click();
  await checklist.getByLabel("Checklist title").fill(title);
  await page.keyboard.press("Enter");
  await response;
});

Then("the checklist shows the title {string} while its save is still in flight", async ({ page }, title: string) => {
  const checklist = getLatestChecklist(page);
  const checklistId = await getChecklistId(checklist);
  const endpoint = `**/api/v1/checklists/${checklistId}`;
  let releaseSave!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseSave = resolve;
  });
  let saveStarted = false;
  await page.route(endpoint, async (route) => {
    saveStarted = true;
    await gate;
    await route.continue();
  });
  const response = waitForApiResponse(page, { method: "PATCH", path: `/api/v1/checklists/${checklistId}` });
  try {
    await checklist.getByRole("button", { name: "Add title..." }).click();
    await checklist.getByLabel("Checklist title").fill(title);
    await page.keyboard.press("Enter");
    await expect.poll(() => saveStarted).toBe(true);
    await expect(checklist.getByText(title, { exact: true })).toBeVisible();
  } finally {
    releaseSave();
    await response;
    await page.unroute(endpoint);
  }
  await reloadPage(page);
  await openFirstDay(page);
  await expect(getLatestChecklist(page).getByText(title, { exact: true }).first()).toBeVisible();
});

When("I clear the checklist title {string}", async ({ page }, title: string) => {
  const checklist = getLatestChecklist(page);
  const checklistId = await getChecklistId(checklist);
  // The reload collapsed the checklist; its title editor lives in the expanded body.
  if (!(await checklist.getByPlaceholder("Add an item…").isVisible())) {
    await checklist.locator("button[aria-expanded]").click();
  }
  const response = waitForApiResponse(page, { method: "PATCH", path: `/api/v1/checklists/${checklistId}` });
  await checklist.getByRole("button", { name: title, exact: true }).click();
  await checklist.getByLabel("Checklist title").fill("");
  await page.keyboard.press("Enter");
  await response;
});

Then("the checklist title {string} persists after reload", async ({ page }, title: string) => {
  await reloadPage(page);
  await openFirstDay(page);
  await expect(getLatestChecklist(page).getByText(title, { exact: true }).first()).toBeVisible();
});

Then("the checklist has no title after reload", async ({ page }) => {
  await reloadPage(page);
  await openFirstDay(page);
  await expect(page.locator('[id^="checklist-"]')).toHaveCount(1);
  await expect(getLatestChecklist(page).getByText("Checklist · item")).toBeVisible();
  await expect(getLatestChecklist(page).getByText("Packing", { exact: true })).toHaveCount(0);
});

When("checklist creation fails once for the draft {string}", async ({ page }, content: string) => {
  await page.route(
    "**/api/v1/trips/*/checklists",
    async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "server_error", message: "Checklist create failed" } }),
      });
    },
    { times: 1 }
  );
  await page
    .getByRole("button", { name: /add a place/i })
    .first()
    .click();
  await page.getByTitle("Add checklist").click();
  await page.getByPlaceholder("Add an item…").fill(content);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Checklist create failed", { exact: true })).toBeVisible();
  await expect(page.getByPlaceholder("Add an item…")).toHaveValue(content);
});

Then("retrying the draft creates exactly one checklist that persists after reload", async ({ page }) => {
  const tripId = new URL(page.url()).pathname.match(/\/trips\/([^/]+)/)?.[1];
  if (!tripId) throw new Error("Trip id is missing from the page URL.");
  const response = waitForApiResponse(page, { method: "POST", path: `/api/v1/trips/${tripId}/checklists` });
  await page.getByPlaceholder("Add an item…").press("Enter");
  await response;
  await expect(page.locator('[id^="checklist-"]')).toHaveCount(1);
  await expect(getLatestChecklist(page).getByText("Retry checklist")).toBeVisible();
  await reloadPage(page);
  await openFirstDay(page);
  await expect(page.locator('[id^="checklist-"]')).toHaveCount(1);
});

Then("one expanded checklist sits in the timeline and the order persists after reload", async ({ page }) => {
  await expect(page.locator('[id^="checklist-"]')).toHaveCount(1);
  await expect(getLatestChecklist(page).getByPlaceholder("Add an item…")).toBeVisible();
  const before = await page.locator(TIMELINE_ITEMS).evaluateAll((nodes) => nodes.map((node) => node.id));
  expect(before.filter((id) => id.startsWith("checklist-"))).toHaveLength(1);
  await reloadPage(page);
  await openFirstDay(page);
  await expect(page.locator('[id^="checklist-"]')).toHaveCount(1);
  const after = await page.locator(TIMELINE_ITEMS).evaluateAll((nodes) => nodes.map((node) => node.id));
  expect(after).toEqual(before);
  // The only "Add a place" gap appends, so each saved item lands after the previous one.
  expect(after.map((id) => id.split("-")[0])).toEqual(["note", "event", "checklist"]);
});

Then("the checklist should not be visible on the timeline", async ({ page }) => {
  await expect(page.locator('[id^="checklist-"]')).toHaveCount(0);
});

Then("exactly one checklist with item {string} persists after reload", async ({ page }, itemContent: string) => {
  await reloadPage(page);
  await openFirstDay(page);
  // A reloaded checklist renders collapsed, so expand it to see its item.
  await expect(page.locator('[id^="checklist-"]')).toHaveCount(1);
  const checklist = getLatestChecklist(page);
  await checklist.locator("button[aria-expanded]").click();
  await expect(checklist.getByText(itemContent)).toBeVisible();
});

Then("checklist completion persists after reload", async ({ page }) => {
  await reloadPage(page);
  await openFirstDay(page);
  await expect(getLatestChecklist(page).getByLabel("Complete")).toBeVisible();
});

When("I add a second checklist item {string}", async ({ page }, content: string) => {
  const checklist = getLatestChecklist(page);
  const checklistId = await getChecklistId(checklist);
  const response = waitForApiResponse(page, { method: "POST", path: `/api/v1/checklists/${checklistId}/items` });
  await checklist.getByPlaceholder("Add an item…").fill(content);
  await page.keyboard.press("Enter");
  await response;
  await expect(checklist.getByText(content, { exact: true })).toBeVisible();
});

Then("rapid checklist toggles stay visible and persist in FIFO order", async ({ page }) => {
  const row = page.locator("[data-checklist-item-id]").filter({ hasText: "Rapid toggle" });
  const itemId = await row.getAttribute("data-checklist-item-id");
  const writes: boolean[] = [];
  let completed = 0;
  let inFlight = 0;
  let peakInFlight = 0;
  let releaseWrite!: () => void;
  const writeGate = new Promise<void>((resolve) => {
    releaseWrite = resolve;
  });
  let releaseRefresh!: () => void;
  const refreshGate = new Promise<void>((resolve) => {
    releaseRefresh = resolve;
  });
  let refreshStarted = false;
  const endpoint = `**/api/v1/checklist-items/${itemId}`;
  await page.route(endpoint, async (route) => {
    inFlight += 1;
    peakInFlight = Math.max(peakInFlight, inFlight);
    writes.push(route.request().postDataJSON().isChecked as boolean);
    if (writes.length === 1) await writeGate;
    const response = await route.fetch();
    inFlight -= 1;
    await route.fulfill({ response });
    completed += 1;
  });
  const routePath = `**${new URL(page.url()).pathname}*`;
  await page.route(routePath, async (route) => {
    if (route.request().headers()["rsc"] === "1") {
      refreshStarted = true;
      await refreshGate;
    }
    await route.continue();
  });
  try {
    await row.getByRole("button", { name: "Check item", exact: true }).click();
    await expect(row.getByRole("button", { name: "Uncheck item", exact: true })).toBeVisible();
    await row.getByRole("button", { name: "Uncheck item", exact: true }).click();
    await expect(row.getByRole("button", { name: "Check item", exact: true })).toBeVisible();
    await row.getByRole("button", { name: "Check item", exact: true }).click();
    await expect(row.getByRole("button", { name: "Uncheck item", exact: true })).toBeVisible();
    await expect.poll(() => writes.length).toBe(1);
    releaseWrite();
    await expect.poll(() => refreshStarted).toBe(true);
    expect(writes).toEqual([true]);
    await expect(row.getByRole("button", { name: "Uncheck item", exact: true })).toBeVisible();
    releaseRefresh();
    await expect.poll(() => completed).toBe(3);
    expect(writes).toEqual([true, false, true]);
    expect(peakInFlight).toBe(1);
  } finally {
    releaseWrite();
    releaseRefresh();
    await page.unroute(endpoint);
    await page.unroute(routePath);
  }
  await reloadPage(page);
  await openFirstDay(page);
  await getLatestChecklist(page).locator("button[aria-expanded]").click();
  await expect(row.getByRole("button", { name: "Uncheck item", exact: true })).toBeVisible();
});

Then("another checklist item can save while the first write is blocked", async ({ page }) => {
  const first = page.locator("[data-checklist-item-id]").filter({ hasText: "Independent first" });
  const second = page.locator("[data-checklist-item-id]").filter({ hasText: "Independent second" });
  const firstId = await first.getAttribute("data-checklist-item-id");
  const secondId = await second.getAttribute("data-checklist-item-id");
  let releaseFirst!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  let firstStarted = false;
  await page.route(`**/api/v1/checklist-items/${firstId}`, async (route) => {
    firstStarted = true;
    await gate;
    await route.continue();
  });
  const firstResponse = waitForApiResponse(page, { method: "PATCH", path: `/api/v1/checklist-items/${firstId}` });
  try {
    await first.getByRole("button", { name: "Check item", exact: true }).click();
    await expect.poll(() => firstStarted).toBe(true);
    const secondResponse = waitForApiResponse(page, { method: "PATCH", path: `/api/v1/checklist-items/${secondId}` });
    await second.getByRole("button", { name: "Check item", exact: true }).click();
    await secondResponse;
  } finally {
    releaseFirst();
    await firstResponse;
    await page.unroute(`**/api/v1/checklist-items/${firstId}`);
  }
});

Then("a failed checklist toggle rolls back and the next click persists", async ({ page }) => {
  const row = page.locator("[data-checklist-item-id]").filter({ hasText: "Recover toggle" });
  const itemId = await row.getAttribute("data-checklist-item-id");
  const endpoint = `**/api/v1/checklist-items/${itemId}`;
  await page.route(
    endpoint,
    async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "server_error", message: "Checklist write failed" },
        }),
      });
    },
    { times: 1 }
  );
  await row.getByRole("button", { name: "Check item", exact: true }).click();
  await expect(page.getByText("Checklist write failed", { exact: true })).toBeVisible();
  await expect(row.getByRole("button", { name: "Check item", exact: true })).toBeVisible();
  const response = waitForApiResponse(page, { method: "PATCH", path: `/api/v1/checklist-items/${itemId}` });
  await row.getByRole("button", { name: "Check item", exact: true }).click();
  await response;
  await reloadPage(page);
  await openFirstDay(page);
  await getLatestChecklist(page).locator("button[aria-expanded]").click();
  await expect(row.getByRole("button", { name: "Uncheck item", exact: true })).toBeVisible();
});

function checklistItemRow(page: Page, content: string): Locator {
  return page.locator("[data-checklist-item-id]").filter({ has: page.getByText(content, { exact: true }) });
}

async function checklistItemId(page: Page, content: string): Promise<string> {
  const itemId = await checklistItemRow(page, content).getAttribute("data-checklist-item-id");
  if (!itemId) throw new Error(`Checklist item "${content}" has no id.`);
  return itemId;
}

async function reloadAndOpenLatestChecklist(page: Page): Promise<Locator> {
  await reloadPage(page);
  await openFirstDay(page);
  const checklist = getLatestChecklist(page);
  if (!(await checklist.getByPlaceholder("Add an item…").isVisible()))
    await checklist.locator("button[aria-expanded]").click();
  await expect(checklist.getByPlaceholder("Add an item…")).toBeVisible();
  return checklist;
}

When("I edit the checklist item {string} to {string}", async ({ page }, current: string, next: string) => {
  const row = checklistItemRow(page, current);
  const itemId = await checklistItemId(page, current);
  const response = waitForApiResponse(page, { method: "PATCH", path: `/api/v1/checklist-items/${itemId}` });
  await row.getByRole("button", { name: current, exact: true }).click();
  await page.getByLabel("Checklist item content").fill(next);
  await page.keyboard.press("Enter");
  await response;
  await expect(checklistItemRow(page, next)).toBeVisible();
});

When("I check the checklist item {string}", async ({ page }, content: string) => {
  const itemId = await checklistItemId(page, content);
  const response = waitForApiResponse(page, { method: "PATCH", path: `/api/v1/checklist-items/${itemId}` });
  await checklistItemRow(page, content).getByRole("button", { name: "Check item", exact: true }).click();
  await response;
  await expect(
    checklistItemRow(page, content).getByRole("button", { name: "Uncheck item", exact: true })
  ).toBeVisible();
});

When("I uncheck the checklist item {string}", async ({ page }, content: string) => {
  const itemId = await checklistItemId(page, content);
  const response = waitForApiResponse(page, { method: "PATCH", path: `/api/v1/checklist-items/${itemId}` });
  await checklistItemRow(page, content).getByRole("button", { name: "Uncheck item", exact: true }).click();
  await response;
  await expect(checklistItemRow(page, content).getByRole("button", { name: "Check item", exact: true })).toBeVisible();
});

When("I delete the checklist item {string}", async ({ page }, content: string) => {
  const row = checklistItemRow(page, content);
  const itemId = await checklistItemId(page, content);
  const response = waitForApiResponse(page, { method: "DELETE", path: `/api/v1/checklist-items/${itemId}` });
  await row.hover();
  await row.getByTitle("Delete item").click();
  await response;
  await expect(checklistItemRow(page, content)).toHaveCount(0);
});

Then("the checklist items read {string} in order after reload", async ({ page }, expected: string) => {
  const checklist = await reloadAndOpenLatestChecklist(page);
  const rows = checklist.locator("[data-checklist-item-id]");
  await expect(rows).toHaveCount(expected.split(", ").length);
  expect(await rows.evaluateAll((elements) => elements.map((element) => element.textContent?.trim()))).toEqual(
    expected.split(", ")
  );
});

Then("the checklist item {string} is {word} after reload", async ({ page }, content: string, state: string) => {
  await reloadAndOpenLatestChecklist(page);
  const label = state === "checked" ? "Uncheck item" : "Check item";
  await expect(checklistItemRow(page, content).getByRole("button", { name: label, exact: true })).toBeVisible();
});

Then("overlapping checklist item writes settle in intent order despite slow requests", async ({ page }) => {
  const names = { alpha: "Alpha", bravo: "Bravo", charlie: "Charlie" };
  const alphaId = await checklistItemId(page, names.alpha);
  const bravoId = await checklistItemId(page, names.bravo);
  const charlieId = await checklistItemId(page, names.charlie);
  const labels = new Map([
    [alphaId, "alpha"],
    [bravoId, "bravo"],
    [charlieId, "charlie"],
  ]);
  const log: string[] = [];
  let releaseAlpha!: () => void;
  let releaseBravo!: () => void;
  const alphaGate = new Promise<void>((resolve) => {
    releaseAlpha = resolve;
  });
  const bravoGate = new Promise<void>((resolve) => {
    releaseBravo = resolve;
  });
  let alphaHeld = false;
  let bravoHeld = false;
  const endpoint = "**/api/v1/checklist-items/*";
  await page.route(endpoint, async (route) => {
    const request = route.request();
    const label = labels.get(new URL(request.url()).pathname.split("/").pop() ?? "");
    const body = request.method() === "PATCH" ? JSON.stringify(request.postDataJSON()) : "";
    log.push(`${request.method()} ${label} ${body}`.trim());
    if (request.method() === "PATCH" && label === "alpha" && !alphaHeld) {
      alphaHeld = true;
      await alphaGate;
    }
    if (request.method() === "PATCH" && label === "bravo" && !bravoHeld) {
      bravoHeld = true;
      await bravoGate;
    }
    await route.continue();
  });
  try {
    // Alpha: a held check, then a queued edit. The UI shows both at once.
    await checklistItemRow(page, names.alpha).getByRole("button", { name: "Check item", exact: true }).click();
    await expect.poll(() => alphaHeld).toBe(true);
    await checklistItemRow(page, names.alpha).getByRole("button", { name: names.alpha, exact: true }).click();
    await page.getByLabel("Checklist item content").fill("Alpha edited");
    await page.keyboard.press("Enter");
    const alphaRow = checklistItemRow(page, "Alpha edited");
    await expect(alphaRow.getByRole("button", { name: "Uncheck item", exact: true })).toBeVisible();
    expect(log.filter((entry) => entry.includes(" alpha"))).toEqual(['PATCH alpha {"isChecked":true}']);
    // Bravo: a held edit, then a delete that must wait for it.
    await checklistItemRow(page, names.bravo).getByRole("button", { name: names.bravo, exact: true }).click();
    await page.getByLabel("Checklist item content").fill("Bravo edited");
    await page.keyboard.press("Enter");
    await expect.poll(() => bravoHeld).toBe(true);
    const bravoRow = checklistItemRow(page, "Bravo edited");
    await bravoRow.hover();
    await bravoRow.getByTitle("Delete item").click();
    await expect(checklistItemRow(page, "Bravo edited")).toHaveCount(0);
    expect(log.some((entry) => entry.startsWith("DELETE bravo"))).toBe(false);
    // Charlie is independent: it saves while alpha and bravo are both blocked.
    const charlieEdit = waitForApiResponse(page, { method: "PATCH", path: `/api/v1/checklist-items/${charlieId}` });
    await checklistItemRow(page, names.charlie).getByRole("button", { name: names.charlie, exact: true }).click();
    await page.getByLabel("Checklist item content").fill("Charlie edited");
    await page.keyboard.press("Enter");
    await charlieEdit;
    const bravoDelete = waitForApiResponse(page, { method: "DELETE", path: `/api/v1/checklist-items/${bravoId}` });
    releaseBravo();
    await bravoDelete;
    const alphaCheck = waitForApiResponse(page, { method: "PATCH", path: `/api/v1/checklist-items/${alphaId}` });
    const alphaEdit = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        new URL(response.url()).pathname === `/api/v1/checklist-items/${alphaId}` &&
        response.request().postDataJSON().content === "Alpha edited"
    );
    releaseAlpha();
    await alphaCheck;
    expect((await alphaEdit).ok()).toBe(true);
    await expect.poll(() => log.filter((entry) => entry.includes(" alpha")).length).toBe(2);
  } finally {
    releaseAlpha();
    releaseBravo();
    await page.unroute(endpoint);
  }
  expect(log.filter((entry) => entry.includes(" alpha"))).toEqual([
    'PATCH alpha {"isChecked":true}',
    'PATCH alpha {"content":"Alpha edited"}',
  ]);
  expect(log.filter((entry) => entry.includes(" bravo"))).toEqual([
    'PATCH bravo {"content":"Bravo edited"}',
    "DELETE bravo",
  ]);
  const checklist = await reloadAndOpenLatestChecklist(page);
  const rows = checklist.locator("[data-checklist-item-id]");
  expect(await rows.evaluateAll((elements) => elements.map((element) => element.textContent?.trim()))).toEqual([
    "Alpha edited",
    "Charlie edited",
  ]);
  await expect(
    checklistItemRow(page, "Alpha edited").getByRole("button", { name: "Uncheck item", exact: true })
  ).toBeVisible();
  await expect(
    checklistItemRow(page, "Charlie edited").getByRole("button", { name: "Check item", exact: true })
  ).toBeVisible();
});

Then("a failed checklist item edit and delete roll back and their retries persist", async ({ page }) => {
  const itemId = await checklistItemId(page, "Recover item");
  const endpoint = `**/api/v1/checklist-items/${itemId}`;
  const failure = {
    status: 500,
    contentType: "application/json",
    body: JSON.stringify({ error: { code: "server_error", message: "Checklist item write failed" } }),
  };
  await page.route(endpoint, (route) => route.fulfill(failure), { times: 1 });
  await checklistItemRow(page, "Recover item").getByRole("button", { name: "Recover item", exact: true }).click();
  await page.getByLabel("Checklist item content").fill("Recovered item");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Checklist item write failed", { exact: true })).toBeVisible();
  await expect(checklistItemRow(page, "Recover item")).toBeVisible();
  await expect(checklistItemRow(page, "Recovered item")).toHaveCount(0);
  const retry = waitForApiResponse(page, { method: "PATCH", path: `/api/v1/checklist-items/${itemId}` });
  await checklistItemRow(page, "Recover item").getByRole("button", { name: "Recover item", exact: true }).click();
  await page.getByLabel("Checklist item content").fill("Recovered item");
  await page.keyboard.press("Enter");
  await retry;
  await expect(checklistItemRow(page, "Recovered item")).toBeVisible();
  await page.route(endpoint, (route) => route.fulfill(failure), { times: 1 });
  const failedRow = checklistItemRow(page, "Recovered item");
  await failedRow.hover();
  await failedRow.getByTitle("Delete item").click();
  await expect(checklistItemRow(page, "Recovered item")).toBeVisible();
  const deleted = waitForApiResponse(page, { method: "DELETE", path: `/api/v1/checklist-items/${itemId}` });
  await failedRow.hover();
  await failedRow.getByTitle("Delete item").click();
  await deleted;
  const checklist = await reloadAndOpenLatestChecklist(page);
  expect(
    await checklist
      .locator("[data-checklist-item-id]")
      .evaluateAll((elements) => elements.map((element) => element.textContent?.trim()))
  ).toEqual(["Keep item"]);
});
