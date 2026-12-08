import { createHash, randomUUID } from "node:crypto";
import { expect, request, type APIResponse, type Cookie, type Page } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { Secret, TOTP } from "otpauth";
import { activityEvents, authThrottle, trustedDevices, users } from "../../../src/db/schema";
import { apiClient, markAnonymousApiRole } from "../anonymous-api";
import { withE2EDb } from "../e2e-db";
import { Given, Then, When } from "../fixtures";
import { isSessionCookieName } from "../session-cookie";

interface AccountSecurityState {
  response?: APIResponse;
  /** The responses of a burst of parallel requests. */
  burst?: APIResponse[];
  cookiesBefore: Cookie[];
  /** The trusted device a scenario removes, and who owns it. */
  deviceId?: string;
  deviceOwnerId?: string;
}
const RECOVERY_CODES_KEY = "api-mfa:recovery-codes";
const states = new WeakMap<Page, AccountSecurityState>();
function state(page: Page): AccountSecurityState {
  const current = states.get(page);
  if (!current) throw new Error("Account security API state missing");
  return current;
}
function isSessionCookie(cookie: { name: string }): boolean {
  return isSessionCookieName(cookie.name);
}
function headers(page: Page) {
  return { "x-arrivo-client": "web", "content-type": "application/json", origin: new URL(page.url()).origin };
}

Given("a signed-in user for the account security API", async ({ page, scenario }) => {
  await scenario.ensureCurrentUser();
  await scenario.signIn(page);
  await page.goto("/profile");
  states.set(page, { cookiesBefore: await page.context().cookies() });
});

Given("I am signed out for the account security API", async ({ page }) => {
  await markAnonymousApiRole(page);
});

When("I sign out everywhere through the API", async ({ page }) => {
  state(page).response = await (
    await apiClient(page)
  ).delete("/api/v1/me/sessions", { headers: headers(page), data: {} });
});

Then(
  "the account security API answered 200 with a sign-in redirect and the signed-out-everywhere notice",
  async ({ page }) => {
    const response = state(page).response!;
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({
      signedOut: true,
      redirectTo: "/sign-in?notice=signed-out-everywhere",
    });
  }
);

Then("the account security API answered {int} with code {string}", async ({ page }, status: number, code: string) => {
  const response = state(page).response!;
  expect(response.status()).toBe(status);
  expect((await response.json()).error.code).toBe(code);
});

// The proxy re-issues the session cookie on every request, so the response can carry that Set-Cookie before the
// clearing one. A browser applies the last Set-Cookie per name, so that is the one that must expire the cookie.
Then("the response expires the session cookie", async ({ page }) => {
  const lastByName = new Map<string, string>();
  for (const header of state(page).response!.headersArray()) {
    if (header.name.toLowerCase() !== "set-cookie") continue;
    const name = header.value.slice(0, header.value.indexOf("="));
    if (isSessionCookieName(name)) lastByName.set(name, header.value);
  }
  expect(lastByName.size).toBeGreaterThan(0);
  for (const value of lastByName.values()) expect(value).toMatch(/max-age=0|expires=thu, 01 jan 1970/i);
});

Then("a follow-up API call is unauthenticated", async ({ page }) => {
  const response = await (
    await apiClient(page)
  ).get("/api/v1/me", {
    headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin },
  });
  expect(response.status()).toBe(401);
  expect((await response.json()).error.code).toBe("unauthenticated");
});

// The browser dropped its cookie, so replay the old one as another device would: only the server's revocation (a bumped
// version, or a removed device) refuses it.
Then("the session I had before is refused by the API", async ({ page }) => {
  const sessionCookies = state(page).cookiesBefore.filter(isSessionCookie);
  expect(sessionCookies.length).toBeGreaterThan(0);
  const origin = new URL(page.url()).origin;
  const otherDevice = await request.newContext({
    baseURL: origin,
    storageState: { cookies: sessionCookies, origins: [] },
  });
  try {
    const response = await otherDevice.get("/api/v1/me", { headers: { "x-arrivo-client": "web", origin } });
    expect(response.status()).toBe(401);
  } finally {
    await otherDevice.dispose();
  }
});

async function insertDevice(userId: string, token: string): Promise<string> {
  const deviceId = randomUUID();
  await withE2EDb((database) =>
    database.insert(trustedDevices).values({
      id: deviceId,
      userId,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      label: "Account security API browser",
      sessionVersion: 0,
    })
  );
  return deviceId;
}
async function deviceExists(deviceId: string): Promise<boolean> {
  const rows = await withE2EDb((database) =>
    database.select({ id: trustedDevices.id }).from(trustedDevices).where(eq(trustedDevices.id, deviceId))
  );
  return rows.length > 0;
}

