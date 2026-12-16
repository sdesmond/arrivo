import type { APIResponse, Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { users } from "../../src/db/schema";
import { withE2EDb } from "./e2e-db";
import type { ScenarioUserRecord } from "./scenario-fixture";

// Shared by the api-admin-*.steps.ts files: the responses each step records and the request headers they send.
export const responses = new WeakMap<Page, APIResponse[]>();

export function latest(page: Page): APIResponse {
  const response = responses.get(page)?.at(-1);
  if (!response) throw new Error("No admin API response recorded");
  return response;
}

export const jsonHeaders = (page: Page) => ({
  "x-arrivo-client": "web",
  "content-type": "application/json",
  origin: new URL(page.url()).origin,
});

export const USERS_PATH = "/api/v1/admin/users";
export const MEMBER_KEY = "api-admin:otherMember";
export const UNKNOWN_USER_ID = "0b0f6e0e-3a5d-4c1c-9f6e-0a1b2c3d4e5f";
const ADDED_KEY = "api-admin:addedUsername";

export async function addedAccounts(username: string) {
  return withE2EDb((database) =>
    database.select({ id: users.id, passwordHash: users.passwordHash }).from(users).where(eq(users.username, username))
  );
}

export function addedUsername(scenario: {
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

export const otherMember = (scenario: { getValue<T>(key: string): T | undefined }) =>
  scenario.getValue<ScenarioUserRecord>(MEMBER_KEY)!;
