// Sign-out over `/api/v1`. The Background signs in a scenario-owned account, so ending its session affects no other.
import { expect, request, type APIRequestContext, type APIResponse, type Page } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { Secret, TOTP } from "otpauth";
import { userSessions } from "../../../src/db/schema";
import { withE2EDb } from "../e2e-db";
import { After, Then, When } from "../fixtures";
import { headers } from "../api-support";

const responses = new WeakMap<Page, APIResponse>();

When("I sign out through the API", async ({ page }) => {
  responses.set(page, await page.request.delete("/api/v1/auth/session", { headers: headers(page), data: {} }));
});

Then("the sign-out API says to go to sign-in", async ({ page }) => {
  const response = responses.get(page)!;
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ signedOut: true, redirectTo: "/sign-in" });
});

Then("the sign-out API refuses the replayed cookie", async ({ page }) => {
  const response = responses.get(page)!;
  expect(response.status()).toBe(401);
  expect((await response.json()).error.code).toBe("unauthenticated");
});

// A two-factor challenge raced over `/api/v1`. The app holds a ticket from the password step and submits factors for
// it from a cookieless context, so only the ticket (never a session) ties the submissions together.
interface Challenge {
  api: APIRequestContext;
  ticket?: string;
  attempts: APIResponse[];
}
const challenges = new WeakMap<Page, Challenge>();
const SESSION_PATH = "/api/v1/auth/session";
const APP_HEADERS = { "content-type": "application/json", "x-arrivo-client": "app" };
const RECOVERY_CODE = "e2eaa-bbbbb";
const TOTP_SECRET_KEY = "mfa:totp-secret";

After(async ({ page }) => {
  await challenges.get(page)?.api.dispose();
  challenges.delete(page);
});

const authenticatorCode = (scenario: { getValue<T>(key: string): T | undefined }, offsetMs = 0) =>
  new TOTP({ secret: Secret.fromBase32(scenario.getValue<string>(TOTP_SECRET_KEY)!), digits: 6, period: 30 }).generate({
    timestamp: Date.now() + offsetMs,
  });

function submitFactor(challenge: Challenge, code: string) {
  return challenge.api.post(`${SESSION_PATH}/mfa`, {
    headers: APP_HEADERS,
    data: { client: "app", code, mfaTicket: challenge.ticket, label: "E2E challenge phone" },
  });
}

When("an app starts a two-factor sign-in through the API", async ({ page, scenario }) => {
  const challenge: Challenge = {
    api: await request.newContext({ baseURL: new URL(page.url()).origin, storageState: { cookies: [], origins: [] } }),
    attempts: [],
  };
  challenges.set(page, challenge);
  const response = await challenge.api.post(SESSION_PATH, {
    headers: APP_HEADERS,
    data: {
      client: "app",
      username: scenario.currentUser!.username,
      password: process.env.E2E_PASSWORD!,
      label: "E2E challenge phone",
    },
  });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.mfaRequired).toBe(true);
  challenge.ticket = body.mfaTicket;
});

When(
  "the app submits an authenticator code and a recovery code for that challenge at once",
  async ({ page, scenario }) => {
    const challenge = challenges.get(page)!;
    // Both are valid and distinct, so the account's factor bookkeeping cannot refuse either: only the challenge can.
    challenge.attempts = await Promise.all([
      submitFactor(challenge, authenticatorCode(scenario)),
      submitFactor(challenge, RECOVERY_CODE),
    ]);
  }
);

When("the app submits another valid authenticator code for that completed challenge", async ({ page, scenario }) => {
  const challenge = challenges.get(page)!;
  // The next time step is inside the server's drift window and was never spent, so the code itself is good.
  challenge.attempts = [await submitFactor(challenge, authenticatorCode(scenario, 30_000))];
});

When("the app submits a wrong code for that challenge", async ({ page }) => {
  const challenge = challenges.get(page)!;
  challenge.attempts = [await submitFactor(challenge, "000000")];
});

When("the app submits a valid authenticator code for that challenge", async ({ page, scenario }) => {
  const challenge = challenges.get(page)!;
  challenge.attempts = [await submitFactor(challenge, authenticatorCode(scenario))];
});

Then(
  "exactly one submission answered 200 with a session token and the other was refused as an invalid code",
  async ({ page }) => {
    const { attempts } = challenges.get(page)!;
    expect(attempts.map((response) => response.status()).sort()).toEqual([200, 401]);
    const refused = attempts.find((response) => response.status() === 401)!;
    expect((await refused.json()).error.code).toBe("invalid_code");
    const issued = await attempts.find((response) => response.status() === 200)!.json();
    expect(issued).toEqual({ mfaRequired: false, sessionToken: expect.any(String), deviceToken: expect.any(String) });
  }
);

Then("the app's second-factor attempt is refused as an invalid code", async ({ page }) => {
  const [response] = challenges.get(page)!.attempts;
  expect(response.status()).toBe(401);
  expect((await response.json()).error.code).toBe("invalid_code");
});

Then("the app's second-factor attempt answers 200 with a session token", async ({ page }) => {
  const [response] = challenges.get(page)!.attempts;
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({
    mfaRequired: false,
    sessionToken: expect.any(String),
    deviceToken: expect.any(String),
  });
});

Then("the account holds exactly one app session", async ({ scenario }) => {
  const rows = await withE2EDb((db) =>
    db
      .select({ id: userSessions.id })
      .from(userSessions)
      .where(and(eq(userSessions.userId, scenario.currentUser!.id), eq(userSessions.client, "app")))
  );
  expect(rows).toHaveLength(1);
});
