import { expect, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { documents } from "../../../src/db/schema";
import { apiClient } from "../anonymous-api";
import { withE2EDb } from "../e2e-db";
import { Then } from "../fixtures";

/** The scenario trip's only upload, read back from its row so this file needs no upload state. */
async function storedFileUrl(tripId: string): Promise<string> {
  const rows = await withE2EDb((database) =>
    database.select({ url: documents.url }).from(documents).where(eq(documents.tripId, tripId))
  );
  expect(rows).toHaveLength(1);
  return rows[0].url!;
}

async function download(page: Page, url: string, headers: Record<string, string> = {}) {
  return (await apiClient(page)).get(url, { headers });
}

async function storedFileEtag(page: Page, url: string): Promise<string> {
  const etag = (await download(page, url)).headers()["etag"];
  expect(etag).toMatch(/^"[0-9a-f]+-[0-9a-f]+"$/);
  return etag;
}

// No `content-length` is asserted: Next removes it from route-handler responses. `Content-Range` carries the size.
Then("the stored file downloads whole with an ETag and byte-range support", async ({ page, scenario }) => {
  const url = await storedFileUrl(scenario.currentTrip!.id);
  const response = await download(page, url);
  expect(response.status()).toBe(200);
  expect((await response.body()).toString()).toBe("%PDF-1.4 e2e document upload");
  expect(response.headers()).toMatchObject({ etag: await storedFileEtag(page, url), "accept-ranges": "bytes" });
});

Then("a HEAD of the stored file returns the same validators and no body", async ({ page, scenario }) => {
  const url = await storedFileUrl(scenario.currentTrip!.id);
  const etag = await storedFileEtag(page, url);
  const response = await (await apiClient(page)).head(url);
  expect(response.status()).toBe(200);
  expect(response.headers()).toMatchObject({ etag, "accept-ranges": "bytes" });
  expect(await response.body()).toHaveLength(0);
});

Then(
  "a range request for the first {int} bytes of the stored file returns 206 with those bytes",
  async ({ page, scenario }, count: number) => {
    const url = await storedFileUrl(scenario.currentTrip!.id);
    const whole = await (await download(page, url)).body();
    const response = await download(page, url, { range: `bytes=0-${count - 1}` });
    expect(response.status()).toBe(206);
    expect(await response.body()).toEqual(whole.subarray(0, count));
    expect(response.headers()["content-range"]).toBe(`bytes 0-${count - 1}/${whole.length}`);
  }
);

Then("a conditional request with the stored file's ETag returns 304", async ({ page, scenario }) => {
  const url = await storedFileUrl(scenario.currentTrip!.id);
  const etag = await storedFileEtag(page, url);
  const response = await download(page, url, { "if-none-match": etag });
  expect(response.status()).toBe(304);
  expect(response.headers()["etag"]).toBe(etag);
  expect(await response.body()).toHaveLength(0);
});
