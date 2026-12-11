import { createHash, randomUUID } from "node:crypto";
import { expect, request, type APIResponse, type Cookie, type Page } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { Secret, TOTP } from "otpauth";
import { activityEvents, authThrottle, trustedDevices, userSessions, users } from "../../../src/db/schema";
import { apiClient, markAnonymousApiRole } from "../anonymous-api";
import { withE2EDb } from "../e2e-db";
import { holdHttpRaceLock } from "../deletion-http-fixture";
import { After, Given, Then, When } from "../fixtures";
import { expectReplayedSessionRefused, expectSessionCookiesExpired } from "../api-support";

interface AccountSecurityState {
  response?: APIResponse;
  /** The responses of a burst of parallel requests. */
  burst?: APIResponse[];
  cookiesBefore: Cookie[];
  /** The session a scenario removes, and the token that authenticates it when the test made the row. */
  sessionId?: string;
  sessionToken?: string;
  /** A held `users` row lock, the pending request of the revoked session, and the version it must leave alone. */
  accountLock?: Awaited<ReturnType<typeof holdHttpRaceLock>>;
  pendingRequest?: Promise<{ status: number; code?: string }>;
  revoked?: { status: number; code?: string };
  versionBefore?: number;
}
const RECOVERY_CODES_KEY = "api-mfa:recovery-codes";
const states = new WeakMap<Page, AccountSecurityState>();
function state(page: Page): AccountSecurityState {
  const current = states.get(page);
  if (!current) throw new Error("Account security API state missing");
  return current;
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

Then("the response expires the session cookie", async ({ page }) => {
  expectSessionCookiesExpired(state(page).response!);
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

Then("the session I had before is refused by the API", async ({ page }) => {
  await expectReplayedSessionRefused(new URL(page.url()).origin, state(page).cookiesBefore);
});

/** A session row of the user's with a token the test knows, on its own device row. */
async function insertSession(userId: string, token: string): Promise<string> {
  const deviceId = randomUUID();
  const sessionId = randomUUID();
  await withE2EDb(async (database) => {
    const [account] = await database
      .select({ sessionVersion: users.sessionVersion })
      .from(users)
      .where(eq(users.id, userId));
    await database.insert(trustedDevices).values({
      id: deviceId,
      userId,
      tokenHash: createHash("sha256").update(randomUUID()).digest("hex"),
      label: "Account security API app",
      sessionVersion: account.sessionVersion,
    });
    await database.insert(userSessions).values({
      id: sessionId,
      userId,
      deviceId,
      client: "app",
      label: "Account security API app",
      tokenHash: createHash("sha256").update(token).digest("hex"),
      sessionVersion: account.sessionVersion,
      keepSignedIn: false,
      mfaEnrollmentRequired: false,
      expiresAt: new Date(Date.now() + 60 * 60_000),
      lastUsedAt: new Date(Date.now() - 60_000),
    });
  });
  return sessionId;
}
async function sessionExists(sessionId: string): Promise<boolean> {
  const rows = await withE2EDb((database) =>
    database.select({ id: userSessions.id }).from(userSessions).where(eq(userSessions.id, sessionId))
  );
  return rows.length > 0;
}

Given("another user has a session", async ({ page, scenario }) => {
  const { user } = await scenario.materialize({ user: { mother: "default", setCurrent: false } });
  state(page).sessionToken = randomUUID();
  state(page).sessionId = await insertSession(user!.id, state(page).sessionToken!);
});

Given("I have another session", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  state(page).sessionToken = randomUUID();
  state(page).sessionId = await insertSession(user.id, state(page).sessionToken!);
});

// Signing in made exactly one session for this browser; it is the one the request signs in with.
Given("this browser has a session", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  const sessions = await withE2EDb((database) =>
    database.select({ id: userSessions.id }).from(userSessions).where(eq(userSessions.userId, user.id))
  );
  expect(sessions).toHaveLength(1);
  state(page).sessionId = sessions[0].id;
});

When("I list my sessions through the API", async ({ page }) => {
  state(page).response = await (
    await apiClient(page)
  ).get("/api/v1/me/sessions", { headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin } });
});

Then(
  "the session list has my current browser and my other session, newest used first, with one current",
  async ({ page }) => {
    const response = state(page).response!;
    expect(response.status()).toBe(200);
    const sessions = await response.json();
    expect(sessions).toEqual([
      expect.objectContaining({
        client: "web",
        isCurrent: true,
        lastUsedAt: expect.any(String),
        label: expect.any(String),
      }),
      expect.objectContaining({
        id: state(page).sessionId,
        client: "app",
        label: "Account security API app",
        isCurrent: false,
      }),
    ]);
  }
);

When("I remove that session through the API", async ({ page }) => {
  state(page).response = await (
    await apiClient(page)
  ).delete(`/api/v1/me/sessions/${state(page).sessionId}`, { headers: headers(page), data: {} });
});

