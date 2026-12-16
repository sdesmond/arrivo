import { expect, type Page } from "@playwright/test";

// Helpers shared by the day-planning step files. This module holds no steps.

export async function openFirstDay(page: Page): Promise<void> {
  const dayToggles = page.locator("button").filter({ hasText: /\d+ stops/ });
  const firstDayToggle = dayToggles.first();

  await expect(firstDayToggle).toBeVisible();

  if ((await firstDayToggle.getAttribute("aria-expanded")) === "false") {
    await firstDayToggle.click();
  }

  await expect(page.getByRole("button", { name: /add a place/i }).first()).toBeVisible();
}

export const TIMELINE_ITEMS = '[id^="note-"], [id^="event-"], [id^="checklist-"]';
