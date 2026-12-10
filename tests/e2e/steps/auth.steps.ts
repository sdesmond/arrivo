import { expect, type Page } from "@playwright/test";
import { Given, When, Then } from "../fixtures";
import { waitForApiResponse } from "../api-response";
import { DATABASE_SESSION_COOKIE, storedSession } from "../session-cookie";
import { UNKNOWN_USERNAME_KEY, WRONG_PASSWORD } from "../sign-in-attempts";

const PARALLEL_SIGN_INS = 10;
const BURST_CODES_KEY = "auth.parallelSignInCodes";
const HELD_SESSION_KEY = "auth.heldSessionCookie";
const SIGN_IN_PATH = "/api/v1/auth/session";

/** Clicks Sign in and waits for the refusal, which waitForApiResponse would treat as a failure. */
async function submitRefusedSignIn(page: Page) {
  // bcrypt and the throttle transaction can run past the 5s default when the whole suite loads the server.
  const response = page.waitForResponse(
    (candidate) => candidate.request().method() === "POST" && new URL(candidate.url()).pathname === SIGN_IN_PATH,
    { timeout: 15_000 }
  );
  await page.getByRole("button", { name: "Sign in" }).click();
  expect((await response).status()).toBe(401);
  await expect(page.locator("#form-error")).toHaveText("Invalid username or password.");
}

When("I enter valid credentials", async ({ page }) => {
  await page.getByRole("textbox", { name: "Username" }).fill(process.env.E2E_USERNAME!);
  await page.getByRole("textbox", { name: "Password" }).fill(process.env.E2E_PASSWORD!);
});

When("I enter an incorrect password", async ({ page }) => {
  await page.getByRole("textbox", { name: "Username" }).fill(process.env.E2E_USERNAME!);
  await page.getByRole("textbox", { name: "Password" }).fill("wrong-password");
});

When("I submit the sign-in form", async ({ page }) => {
  await page.getByRole("button", { name: "Sign in" }).click();
});

Then("I should see a sign-in error message", async ({ page }) => {
  await expect(page.getByRole("alert")).toBeVisible();
});

When("I sign out", async ({ page, scenario }) => {
  const logOut = page.getByRole("menuitem", { name: "Log out", exact: true });
  // The trigger is server-rendered, so a click before hydration opens nothing; retry until the menu is up.
  await expect(async () => {
    if (!(await logOut.isVisible())) await page.getByRole("button", { name: "Account menu", exact: true }).click();
    await expect(logOut).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await logOut.click();
  await page.waitForURL("**/sign-in");
  scenario.signOut();
});

When("I tab to the username field and type valid credentials", async ({ page }) => {
  const usernameField = page.getByRole("textbox", { name: "Username" });
  const passwordField = page.getByRole("textbox", { name: "Password" });

  await expect(usernameField).toBeVisible();

  for (let attemptIndex = 0; attemptIndex < 4; attemptIndex += 1) {
    await page.keyboard.press("Tab");
    if (await usernameField.evaluate((element) => element === document.activeElement)) {
      break;
    }
  }

  await expect(usernameField).toBeFocused();
  await page.keyboard.type(process.env.E2E_USERNAME!);
  await page.keyboard.press("Tab");
  await expect(passwordField).toBeFocused();
  await page.keyboard.type(process.env.E2E_PASSWORD!);
});

When("I press Enter to submit", async ({ page }) => {
  await page.keyboard.press("Enter");
});

async function failSignIns(page: Page, username: string, attempts: number) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await page.getByRole("textbox", { name: "Username" }).fill(username);
    await page.getByRole("textbox", { name: "Password" }).fill(`wrong-password-${attempt}`);
    await submitRefusedSignIn(page);
    // The form resets after each failure; refilling before that lands would be wiped and fail validation.
    await expect(page.getByRole("textbox", { name: "Username" })).toHaveValue("");
  }
}

async function expectLockoutMessage(page: Page) {
  await expect(page.locator("#form-error")).toHaveText(/Too many attempts\. Try again in \d+ minutes?\./);
  await expect(page).toHaveURL(/\/sign-in/);
}

When("I enter the wrong password for my account {int} times", async ({ page, scenario }, attempts: number) => {
  const user = await scenario.ensureCurrentUser();
  await failSignIns(page, user.username, attempts);
});

Given("I have signed in and out on this browser", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  await page.context().clearCookies();
  await page.goto("/sign-in");
  await page.getByRole("textbox", { name: "Username" }).fill(user.username);
  await page.getByRole("textbox", { name: "Password" }).fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/trips");
  await page.getByRole("button", { name: "Account menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Log out", exact: true }).click();
  await page.waitForURL("**/sign-in");
  scenario.signOut();
});

When(
  "someone enters the wrong password for my account {int} times on another browser",
  async ({ page, scenario }, attempts: number) => {
    const user = await scenario.ensureCurrentUser();
    const other = await scenario.openSecondSession(page);
    try {
      await other.page.goto("/sign-in");
      await failSignIns(other.page, user.username, attempts);
      // Even the right password is refused there now.
      await other.page.getByRole("textbox", { name: "Username" }).fill(user.username);
      await other.page.getByRole("textbox", { name: "Password" }).fill(process.env.E2E_PASSWORD!);
      await other.page.getByRole("button", { name: "Sign in" }).click();
      await expectLockoutMessage(other.page);
    } finally {
      await other.context.close();
    }
  }
);