Given("another user has a trusted device", async ({ page, scenario }) => {
  const { user } = await scenario.materialize({ user: { mother: "default", setCurrent: false } });
  state(page).deviceId = await insertDevice(user!.id, randomUUID());
  state(page).deviceOwnerId = user!.id;
});

Given("I have another trusted browser", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  state(page).deviceId = await insertDevice(user.id, randomUUID());
});

// Sign-in already remembered this browser and named that device in the session token. A second device with a swapped
// cookie would leave the token's own device active, so removing it would not revoke the session.
Given("this browser is a trusted device", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  const devices = await withE2EDb((database) =>
    database.select({ id: trustedDevices.id }).from(trustedDevices).where(eq(trustedDevices.userId, user.id))
  );
  expect(devices).toHaveLength(1);
  state(page).deviceId = devices[0].id;
});

When("I remove that device through the API", async ({ page }) => {
  state(page).response = await (
    await apiClient(page)
  ).delete(`/api/v1/me/devices/${state(page).deviceId}`, { headers: headers(page), data: {} });
});

When("I remove an unknown device through the API", async ({ page }) => {
  state(page).response = await (
    await apiClient(page)
  ).delete(`/api/v1/me/devices/${randomUUID()}`, { headers: headers(page), data: {} });
});

Then("the account security API answered 204 with no body", async ({ page }) => {
  const response = state(page).response!;
  expect(response.status()).toBe(204);
  expect(await response.text()).toBe("");
});

Then("the account security API answered 200 with a sign-in redirect", async ({ page }) => {
  const response = state(page).response!;
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ signedOut: true, redirectTo: "/sign-in" });
});

Then("the response expires the device cookie", async ({ page }) => {
  const header = state(page)
    .response!.headersArray()
    .filter(
      (candidate) => candidate.name.toLowerCase() === "set-cookie" && candidate.value.startsWith("arrivo_device=")
    )
    .at(-1);
  expect(header).toBeDefined();
  expect(header!.value).toMatch(/max-age=0|expires=thu, 01 jan 1970/i);
});

Then("the other user's trusted device still exists", async ({ page }) => {
  expect(await deviceExists(state(page).deviceId!)).toBe(true);
});

Then("that trusted device is gone", async ({ page }) => {
  expect(await deviceExists(state(page).deviceId!)).toBe(false);
});

Then("my session still works", async ({ page }) => {
  const response = await (
    await apiClient(page)
  ).get("/api/v1/me", { headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin } });
  expect(response.status()).toBe(200);
});

function putPassword(page: Page, currentPassword: string, newPassword: string) {
  return apiClient(page).then((client) =>
    client.put("/api/v1/me/password", { headers: headers(page), data: { currentPassword, newPassword } })
  );
}

Given("the password change is locked for my account", async ({ scenario }) => {
  const user = await scenario.ensureCurrentUser();
  const now = new Date();
  await withE2EDb((database) =>
    database.insert(authThrottle).values({
      key: `pwchange:${user.id}`,
      failures: 5,
      windowStart: now,
      lockedUntil: new Date(now.getTime() + 15 * 60_000),
      lockCount: 1,
      updatedAt: now,
    })
  );
});

When("I change my password through the API to {string}", async ({ page }, newPassword: string) => {
  state(page).response = await putPassword(page, process.env.E2E_PASSWORD!, newPassword);
});

When("I change my password through the API giving the wrong current password", async ({ page }) => {
  state(page).response = await putPassword(page, `${process.env.E2E_PASSWORD!}-wrong`, "changed-pass-1");
});

// Counting an attempt before its password is checked is what holds a burst to the budget; checking first and
// recording after let every parallel guess through.
const BURST_SIZE = 10;
When("I send ten wrong current passwords at once through the API", async ({ page }) => {
  const wrongPassword = `${process.env.E2E_PASSWORD!}-wrong`;
  state(page).burst = await Promise.all(
    Array.from({ length: BURST_SIZE }, () => putPassword(page, wrongPassword, "changed-pass-1"))
  );
});

/** A wrong body for each credential-checking endpoint: a wrong password, a wrong code, or both. */
function wrongAttemptBody(path: string): Record<string, unknown> {
  const wrongPassword = `${process.env.E2E_PASSWORD!}-wrong`;
  switch (path) {
    case "/api/v1/me/delete":
      return { password: wrongPassword, choices: [] };
    case "/api/v1/me/mfa/confirm":
      return { code: "000000" };
    case "/api/v1/me/mfa/recovery-codes":
    case "/api/v1/me/mfa/disable":
      return { password: wrongPassword, code: "000000" };
    default:
      throw new Error(`No wrong-attempt body for ${path}`);
  }
}

