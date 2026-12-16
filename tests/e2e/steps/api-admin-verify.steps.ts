import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, type Page, type Request } from "@playwright/test";
import { count, eq } from "drizzle-orm";
import { activityEvents, users } from "../../../src/db/schema";
import { apiClient } from "../anonymous-api";
import { withE2EDb } from "../e2e-db";
import { reloadPage } from "../page-reload";
import { Then, When } from "../fixtures";
import { UNKNOWN_USER_ID, jsonHeaders, latest, otherMember, responses } from "../api-admin-support";

// Verification pass for the whole admin surface: the 403 sweep reads its endpoint list from the contract, so a route
// added later cannot skip it, and the Next-Action listener catches any server action posted to an /admin page.

const CONTRACT_FILE = resolve(process.cwd(), "src/lib/api/contract/admin.ts");
const ENDPOINT = /method:\s*"([A-Z]+)",\s*path:\s*"(\/api\/v1\/admin\/[^"]+)"/g;
const ADMIN_PAGES = ["/admin/overview", "/admin/users", "/admin/activity", "/admin/security"];

interface AdminEndpoint {
  method: string;
  path: string;
}

/** Every `METHOD path` the admin contract declares, with `:id` and `:metric` replaced by a concrete value. */
function contractAdminEndpoints(source = readFileSync(CONTRACT_FILE, "utf8")): AdminEndpoint[] {
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  return [...stripped.matchAll(ENDPOINT)].map((match) => ({
    method: match[1],
    path: match[2].replace(/:([A-Za-z]+)/g, (_, name: string) => (name === "metric" ? "users" : UNKNOWN_USER_ID)),
  }));
}

const sweepFailures = new WeakMap<Page, string[]>();
const sweepCounts = new WeakMap<Page, { before: (number | string)[]; after: (number | string)[] }>();
const serverActionPosts = new WeakMap<Page, string[]>();

/** Rows the member could have caused: Activity it authored, plus its own role. Global counts race parallel scenarios. */
async function memberFootprint(memberId: string): Promise<(number | string)[]> {
  return withE2EDb(async (database) => {
    const [events] = await database
      .select({ total: count() })
      .from(activityEvents)
      .where(eq(activityEvents.actorId, memberId));
    const [member] = await database
      .select({ role: users.role, required: users.mfaRequired })
      .from(users)
      .where(eq(users.id, memberId));
    return [events.total, member.role, String(member.required)];
  });
}

When("I call every admin API endpoint from the contract", async ({ page, scenario }) => {
  const member = await scenario.ensureCurrentUser();
  const endpoints = contractAdminEndpoints();
  expect(endpoints.length).toBeGreaterThanOrEqual(16);
  const before = await memberFootprint(member.id);
  const failures: string[] = [];
  const client = await apiClient(page);
  for (const { method, path } of endpoints) {
    const headers =
      method === "GET" ? { "x-arrivo-client": "web", origin: new URL(page.url()).origin } : jsonHeaders(page);
    const response = await client.fetch(path, { method, headers, ...(method === "GET" ? {} : { data: {} }) });
    const body = await response.json().catch(() => ({}));
    const refused = response.status() === 403 && body.error?.code === "forbidden" && !("requiredRole" in body.error);
    if (!refused) failures.push(`${method} ${path} answered ${response.status()} ${body.error?.code ?? ""}`.trim());
  }
  sweepFailures.set(page, failures);
  sweepCounts.set(page, { before, after: await memberFootprint(member.id) });
  responses.get(page)!.length = 0;
});

Then("every admin API endpoint answered 403 {string} without a required role", async ({ page }, code: string) => {
  expect(code).toBe("forbidden");
  expect(sweepFailures.get(page)).toEqual([]);
});

Then("the admin API calls changed nothing the member could reach", async ({ page }) => {
  const counts = sweepCounts.get(page)!;
  expect(counts.after).toEqual(counts.before);
});

When("I start watching for server action requests", async ({ page }) => {
  const posts: string[] = [];
  serverActionPosts.set(page, posts);
  page.on("request", (request: Request) => {
    if (request.method() === "POST" && request.headers()["next-action"] !== undefined) posts.push(request.url());
  });
});

When("I open and refresh each admin page", async ({ page }) => {
  for (const path of ADMIN_PAGES) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Manage app" })).toBeVisible();
    await reloadPage(page);
    await expect(page.getByRole("heading", { name: "Manage app" })).toBeVisible();
  }
});

Then("no server action was posted to an admin page", async ({ page }) => {
  const posts = serverActionPosts.get(page);
  expect(posts, "the listener must be started first").toBeDefined();
  const toAdmin = posts!.filter((url) => new URL(url).pathname.startsWith("/admin"));
  expect(toAdmin, `Next-Action POST to ${toAdmin.join(", ")}`).toEqual([]);
});

Then("the admin API answered 200 with an Activity page", async ({ page }) => {
  const response = latest(page);
  expect(response.status()).toBe(200);
  expect(Array.isArray((await response.json()).events)).toBe(true);
});

Then("the other member is stored requiring MFA", async ({ scenario }) => {
  const [record] = await withE2EDb((database) =>
    database
      .select({ required: users.mfaRequired })
      .from(users)
      .where(eq(users.id, otherMember(scenario).id))
  );
  expect(record.required).toBe(true);
});
