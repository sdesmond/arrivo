import { expect, type Page, type Request, type Response } from "@playwright/test";
import type { DayRouteSummary } from "../../src/data/types";
import { formatDistance } from "../../src/lib/utils";

export const DAY_ROUTE_SUMMARY_URL = "**/api/v1/trips/*/routing/day-summary";

export function isDayRouteSummaryRequest(request: Request): boolean {
  return (
    request.method() === "POST" &&
    /\/api\/v1\/trips\/[^/]+\/routing\/day-summary$/.test(new URL(request.url()).pathname)
  );
}

export async function expectRenderedDayRouteSummary(page: Page, response: Response): Promise<void> {
  expect(response.status()).toBe(200);
  const summary: DayRouteSummary = await response.json();
  const strip = page.getByTestId("day-route-strip");
  switch (summary.status) {
    case "ready": {
      const minutes = Math.round(summary.totalDurationSeconds / 60);
      const hours = Math.floor(minutes / 60);
      const duration = hours > 0 ? `${hours} hr ${minutes % 60} min` : `${minutes} min`;
      await expect(strip).toContainText(`${formatDistance(summary.totalDistanceMeters)} · ${duration}`);
      return;
    }
    case "unavailable":
      await expect(strip.getByText("Route unavailable", { exact: true })).toBeVisible();
      return;
    default:
      throw new Error("Expected a resolved day route summary.");
  }
}
