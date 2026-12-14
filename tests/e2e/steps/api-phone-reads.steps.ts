import { expect, type APIResponse, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { collaborators, expenses, invitations, mfaRecoveryCodes, users } from "../../../src/db/schema";
import { apiClient, markAnonymousApiRole } from "../anonymous-api";
import { withE2EDb } from "../e2e-db";
import { E2E_TRIP_START_DATE, E2E_TRIP_THIRD_DATE } from "../e2e-seed-data";
import { Given, Then, When } from "../fixtures";

const DAY_MS = 24 * 60 * 60 * 1000;

interface PhoneReadsState {
  response?: APIResponse;
  userId: string;
  /** Pending invitation ids addressed to the caller; the expired and stranger's are the ones that must be absent. */
  pendingIds: string[];
  absentIds: string[];
  ownedTripId?: string;
  viewedTripId?: string;
  ownedExpenseId?: string;
  viewedExpenseId?: string;
}
const states = new WeakMap<Page, PhoneReadsState>();
function state(page: Page): PhoneReadsState {
  const current = states.get(page);
  if (!current) throw new Error("Phone reads API state missing");
  return current;
}
function headers(page: Page) {
  return { "x-arrivo-client": "web", origin: new URL(page.url()).origin };
}

Given("a signed-in user for the phone reads API", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  await scenario.signIn(page);
  await page.goto("/profile");
  states.set(page, { userId: user.id, pendingIds: [], absentIds: [] });
});

Given("I am signed out for the phone reads API", async ({ page }) => {
  await markAnonymousApiRole(page);
});

Given("the user has pending and expired invitations and a stranger has one", async ({ page, scenario }) => {
  const current = state(page);
  const { user: inviter } = await scenario.materialize({ user: { setCurrent: false } });
  const { user: stranger } = await scenario.materialize({ user: { setCurrent: false } });
  if (!inviter || !stranger) throw new Error("Phone reads invitation users missing");
  async function invite(inviteeId: string, expiresAt: Date) {
    const { trip } = await scenario.materialize({ trip: { ownerId: inviter!.id, setCurrent: false } });
    if (!trip) throw new Error("Phone reads invitation trip missing");
    const [row] = await withE2EDb((database) =>
      database
        .insert(invitations)
        .values({ tripId: trip.id, inviteeId, invitedBy: inviter!.id, role: "editor", status: "pending", expiresAt })
        .returning({ id: invitations.id })
    );
    return row.id;
  }
  const future = new Date(Date.now() + 3 * DAY_MS);
  current.pendingIds = [await invite(current.userId, future), await invite(current.userId, future)];
  current.absentIds = [await invite(current.userId, new Date(Date.now() - DAY_MS)), await invite(stranger.id, future)];
});

When("I read {string} through the phone reads API", async ({ page }, path: string) => {
  state(page).response = await (await apiClient(page)).get(path, { headers: headers(page) });
});

Then("the phone reads API answered {int} with no-store", async ({ page }, status: number) => {
  const response = state(page).response!;
  expect(response.status()).toBe(status);
  expect(response.headers()["cache-control"]).toBe("no-store");
});

Then("the phone reads API answered {int} with code {string}", async ({ page }, status: number, code: string) => {
  const response = state(page).response!;
  expect(response.status()).toBe(status);
  const error = (await response.json()).error;
  expect(error.code).toBe(code);
  if (status === 422) expect(error.fields).toBeTruthy();
});

Then("the invitations are exactly the caller's pending ones", async ({ page }) => {
  const current = state(page);
  const body = await current.response!.json();
  const ids = body.invitations.map((invitation: { id: string }) => invitation.id);
  expect([...ids].sort()).toEqual([...current.pendingIds].sort());
  for (const absent of current.absentIds) expect(ids).not.toContain(absent);
  for (const invitation of body.invitations) {
    expect(Object.keys(invitation).sort()).toEqual(
      ["expiresAt", "id", "inviterName", "inviterUsername", "role", "tripId", "tripName"].sort()
    );
    expect(invitation.role).toBe("editor");
  }
});

