import { expect, type APIResponse, type Page } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import type { ActivityPage, PasswordPolicy } from "../../../src/data/types";
import { activityEvents, users } from "../../../src/db/schema";
import { apiClient, markAnonymousApiRole } from "../anonymous-api";
import { withE2EDb } from "../e2e-db";
import { Given, Then, When } from "../fixtures";
import type { ScenarioUserRecord } from "../scenario-fixture";
import { aheadSeedMinute, seedActivityEvents, seedActor } from "../activity-seed";

const responses = new WeakMap<Page, APIResponse[]>();

function latest(page: Page): APIResponse {
  const response = responses.get(page)?.at(-1);
  if (!response) throw new Error("No admin API response recorded");
  return response;
}

Given("I am signed in as a non-admin for the admin API", async ({ page, scenario }) => {
  await scenario.ensureCurrentUser({ user: { role: "member" } });
  await scenario.signIn(page);
  await page.goto("/trips");
  responses.set(page, []);
});

Given("I am signed in as an admin for the admin API", async ({ page, scenario }) => {
  await scenario.ensureCurrentUser({ user: { role: "admin" } });
  await scenario.signIn(page);
  await page.goto("/trips");
  responses.set(page, []);
});

Given("I am signed out for the admin API", async ({ page }) => {
  await markAnonymousApiRole(page);
});

When("I read the {string} Overview metric through the admin API", async ({ page }, metric: string) => {
  const response = await (
    await apiClient(page)
  ).get(`/api/v1/admin/overview/${metric}`, {
    headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin },
  });
  responses.get(page)!.push(response);
});

Then("the admin API answered {int} with code {string}", async ({ page }, status: number, code: string) => {
  const response = latest(page);
  expect(response.status()).toBe(status);
  expect((await response.json()).error.code).toBe(code);
});

Then("the admin API error names no required role", async ({ page }) => {
  expect((await latest(page).json()).error).not.toHaveProperty("requiredRole");
});

Then("the admin API answered 200 with an ok number metric", async ({ page }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.status).toBe("ok");
  expect(typeof body.value).toBe("number");
  expect(Date.parse(body.checkedAt)).not.toBeNaN();
});

const PREVIEW_KEY = "api-admin:fingerprint";
const jsonHeaders = (page: Page) => ({
  "x-arrivo-client": "web",
  "content-type": "application/json",
  origin: new URL(page.url()).origin,
});

When("I preview deleting my own account through the admin API", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  const response = await (
    await apiClient(page)
  ).get(`/api/v1/admin/users/${user.id}/deletion`, {
    headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin },
  });
  responses.get(page)!.push(response);
  if (response.ok()) scenario.setValue(PREVIEW_KEY, (await response.json()).fingerprint);
});

async function deleteOwnAccount(page: Page, accountId: string, fingerprint: string) {
  responses
    .get(page)!
    .push(
      await (
        await apiClient(page)
      ).post(`/api/v1/admin/users/${accountId}/delete`, { headers: jsonHeaders(page), data: { fingerprint } })
    );
}

When("I delete my own account through the admin API with the previewed fingerprint", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  await deleteOwnAccount(page, user.id, scenario.getValue<string>(PREVIEW_KEY)!);
});

When(
  "I delete my own account through the admin API with the fingerprint {string}",
  async ({ page, scenario }, fingerprint: string) => {
    const user = await scenario.ensureCurrentUser();
    await deleteOwnAccount(page, user.id, fingerprint);
  }
);

Then("the admin API answered 200 with a deletion preview", async ({ page }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({ setupComplete: true });
  expect(typeof body.fingerprint).toBe("string");
  expect(body).not.toHaveProperty("trips");
});

Then("the admin API answered 200 with a sign-out redirect", async ({ page }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ signedOut: true, redirectTo: "/sign-in" });
});

// The proxy re-issues the session cookie on every request, so the response can carry that Set-Cookie before the
// clearing one. A browser applies the last Set-Cookie per name, so that is the one that must expire the cookie.
Then("the admin API response expires the session cookie", async ({ page }) => {
  const lastByName = new Map<string, string>();
  for (const header of latest(page).headersArray()) {
    if (header.name.toLowerCase() !== "set-cookie" || !/session-token/.test(header.value)) continue;
    lastByName.set(header.value.slice(0, header.value.indexOf("=")), header.value);
  }
  expect(lastByName.size).toBeGreaterThan(0);
  for (const value of lastByName.values()) expect(value).toMatch(/max-age=0|expires=thu, 01 jan 1970/i);
});

Then("a follow-up admin API call is unauthenticated", async ({ page }) => {
  const response = await (
    await apiClient(page)
  ).get("/api/v1/me", { headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin } });
  expect(response.status()).toBe(401);
  expect((await response.json()).error.code).toBe("unauthenticated");
});

Then("the admin API error is stale", async ({ page }) => {
  expect((await latest(page).json()).error.stale).toBe(true);
});