When("I remove an unknown session through the API", async ({ page }) => {
  state(page).response = await (
    await apiClient(page)
  ).delete(`/api/v1/me/sessions/${randomUUID()}`, { headers: headers(page), data: {} });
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

Then("the response leaves the device cookie alone", async ({ page }) => {
  const deviceCookies = state(page)
    .response!.headersArray()
    .filter(
      (candidate) => candidate.name.toLowerCase() === "set-cookie" && candidate.value.startsWith("arrivo_device=")
    );
  expect(deviceCookies).toEqual([]);
});

Then("the other user's session still exists", async ({ page }) => {
  expect(await sessionExists(state(page).sessionId!)).toBe(true);
});

Then("that session is gone", async ({ page }) => {
  expect(await sessionExists(state(page).sessionId!)).toBe(false);
});

// An app holds only its token: a request with both a bearer token and a cookie is a 400, so use a cookie-less client.
Then("that session's token is refused by the API", async ({ page }) => {
  const appClient = await request.newContext({
    baseURL: new URL(page.url()).origin,
    storageState: { cookies: [], origins: [] },
  });
  try {
    const response = await appClient.get("/api/v1/me", {
      headers: { authorization: `Bearer ${state(page).sessionToken}` },
    });
    expect(response.status()).toBe(401);
  } finally {
    await appClient.dispose();
  }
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
  // Issued by an enrollment through the API, or seeded by "my account has two-factor authentication on".
  const recoveryCode =
    scenario.getValue<string[]>(RECOVERY_CODES_KEY)?.[0] ?? scenario.getValue<string>("mfa:recovery-code")!;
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

Then("this browser holds a new device cookie", async ({ page }) => {
  const deviceToken = (cookies: Cookie[]) => cookies.find((cookie) => cookie.name === "arrivo_device")?.value;
  const before = deviceToken(state(page).cookiesBefore);
  expect(before).toBeDefined();
  const after = deviceToken(await page.context().cookies());
  expect(after).toBeDefined();
  expect(after).not.toBe(before);
});

// Revocation ordering without sleeps: a second transaction holds the account row, so the revoked session's request
// authenticates (a plain read) and then queues on the account lock. Only once Postgres reports it queued is the row
// deleted, and only then is the lock released, so the order is authenticate, revoke, lock every run.
After(async ({ page }) => {
  await states.get(page)?.accountLock?.close();
});

async function accountVersion(userId: string): Promise<number> {
  const [account] = await withE2EDb((database) =>
    database.select({ sessionVersion: users.sessionVersion }).from(users).where(eq(users.id, userId))
  );
  return account.sessionVersion;
}

Given("another transaction holds my account row lock", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  state(page).versionBefore = await accountVersion(user.id);
  state(page).accountLock = await holdHttpRaceLock("users", user.id);
});

When("that session asks the API to sign out everywhere", async ({ page }) => {
  const appClient = await request.newContext({
    baseURL: new URL(page.url()).origin,
    storageState: { cookies: [], origins: [] },
  });
  // Disposed once the answer is in: the request is left running until the lock is released.
  state(page).pendingRequest = (async () => {
    try {
      const response = await appClient.delete("/api/v1/me/sessions", {
        headers: { authorization: `Bearer ${state(page).sessionToken}`, "content-type": "application/json" },
        data: {},
      });
      const body = await response.json().catch(() => null);
      return { status: response.status(), code: body?.error?.code };
    } finally {
      await appClient.dispose();
    }
  })();
});

When("that session asks the API to delete my account", async ({ page }) => {
  const appClient = await request.newContext({
    baseURL: new URL(page.url()).origin,
    storageState: { cookies: [], origins: [] },
  });
  state(page).pendingRequest = (async () => {
    try {
      const response = await appClient.post("/api/v1/me/delete", {
        headers: { authorization: `Bearer ${state(page).sessionToken}`, "content-type": "application/json" },
        data: { password: process.env.E2E_PASSWORD!, choices: [] },
      });
      const body = await response.json().catch(() => null);
      return { status: response.status(), code: body?.error?.code };
    } finally {
      await appClient.dispose();
    }
  })();
});

Then("my account still exists", async ({ scenario }) => {
  const rows = await withE2EDb((database) =>
    database.select({ id: users.id }).from(users).where(eq(users.id, scenario.currentUser!.id))
  );
  expect(rows).toHaveLength(1);
});

When("that session is revoked while its request waits on the account lock", async ({ page }) => {
  const { accountLock, sessionId } = state(page);
  await accountLock!.waitForBlockedBy(accountLock!.pid, "users");
  await withE2EDb((database) => database.delete(userSessions).where(eq(userSessions.id, sessionId!)));
});

When("my account row lock is released", async ({ page }) => {
  await state(page).accountLock!.release();
  state(page).revoked = await state(page).pendingRequest!;
});

Then("that session's request answered {int} with code {string}", async ({ page }, status: number, code: string) => {
  const revoked = state(page).revoked!;
  expect(revoked.status).toBe(status);
  expect(revoked.code).toBe(code);
});

Then("no sign-out everywhere took effect", async ({ page, scenario }) => {
  expect(await accountVersion(scenario.currentUser!.id)).toBe(state(page).versionBefore);
});
