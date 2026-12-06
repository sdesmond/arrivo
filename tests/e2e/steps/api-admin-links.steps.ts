import { expect, type Page } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { activityEvents } from "../../../src/db/schema";
import { apiClient } from "../anonymous-api";
import { withE2EDb } from "../e2e-db";
import { Then, When } from "../fixtures";
import {
  UNKNOWN_USER_ID,
  USERS_PATH,
  addedAccounts,
  addedUsername,
  jsonHeaders,
  latest,
  otherMember,
  responses,
} from "../api-admin-support";

const LINK_KEY = "0b0f6e0e-3a5d-4c1c-9f6e-0a1b2c3d4e5f";

async function linkTargetId(
  scenario: Parameters<typeof addedUsername>[0] & { currentUser?: { id: string } | null },
  label: string
): Promise<string> {
  switch (label) {
    case "the other member":
      return otherMember(scenario).id;
    case "the added user":
      return (await addedAccounts(addedUsername(scenario)))[0].id;
    case "myself":
      return scenario.currentUser!.id;
    case "an unknown user":
      return UNKNOWN_USER_ID;
    default:
      throw new Error(`Unknown link target ${label}`);
  }
}

async function postLink(page: Page, id: string, suffix: string, extraHeaders: Record<string, string> = {}) {
  responses
    .get(page)!
    .push(
      await (
        await apiClient(page)
      ).post(`${USERS_PATH}/${id}/${suffix}`, { headers: { ...jsonHeaders(page), ...extraHeaders }, data: {} })
    );
}

When("I issue a password reset for {string} through the admin API", async ({ page, scenario }, label: string) =>
  postLink(page, await linkTargetId(scenario, label), "password-reset")
);

When(
  "I issue a password reset for {string} through the admin API with an Idempotency-Key",
  async ({ page, scenario }, label: string) =>
    postLink(page, await linkTargetId(scenario, label), "password-reset", { "idempotency-key": LINK_KEY })
);

When("I regenerate the setup link for {string} through the admin API", async ({ page, scenario }, label: string) =>
  postLink(page, await linkTargetId(scenario, label), "setup-link")
);

When(
  "I regenerate the setup link for {string} through the admin API with an Idempotency-Key",
  async ({ page, scenario }, label: string) =>
    postLink(page, await linkTargetId(scenario, label), "setup-link", { "idempotency-key": LINK_KEY })
);

When("I read the setup-link state of {string} through the admin API", async ({ page, scenario }, label: string) => {
  const id = await linkTargetId(scenario, label);
  responses.get(page)!.push(
    await (
      await apiClient(page)
    ).get(`${USERS_PATH}/${id}/setup-link`, {
      headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin },
    })
  );
});

Then("the admin API answered 200 with a reset link for the other member", async ({ page, scenario }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.userId).toBe(otherMember(scenario).id);
  expect(new URL(body.resetUrl).pathname).toBe("/account-reset/open");
  expect(Date.parse(body.expiresAt)).not.toBeNaN();
});

Then("the admin API answered 200 with a new setup link for the added user", async ({ page, scenario }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.username).toBe(addedUsername(scenario));
  expect(new URL(body.setupUrl).pathname).toBe("/account-setup/open");
});

Then("the admin API answered 200 with setup-link state {string}", async ({ page }, state: string) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect((await response.json()).state).toBe(state);
});

Then("the other member has one password reset event without a token", async ({ scenario }) => {
  const read = () =>
    withE2EDb((database) =>
      database
        .select()
        .from(activityEvents)
        .where(
          and(
            eq(activityEvents.targetId, otherMember(scenario).id),
            eq(activityEvents.type, "password_reset_link_generated")
          )
        )
    );
  // Activity is written after the response, so wait for the row rather than reading once.
  await expect.poll(async () => (await read()).length).toBe(1);
  expect(JSON.stringify(await read())).not.toContain("token=");
});

Then("the admin API issued no password reset for the other member", async ({ scenario }) => {
  const events = await withE2EDb((database) =>
    database
      .select({ id: activityEvents.id })
      .from(activityEvents)
      .where(
        and(
          eq(activityEvents.targetId, otherMember(scenario).id),
          eq(activityEvents.type, "password_reset_link_generated")
        )
      )
  );
  expect(events).toEqual([]);
});