Then("the MFA status is off with no recovery codes", async ({ page }) => {
  const response = state(page).response!;
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ enabled: false, recoveryCodesRemaining: 0 });
});

When(
  "two-factor is on with {int} unused and {int} used recovery codes",
  async ({ page }, unused: number, used: number) => {
    const { userId } = state(page);
    await withE2EDb(async (database) => {
      await database.update(users).set({ mfaEnabledAt: new Date() }).where(eq(users.id, userId));
      const rows = [
        ...Array.from({ length: unused }, (_, index) => ({ userId, codeHash: `unused-${index}`, usedAt: null })),
        ...Array.from({ length: used }, (_, index) => ({ userId, codeHash: `used-${index}`, usedAt: new Date() })),
      ];
      await database.insert(mfaRecoveryCodes).values(rows);
    });
  }
);

Then("the MFA status is on with {int} recovery codes remaining", async ({ page }, remaining: number) => {
  const body = await state(page).response!.json();
  expect(Object.keys(body).sort()).toEqual(["enabled", "enabledAt", "recoveryCodesRemaining"]);
  expect(body.enabled).toBe(true);
  expect(Number.isNaN(Date.parse(body.enabledAt))).toBe(false);
  expect(body.recoveryCodesRemaining).toBe(remaining);
});

Given("the user owns a trip with an expense and views another trip with an expense", async ({ page, scenario }) => {
  const current = state(page);
  const owned = await scenario.ensureCurrentTrip();
  const { user: owner } = await scenario.materialize({ user: { setCurrent: false } });
  if (!owner) throw new Error("Phone reads trip owner missing");
  const { trip: viewed } = await scenario.materialize({ trip: { ownerId: owner.id, setCurrent: false } });
  if (!viewed) throw new Error("Phone reads viewed trip missing");
  const signedIn = (await scenario.ensureCurrentUser())!;
  const expenseFor = (tripId: string, note: string) => ({
    tripId,
    category: "food",
    amount: "12.50",
    currency: "USD",
    date: E2E_TRIP_START_DATE,
    note,
  });
  const [ownedExpense, viewedExpense] = await withE2EDb(async (database) => {
    await database.insert(collaborators).values({
      tripId: viewed.id,
      userId: current.userId,
      name: signedIn.name,
      initials: signedIn.initials,
      role: "viewer",
      isCreator: false,
    });
    const ownedRows = await database
      .insert(expenses)
      .values(expenseFor(owned.id, "owned"))
      .returning({ id: expenses.id });
    const viewedRows = await database
      .insert(expenses)
      .values(expenseFor(viewed.id, "viewed"))
      .returning({ id: expenses.id });
    return [ownedRows[0], viewedRows[0]];
  });
  Object.assign(current, {
    ownedTripId: owned.id,
    viewedTripId: viewed.id,
    ownedExpenseId: ownedExpense.id,
    viewedExpenseId: viewedExpense.id,
  });
});

When("I read the expenses for the trip's own dates through the phone reads API", async ({ page }) => {
  state(page).response = await (
    await apiClient(page)
  ).get(`/api/v1/expenses?startDate=${E2E_TRIP_START_DATE}&endDate=${E2E_TRIP_THIRD_DATE}`, { headers: headers(page) });
});

Then("only the owned trip and its expense are returned", async ({ page }) => {
  const current = state(page);
  const body = await current.response!.json();
  expect(body.trips.map((trip: { id: string }) => trip.id)).toEqual([current.ownedTripId]);
  expect(body.trips[0].dayTotal).toBeGreaterThan(0);
  expect(body.trips[0]).not.toHaveProperty("collaborators");
  expect(body.expenses.map((expense: { id: string }) => expense.id)).toEqual([current.ownedExpenseId]);
  expect(JSON.stringify(body)).not.toContain(current.viewedTripId);
});

Then("no trips or expenses are returned", async ({ page }) => {
  const response = state(page).response!;
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ trips: [], expenses: [] });
});