const accountsFor = (id: string) =>
  withE2EDb((database) => database.select({ id: users.id }).from(users).where(eq(users.id, id)));

Then("the admin API account is gone", async ({ scenario }) => {
  expect(await accountsFor((await scenario.ensureCurrentUser()).id)).toEqual([]);
});

Then("the admin API account still exists", async ({ scenario }) => {
  const { id } = await scenario.ensureCurrentUser();
  expect(await accountsFor(id)).toEqual([{ id }]);
});

const POLICY_PATH = "/api/v1/admin/security/password-policy";
const MFA_PATH = "/api/v1/admin/security/mfa-policy";

When("I read the password policy through the admin API", async ({ page }) => {
  responses
    .get(page)!
    .push(
      await (
        await apiClient(page)
      ).get(POLICY_PATH, { headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin } })
    );
});

const POLICY_KEY = "api-admin:policy";

When("I record the password policy through the admin API", async ({ page, scenario }) => {
  const response = await (
    await apiClient(page)
  ).get(POLICY_PATH, { headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin } });
  responses.get(page)!.push(response);
  if (response.ok()) scenario.setValue(POLICY_KEY, await response.json());
});

// Saves are relative to the recorded policy, so a scenario never depends on what an earlier one left behind.
async function savePolicy(
  page: Page,
  scenario: { getValue<T>(key: string): T | undefined },
  change: { minLength: number | "next"; expectedOffset: number }
) {
  const recorded = scenario.getValue<PasswordPolicy>(POLICY_KEY)!;
  const minLength = change.minLength === "next" ? recorded.minLength + 1 : change.minLength;
  responses.get(page)!.push(
    await (
      await apiClient(page)
    ).put(POLICY_PATH, {
      headers: jsonHeaders(page),
      data: {
        policy: { ...recorded, minLength },
        expected: { ...recorded, minLength: recorded.minLength + change.expectedOffset },
      },
    })
  );
}

When("I save a password policy one character longer through the admin API", async ({ page, scenario }) => {
  await savePolicy(page, scenario, { minLength: "next", expectedOffset: 0 });
});

When("I save a password policy against a stale expectation through the admin API", async ({ page, scenario }) => {
  await savePolicy(page, scenario, { minLength: "next", expectedOffset: 5 });
});

When("I save a password policy with minimum length 1 through the admin API", async ({ page, scenario }) => {
  await savePolicy(page, scenario, { minLength: 1, expectedOffset: 0 });
});

When("I restore the recorded password policy through the admin API", async ({ page, scenario }) => {
  const recorded = scenario.getValue<PasswordPolicy>(POLICY_KEY)!;
  const current = await (
    await apiClient(page)
  ).get(POLICY_PATH, { headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin } });
  responses
    .get(page)!
    .push(
      await (
        await apiClient(page)
      ).put(POLICY_PATH, { headers: jsonHeaders(page), data: { policy: recorded, expected: await current.json() } })
    );
});

When(
  "I save the MFA policy as {string} expecting {string} through the admin API",
  async ({ page }, required: string, expected: string) => {
    responses.get(page)!.push(
      await (
        await apiClient(page)
      ).put(MFA_PATH, {
        headers: jsonHeaders(page),
        data: { required: required === "on", expected: expected === "on" },
      })
    );
  }
);

Then("the admin API answered 200 with the recorded policy", async ({ page, scenario }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual(scenario.getValue<PasswordPolicy>(POLICY_KEY));
});

Then("the admin API answered 200 with the recorded minimum length plus one", async ({ page, scenario }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect((await response.json()).minLength).toBe(scenario.getValue<PasswordPolicy>(POLICY_KEY)!.minLength + 1);
});

Then("the admin API answered 200 with MFA policy {string}", async ({ page }, state: string) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ required: state === "on" });
});

Then("the admin API error names the {string} field", async ({ page }, field: string) => {
  expect(Object.keys((await latest(page).json()).error.fields)).toContain(field);
});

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

const USERS_PATH = "/api/v1/admin/users";
const ADDED_KEY = "api-admin:addedUsername";

async function addedAccounts(username: string) {
  return withE2EDb((database) =>
    database.select({ id: users.id, passwordHash: users.passwordHash }).from(users).where(eq(users.username, username))
  );
}

async function postAddUser(
  page: Page,
  username: string,
  extraHeaders: Record<string, string> = {}
): Promise<APIResponse> {
  return (await apiClient(page)).post(USERS_PATH, {
    headers: { ...jsonHeaders(page), ...extraHeaders },
    data: { username },
  });
}

function addedUsername(scenario: {
  getValue<T>(key: string): T | undefined;
  setValue(key: string, value: unknown): void;
  uniqueUsername(label?: string): string;
}) {
  let username = scenario.getValue<string>(ADDED_KEY);
  if (!username) {
    username = scenario.uniqueUsername("added");
    scenario.setValue(ADDED_KEY, username);
  }
  return username;
}