When("I sign in to my account with the correct password", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  await page.getByRole("textbox", { name: "Username" }).fill(user.username);
  await page.getByRole("textbox", { name: "Password" }).fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
});

Then("I should see a sign-in lockout message", async ({ page }) => {
  await expectLockoutMessage(page);
});

When("I sign in to my account with Keep me signed in ticked", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  await page.getByRole("textbox", { name: "Username" }).fill(user.username);
  await page.getByRole("textbox", { name: "Password" }).fill(process.env.E2E_PASSWORD!);
  await page.getByRole("checkbox", { name: "Keep me signed in" }).check();
  const response = waitForApiResponse(page, { method: "POST", path: SIGN_IN_PATH, timeoutMs: 15_000 });
  await page.getByRole("button", { name: "Sign in" }).click();
  await response;
});

/** The `code` Auth.js puts on the error URL it answers a refused credentials POST with ("credentials" or "locked"). */
async function signInErrorCode(page: Page, username: string, password: string, csrfToken: string): Promise<string> {
  const response = await page.request.post("/api/auth/callback/credentials", {
    form: { csrfToken, json: "true", username, password },
    headers: { "X-Auth-Return-Redirect": "1" },
    maxRedirects: 0,
    timeout: 30_000,
  });
  expect(response.status()).toBeLessThan(500);
  const location = response.headers()["location"] ?? ((await response.json()) as { url: string }).url;
  return new URL(location, page.url()).searchParams.get("code") ?? "";
}

When("ten wrong passwords for my account are posted to the sign-in callback at once", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  const { csrfToken } = (await (await page.request.get("/api/auth/csrf")).json()) as { csrfToken: string };
  const codes = await Promise.all(
    Array.from({ length: PARALLEL_SIGN_INS }, (_unused, index) =>
      signInErrorCode(page, user.username, `wrong-password-${index}`, csrfToken)
    )
  );
  scenario.setValue(BURST_CODES_KEY, codes);
});

Then("no more of those passwords were checked than the failure budget allows", async ({ scenario }) => {
  const budget = Number(process.env.AUTH_MAX_FAILURES) || 5;
  const checked = (scenario.getValue<string[]>(BURST_CODES_KEY) ?? []).filter((code) => code !== "locked");
  expect(checked.length).toBeGreaterThan(0);
  expect(checked.length).toBeLessThanOrEqual(budget);
});

Then("the rest were refused as locked out", async ({ scenario }) => {
  const codes = scenario.getValue<string[]>(BURST_CODES_KEY) ?? [];
  expect(codes.filter((code) => code === "locked").length).toBeGreaterThan(0);
  expect(codes.every((code) => code === "locked" || code === "credentials")).toBe(true);
});

async function submitSignIn(page: Page, username: string, password: string) {
  await page.getByRole("textbox", { name: "Username" }).fill(username);
  await page.getByRole("textbox", { name: "Password" }).fill(password);
  await submitRefusedSignIn(page);
}

When("I submit the wrong password for my account", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  await submitSignIn(page, user.username, WRONG_PASSWORD);
});

When("I submit the wrong password for an account that does not exist", async ({ page, scenario }) => {
  const username = scenario.uniqueUsername("ghost");
  scenario.setValue(UNKNOWN_USERNAME_KEY, username);
  await submitSignIn(page, username, WRONG_PASSWORD);
});

Then("my browser holds a database session", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  const cookies = await page.context().cookies();
  const cookie = cookies.find((candidate) => candidate.name === DATABASE_SESSION_COOKIE);
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/", secure: false });
  // Kept signed in: the cookie outlives the stored session, whose expiry is the one that counts.
  expect(cookie!.expires).toBeGreaterThan(Date.now() / 1000 + 399 * 24 * 60 * 60);
  expect(cookies.some((candidate) => candidate.name.includes("session-token"))).toBe(false);
  expect(await storedSession(page)).toMatchObject({ userId: user.id, client: "web", keepSignedIn: true });
  scenario.setValue(HELD_SESSION_KEY, cookie!.value);
});

async function readMyProfile(page: Page, cookie?: string) {
  return page.request.get("/api/v1/me", {
    headers: {
      "x-arrivo-client": "web",
      origin: new URL(page.url()).origin,
      ...(cookie ? { cookie: `${DATABASE_SESSION_COOKIE}=${cookie}` } : {}),
    },
  });
}

Then("that session works on a page and the API", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/profile/);
  const response = await readMyProfile(page);
  expect(response.status()).toBe(200);
  expect((await response.json()).id).toBe(user.id);
});

Then("the session cookie I held is refused by the API", async ({ page, scenario }) => {
  const held = scenario.getValue<string>(HELD_SESSION_KEY)!;
  const response = await readMyProfile(page, held);
  expect(response.status()).toBe(401);
  expect((await response.json()).error.code).toBe("unauthenticated");
});
