import { expect, type Page } from "@playwright/test";
import type { ActivityPage } from "../../../src/data/types";
import { apiClient } from "../anonymous-api";
import { Given, Then, When } from "../fixtures";
import { aheadSeedMinute, seedActivityEvents, seedActor } from "../activity-seed";
import { jsonHeaders, latest, responses } from "../api-admin-support";

const ACTIVITY_PATH = "/api/v1/admin/activity";
const RETENTION_PATH = `${ACTIVITY_PATH}/retention`;
const PAGING_KEY = "api-admin:activity";

interface ActivityHistory {
  filters: { actorId: string; type: string; from: string; to: string };
  username: string;
  targetUsername: string;
  eventIdsNewestFirst: string[];
}

Given("I have a scenario-owned Activity history for API paging", async ({ scenario }) => {
  const actor = seedActor(scenario.uniqueUsername("activityapi"));
  const target = seedActor(scenario.uniqueUsername("targetapi"));
  const upper = aheadSeedMinute().getTime();
  const lower = upper - 20_000;
  const history = Array.from({ length: 21 }, (_, index) => ({
    type: "sign_in",
    actor,
    target,
    startedAt: new Date(upper - index * 1000 - (index === 20 ? 1 : 0)),
    endedAt: new Date(upper - index * 1000 + (index === 0 ? 1 : 0)),
  }));
  const eventIdsNewestFirst = await seedActivityEvents([
    ...history,
    { type: "sign_in", actor, startedAt: new Date(upper + 1) },
    { type: "sign_in", actor, startedAt: new Date(lower - 1) },
    { type: "sign_out", actor, startedAt: new Date(upper) },
    { type: "sign_in", actor: seedActor(scenario.uniqueUsername("otherapi")), startedAt: new Date(upper) },
  ]);
  scenario.setValue<ActivityHistory>(PAGING_KEY, {
    filters: {
      actorId: actor.id,
      type: "sign_in",
      from: new Date(lower).toISOString(),
      to: new Date(upper).toISOString(),
    },
    username: actor.username,
    targetUsername: target.username,
    eventIdsNewestFirst: eventIdsNewestFirst.slice(0, history.length),
  });
});

async function readAdminActivity(page: Page, path: string, params?: Record<string, string>) {
  const response = await (await apiClient(page)).get(path, { headers: jsonHeaders(page), params });
  responses.get(page)!.push(response);
}

async function activityPage(page: Page): Promise<ActivityPage> {
  const response = latest(page);
  expect(response.status()).toBe(200);
  return response.json();
}

When("I read Activity through the admin API", async ({ page }) => {
  await readAdminActivity(page, ACTIVITY_PATH);
});

When("I read the filtered Activity history through the admin API", async ({ page, scenario }) => {
  const { filters } = scenario.getValue<ActivityHistory>(PAGING_KEY)!;
  await readAdminActivity(page, ACTIVITY_PATH, filters);
});

Then("the admin API returns the newest 20 matching summaries and a cursor", async ({ page, scenario }) => {
  const { filters, username, targetUsername, eventIdsNewestFirst } = scenario.getValue<ActivityHistory>(PAGING_KEY)!;
  const result = await activityPage(page);
  const upper = Date.parse(filters.to);
  expect(result.events).toEqual(
    eventIdsNewestFirst.slice(0, 20).map((id, index) => ({
      id,
      type: "sign_in",
      actorUsername: username,
      targetUsername,
      targetKnown: true,
      occurredAt: new Date(upper - index * 1000 + (index === 0 ? 1 : 0)).toISOString(),
    }))
  );
  expect(result.actors).toContainEqual({ id: filters.actorId, username });
  expect(result.nextCursor).toBeTruthy();
});

When("I follow the Activity cursor through the admin API", async ({ page, scenario }) => {
  const { filters } = scenario.getValue<ActivityHistory>(PAGING_KEY)!;
  const { nextCursor } = await activityPage(page);
  await readAdminActivity(page, ACTIVITY_PATH, { ...filters, cursor: nextCursor! });
});

Then("the admin API returns the matching summary at the lower date boundary", async ({ page, scenario }) => {
  const { filters, username, targetUsername, eventIdsNewestFirst } = scenario.getValue<ActivityHistory>(PAGING_KEY)!;
  const result = await activityPage(page);
  expect(result.events).toEqual([
    {
      id: eventIdsNewestFirst[20],
      type: "sign_in",
      actorUsername: username,
      targetUsername,
      targetKnown: true,
      occurredAt: filters.from,
    },
  ]);
  expect(result.nextCursor).toBeUndefined();
});

When("I read Activity retention through the admin API", async ({ page }) => {
  await readAdminActivity(page, RETENTION_PATH);
});

When(
  "I save Activity retention of {int} days expecting {int} through the admin API",
  async ({ page }, days: number, expectedDays: number) => {
    const response = await (
      await apiClient(page)
    ).put(RETENTION_PATH, {
      headers: jsonHeaders(page),
      data: { days, expectedDays },
    });
    responses.get(page)!.push(response);
  }
);

Then("the admin API returns a retention inspection for {int} days", async ({ page }, days: number) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  const inspection = await response.json();
  expect(inspection).toMatchObject({ days, expired: expect.any(Boolean) });
  expect(Date.parse(inspection.checkedAt)).not.toBeNaN();
});

Then("the admin API returns committed retention of {int} days", async ({ page }, days: number) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ days });
});