When("I send ten wrong attempts at once to {string} through the API", async ({ page }, path: string) => {
  const body = wrongAttemptBody(path);
  state(page).burst = await Promise.all(Array.from({ length: BURST_SIZE }, () => post(page, path, body)));
});

function expectWithinFailureBudget(page: Page) {
  const budget = Number(process.env.AUTH_MAX_FAILURES) || 5;
  const burst = state(page).burst!;
  const checked = burst.filter((response) => response.status() === 422).length;
  expect(checked).toBeGreaterThan(0);
  expect(checked).toBeLessThanOrEqual(budget);
}

Then("no more wrong passwords were checked than the failure budget allows", async ({ page }) => {
  expectWithinFailureBudget(page);
});

Then("no more wrong attempts were checked than the failure budget allows", async ({ page }) => {
  expectWithinFailureBudget(page);
});

Then("the rest were refused with code {string}", async ({ page }, code: string) => {
  const burst = state(page).burst!;
  const refused = burst.filter((response) => response.status() !== 422);
  expect(refused.length).toBeGreaterThan(0);
  for (const response of refused) {
    expect(response.status()).toBe(429);
    expect((await response.json()).error.code).toBe(code);
  }
});

Then(
  "the account security API answered 200 with a sign-in redirect and the password-changed notice",
  async ({ page }) => {
    const response = state(page).response!;
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ signedOut: true, redirectTo: "/sign-in?notice=password-changed" });
  }
);

Then("the response says when to retry", async ({ page }) => {
  const retryAfter = Number(state(page).response!.headers()["retry-after"]);
  expect(retryAfter).toBeGreaterThan(0);
  expect(retryAfter).toBeLessThanOrEqual(15 * 60);
});

Then("the error names the {string} field", async ({ page }, field: string) => {
  const { error } = await state(page).response!.json();
  expect(Object.keys(error.fields)).toEqual([field]);
});

Then("the error names the {string} field and carries the password rules", async ({ page }, field: string) => {
  const { error } = await state(page).response!.json();
  expect(Object.keys(error.fields)).toEqual([field]);
  expect(error.policy).toEqual(
    expect.objectContaining({ minLength: expect.any(Number), maxLength: expect.any(Number) })
  );
});

function post(page: Page, path: string, data: unknown) {
  return apiClient(page).then((client) => client.post(path, { headers: headers(page), data }));
}

When("I start MFA setup through the API", async ({ page, scenario }) => {
  const response = await post(page, "/api/v1/me/mfa", {});
  state(page).response = response;
  if (response.status() === 200) {
    const { secret } = await response.json();
    scenario.setValue("api-mfa:secret", secret);
    // The UI sign-in steps in mfa.steps.ts read the authenticator secret from this key.
    scenario.setValue("mfa:totp-secret", secret);
  }
});

When("I confirm MFA setup through the API with the current code", async ({ page, scenario }) => {
  const secret = scenario.getValue<string>("api-mfa:secret")!;
  const code = new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 }).generate();
  state(page).response = await post(page, "/api/v1/me/mfa/confirm", { code });
});

When("I confirm MFA setup through the API with the code {string}", async ({ page }, code: string) => {
  state(page).response = await post(page, "/api/v1/me/mfa/confirm", { code });
});

Given("the MFA code check is locked for my account", async ({ scenario }) => {
  const user = await scenario.ensureCurrentUser();
  const now = new Date();
  await withE2EDb((database) =>
    database.insert(authThrottle).values({
      key: `mfa:${user.id}`,
      failures: 5,
      windowStart: now,
      lockedUntil: new Date(now.getTime() + 15 * 60_000),
      lockCount: 1,
      updatedAt: now,
    })
  );
});

Then("the account security API answered 200 with a setup secret and QR code", async ({ page }) => {
  const response = state(page).response!;
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({
    secret: expect.stringMatching(/^[A-Z2-7]{32}$/),
    qrDataUrl: expect.stringMatching(/^data:image\/png;base64,/),
  });
});

Then(
  "the account security API answered 200 with ten recovery codes and the mfa-enabled notice",
  async ({ page, scenario }) => {
    const response = state(page).response!;
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      signedOut: true,
      redirectTo: "/sign-in?notice=mfa-enabled",
      recoveryCodes: expect.any(Array),
    });
    expect(body.recoveryCodes).toHaveLength(10);
    scenario.setValue(RECOVERY_CODES_KEY, body.recoveryCodes);
  }
);