async function rememberAdded(
  scenario: Parameters<typeof addedUsername>[0] & { registerCleanup(handle: { entity: "user"; id: string }): void }
) {
  for (const record of await addedAccounts(addedUsername(scenario))) {
    scenario.registerCleanup({ entity: "user", id: record.id });
  }
}

When("I add a fresh user through the admin API", async ({ page, scenario }) => {
  const response = await postAddUser(page, addedUsername(scenario));
  responses.get(page)!.push(response);
  await rememberAdded(scenario);
});

When("I add a fresh user through the admin API with an Idempotency-Key", async ({ page, scenario }) => {
  responses
    .get(page)!
    .push(
      await postAddUser(page, addedUsername(scenario), { "idempotency-key": "0b0f6e0e-3a5d-4c1c-9f6e-0a1b2c3d4e5f" })
    );
  await rememberAdded(scenario);
});

When("I add the same user again in upper case through the admin API", async ({ page, scenario }) => {
  responses.get(page)!.push(await postAddUser(page, addedUsername(scenario).toUpperCase()));
});

When("I check a username through the admin API", async ({ page }) => {
  responses.get(page)!.push(
    await (
      await apiClient(page)
    ).get(`${USERS_PATH}/availability?username=anyone`, {
      headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin },
    })
  );
});

When("I check the added username in upper case through the admin API", async ({ page, scenario }) => {
  const username = addedUsername(scenario).toUpperCase();
  responses.get(page)!.push(
    await (
      await apiClient(page)
    ).get(`${USERS_PATH}/availability?${new URLSearchParams({ username: ` ${username} ` })}`, {
      headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin },
    })
  );
});

Then("the admin API answered 200 with a setup link for the added user", async ({ page, scenario }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.username).toBe(addedUsername(scenario));
  expect(new URL(body.setupUrl).pathname).toBe("/account-setup/open");
  expect(Date.parse(body.expiresAt)).not.toBeNaN();
});

Then("the added user is a pending account", async ({ scenario }) => {
  const records = await addedAccounts(addedUsername(scenario));
  expect(records).toHaveLength(1);
  expect(records[0].passwordHash === null).toBe(true);
});

Then("the added user has exactly one account", async ({ scenario }) => {
  expect(await addedAccounts(addedUsername(scenario))).toHaveLength(1);
});

Then("no account exists for the added user", async ({ scenario }) => {
  expect(await addedAccounts(addedUsername(scenario))).toEqual([]);
});

Then("the admin API reports the username unavailable", async ({ page }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ available: false });
});

const MEMBER_KEY = "api-admin:otherMember";
const UNKNOWN_USER_ID = "0b0f6e0e-3a5d-4c1c-9f6e-0a1b2c3d4e5f";

Given("another completed member exists for the admin API", async ({ scenario }) => {
  const { user } = await scenario.materialize({ user: { overrides: { user: { role: "member" } }, setCurrent: false } });
  if (!user) throw new Error("Failed to create member.");
  scenario.setValue(MEMBER_KEY, user);
});

async function putUser(page: Page, id: string, suffix: string, data: unknown) {
  responses
    .get(page)!
    .push(await (await apiClient(page)).put(`${USERS_PATH}/${id}/${suffix}`, { headers: jsonHeaders(page), data }));
}

const otherMember = (scenario: { getValue<T>(key: string): T | undefined }) =>
  scenario.getValue<ScenarioUserRecord>(MEMBER_KEY)!;

When("I set the role of the other member to {string} through the admin API", async ({ page, scenario }, role: string) =>
  putUser(page, otherMember(scenario).id, "role", { role })
);

When("I set the role of the added user to {string} through the admin API", async ({ page, scenario }, role: string) => {
  const [record] = await addedAccounts(addedUsername(scenario));
  await putUser(page, record.id, "role", { role });
});

When("I set the role of an unknown user to {string} through the admin API", async ({ page }, role: string) =>
  putUser(page, UNKNOWN_USER_ID, "role", { role })
);

When(
  "I require MFA for the other member expecting {string} through the admin API",
  async ({ page, scenario }, expected: string) =>
    putUser(page, otherMember(scenario).id, "mfa-requirement", { required: true, expected: expected === "true" })
);

When("I require MFA for an unknown user expecting {string} through the admin API", async ({ page }, expected: string) =>
  putUser(page, UNKNOWN_USER_ID, "mfa-requirement", { required: true, expected: expected === "true" })
);

Then("the admin API answered 200 with the role {string} changed", async ({ page }, role: string) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ role, changed: true });
});

Then("the admin API answered 200 with the role {string} unchanged", async ({ page }, role: string) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ role, changed: false });
});

Then("the other member is stored with the role {string}", async ({ scenario }, role: string) => {
  const [record] = await withE2EDb((database) =>
    database
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, otherMember(scenario).id))
  );
  expect(record.role).toBe(role);
});

Then("the admin API answered 200 with MFA requirement {string}", async ({ page }, state: string) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ required: state === "on" });
});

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