When(
  "a cross-site page asks the API to turn MFA off with my password and a recovery code",
  async ({ page, scenario }) => {
    const client = await apiClient(page);
    state(page).response = await client.post("/api/v1/me/mfa/disable", {
      headers: { ...headers(page), origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      data: { password: process.env.E2E_PASSWORD!, code: scenario.getValue<string>("mfa:recovery-code")! },
    });
  }
);

Then("two-factor authentication is still on for my account", async ({ scenario }) => {
  const user = await scenario.ensureCurrentUser();
  const [row] = await withE2EDb((database) =>
    database.select({ mfaEnabledAt: users.mfaEnabledAt }).from(users).where(eq(users.id, user.id))
  );
  expect(row.mfaEnabledAt).not.toBeNull();
});

When("a cross-site page asks the API to delete my account with my password", async ({ page }) => {
  const client = await apiClient(page);
  state(page).response = await client.post("/api/v1/me/delete", {
    headers: { ...headers(page), origin: "https://evil.example", "sec-fetch-site": "cross-site" },
    data: { password: process.env.E2E_PASSWORD!, choices: [] },
  });
});

When("I delete my account through the API", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  scenario.setValue("api-delete:account-id", user.id);
  state(page).response = await post(page, "/api/v1/me/delete", { password: process.env.E2E_PASSWORD!, choices: [] });
});

Then("the account is gone with one deletion event", async ({ scenario }) => {
  const userId = scenario.getValue<string>("api-delete:account-id")!;
  const accounts = await withE2EDb((database) =>
    database.select({ id: users.id }).from(users).where(eq(users.id, userId))
  );
  expect(accounts).toHaveLength(0);
  await expect
    .poll(() =>
      withE2EDb((database) =>
        database
          .select({ id: activityEvents.id })
          .from(activityEvents)
          .where(and(eq(activityEvents.actorId, userId), eq(activityEvents.type, "account_deleted")))
      )
    )
    .toHaveLength(1);
});

// The combined scenario signs in again between session-ending calls; each later "refused" check replays that session.
When("I note my current session", async ({ page }) => {
  state(page).cookiesBefore = await page.context().cookies();
});

Then("the account security API answered 200 signed out to {string}", async ({ page }, redirectTo: string) => {
  const response = state(page).response!;
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ signedOut: true, redirectTo });
});

When("I regenerate my recovery codes through the API with a recovery code", async ({ page, scenario }) => {
  const [recoveryCode] = scenario.getValue<string[]>(RECOVERY_CODES_KEY)!;
  const response = await post(page, "/api/v1/me/mfa/recovery-codes", {
    password: process.env.E2E_PASSWORD!,
    code: recoveryCode,
  });
  state(page).response = response;
  if (response.status() === 200) scenario.setValue(RECOVERY_CODES_KEY, (await response.json()).recoveryCodes);
});

Then("the account security API answered 200 with ten new recovery codes", async ({ page, scenario }) => {
  const response = state(page).response!;
  expect(response.status()).toBe(200);
  const { recoveryCodes } = await response.json();
  expect(recoveryCodes).toHaveLength(10);
  expect(recoveryCodes).toEqual(scenario.getValue<string[]>(RECOVERY_CODES_KEY));
});

When("I turn off MFA through the API with my password and a recovery code", async ({ page, scenario }) => {
  const [recoveryCode] = scenario.getValue<string[]>(RECOVERY_CODES_KEY)!;
  state(page).response = await post(page, "/api/v1/me/mfa/disable", {
    password: process.env.E2E_PASSWORD!,
    code: recoveryCode,
  });
});

When("I sign in with the password {string}", async ({ page, scenario }, password: string) => {
  const user = await scenario.ensureCurrentUser();
  if (!page.url().includes("/sign-in")) await page.goto("/sign-in");
  await page.getByRole("textbox", { name: "Username" }).fill(user.username);
  await page.getByRole("textbox", { name: "Password" }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
});

When("I delete my account through the API with the password {string}", async ({ page, scenario }, password: string) => {
  const user = await scenario.ensureCurrentUser();
  scenario.setValue("api-delete:account-id", user.id);
  state(page).response = await post(page, "/api/v1/me/delete", { password, choices: [] });
});

Then("reloading the page lands on the sign-in page", async ({ page }) => {
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/sign-in/);
});
