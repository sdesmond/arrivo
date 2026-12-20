import { createHash } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { Secret, TOTP } from "otpauth";
import { mfaRecoveryCodes, users } from "../../../src/db/schema";
import { encryptField } from "../../../src/lib/field-encryption";
import { withE2EDb } from "../e2e-db";
import { Given, When, Then } from "../fixtures";
import { DATABASE_SESSION_COOKIE, storedSession } from "../session-cookie";

const TOTP_SECRET_KEY = "mfa:totp-secret";
const RECOVERY_CODE_KEY = "mfa:recovery-code";
const SPARE_RECOVERY_CODE_KEY = "mfa:spare-recovery-code";
const NEW_RECOVERY_CODE_KEY = "mfa:new-recovery-code";
const STEP_MS = 30_000;
const MFA_PATH = "/api/v1/auth/session/mfa";
const TICKET_COOKIE = "arrivo_mfa";
// The throttle transaction can run past the 5s default when the whole suite loads the server.
const CODE_TIMEOUT_MS = 15_000;

// Also uses "I open the Security section" and "I should see the sign-in notice" from profile.steps.ts.

// The step after "now": the server accepts one step of drift, and a code from the step enrollment just used
// would be rejected as a replay.
function nextCode(secret: string): string {
  return new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 }).generate({
    timestamp: Date.now() + STEP_MS,
  });
}

function totpSecret(scenario: { getValue<T>(key: string): T | undefined }): string {
  const secret = scenario.getValue<string>(TOTP_SECRET_KEY);
  if (!secret) throw new Error("No TOTP secret recorded for this scenario.");
  return secret;
}

/** Submits a code and waits for the answer, which must carry the expected status. */
async function submitCode(page: Page, code: string, status = 204) {
  const input = page.getByRole("textbox", { name: /Authentication code|Recovery code/ });
  await input.fill(code);
  // Not waitForApiResponse: it treats a refusal as a failure.
  const response = page.waitForResponse(
    (candidate) => candidate.request().method() === "POST" && new URL(candidate.url()).pathname === MFA_PATH,
    { timeout: CODE_TIMEOUT_MS }
  );
  await page.getByRole("button", { name: "Verify" }).click();
  expect((await response).status()).toBe(status);
  if (status === 204) return;
  // The response event fires before the form handles the refusal. It then clears the field, and a code typed
  // in that gap is wiped, so the next Verify click sends nothing. The same error text from an earlier refusal
  // stays on screen, so the text cannot tell the two apart; the emptied field and the enabled button can.
  await expect(input).toHaveValue("");
  await expect(page.getByRole("button", { name: "Verify" })).toBeEnabled();
}

Given("my account has two-factor authentication on", async ({ scenario }) => {
  const user = await scenario.ensureCurrentUser();
  const secret = new Secret({ size: 20 }).base32;
  const recoveryCode = "e2eaa-bbbbb";
  // A second code nothing spends, so regeneration can be shown to retire codes it never saw used.
  const spareRecoveryCode = "e2ecc-ddddd";

  await withE2EDb(async (db) => {
    await db
      .update(users)
      .set({ totpSecret: encryptField(secret), mfaEnabledAt: new Date() })
      .where(eq(users.id, user.id));
    // Same normalization + SHA-256 as hashRecoveryCode() in src/lib/mfa.ts (server-only, so not importable here).
    const hash = (code: string) =>
      createHash("sha256")
        .update(code.replace(/[^a-z0-9]/g, ""))
        .digest("hex");
    await db.insert(mfaRecoveryCodes).values([
      { userId: user.id, codeHash: hash(recoveryCode) },
      { userId: user.id, codeHash: hash(spareRecoveryCode) },
    ]);
  });

  scenario.setValue(TOTP_SECRET_KEY, secret);
  scenario.setValue(RECOVERY_CODE_KEY, recoveryCode);
  scenario.setValue(SPARE_RECOVERY_CODE_KEY, spareRecoveryCode);
});

When("I open my profile's Security section", async ({ page }) => {
  await page.goto("/profile");
  await page.getByRole("tab", { name: "Security" }).click();
  await expect(page.getByRole("tabpanel", { name: "Security" })).toBeVisible();
});

When("I set up two-factor authentication with my authenticator app", async ({ page, scenario }) => {
  await page.getByRole("button", { name: "Set up two-factor authentication" }).click();
  const dialog = page.getByRole("dialog", { name: "Set up two-factor authentication" });
  await expect(dialog.getByAltText("QR code for your authenticator app")).toBeVisible();

  const secret = (await dialog.getByTestId("mfa-setup-key").textContent())?.trim() ?? "";
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  scenario.setValue(TOTP_SECRET_KEY, secret);

  const now = new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 }).generate();
  await dialog.getByLabel("Code from your app").fill(now);
  await dialog.getByRole("button", { name: "Turn on" }).click();
});

Then("I should see {int} recovery codes", async ({ page }, count: number) => {
  const list = page.getByRole("list", { name: "Recovery codes" });
  await expect(list).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(count);
});

When("I confirm I saved my recovery codes", async ({ page, scenario }) => {
  await page.getByRole("button", { name: "I saved these" }).click();
  await page.waitForURL("**/sign-in?notice=*");
  scenario.signOut();
});

When("I sign in with my password", async ({ page, scenario }) => {
  const user = await scenario.ensureCurrentUser();
  if (!page.url().includes("/sign-in")) await page.goto("/sign-in");
  await page.getByRole("textbox", { name: "Username" }).fill(user.username);
  await page.getByRole("textbox", { name: "Password" }).fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
});

Then("the code step left a database session and no ticket", async ({ page }) => {
  const names = (await page.context().cookies()).map((cookie) => cookie.name);
  expect(names).toContain(DATABASE_SESSION_COOKIE);
  expect(names).not.toContain(TICKET_COOKIE);
  expect(await storedSession(page)).toBeDefined();
});

// The path is what keeps the browser from sending the ticket anywhere else.
Then("the sign-in ticket cookie is limited to the code step", async ({ page }) => {
  const ticket = (await page.context().cookies()).find((cookie) => cookie.name === TICKET_COOKIE);
  expect(ticket).toMatchObject({ path: MFA_PATH, httpOnly: true, sameSite: "Lax" });
});

When("I use up the code budget with wrong authentication codes", async ({ page }) => {
  const budget = Number(process.env.AUTH_MAX_FAILURES) || 5;
  for (let attempt = 1; attempt <= budget; attempt += 1) {
    // Five digits can never be a valid code.
    await submitCode(page, "00000", 401);
    // The form resets after each failure; refilling before that lands would be wiped.
    await expect(page.getByRole("textbox", { name: "Authentication code" })).toHaveValue("");
  }
});

When("I enter the next code from my authenticator app and am refused as locked out", async ({ page, scenario }) => {
  await submitCode(page, nextCode(totpSecret(scenario)), 429);
});

Then("I should see a two-factor lockout message", async ({ page }) => {
  await expect(page.locator("#mfa-error")).toHaveText(/Too many attempts\. Try again in \d+ minutes?\./);
  await expect(page).toHaveURL(/\/sign-in/);
});

Then("I should be asked for an authentication code", async ({ page }) => {
  await expect(page.getByRole("textbox", { name: "Authentication code" })).toBeFocused();
});

When("I enter the next code from my authenticator app", async ({ page, scenario }) => {
  await expect(page.getByRole("textbox", { name: "Authentication code" })).toBeVisible();
  await submitCode(page, nextCode(totpSecret(scenario)));
});

When(
  "I enter the next code from my authenticator app and ask not to be asked again on this browser",
  async ({ page, scenario }) => {
    await expect(page.getByRole("textbox", { name: "Authentication code" })).toBeVisible();
    await page.getByRole("checkbox", { name: "Don't ask for a code on this browser for 30 days" }).check();
    await submitCode(page, nextCode(totpSecret(scenario)));
  }
);

When("I sign out this browser from the session list", async ({ page, scenario }) => {
  // Signing out the session you're on ends it straight away; the browser stays trusted for two-factor.
  const response = page.waitForResponse(
    (candidate) => candidate.request().method() === "DELETE" && candidate.url().includes("/api/v1/me/sessions/")
  );
  await page.getByRole("button", { name: /^Sign out .* \(this browser\)$/ }).click();
  expect((await response).status()).toBe(200);
  await page.waitForURL("**/sign-in");
  scenario.signOut();
});

When("I enter a recovery code", async ({ page, scenario }) => {
  await page.getByRole("button", { name: "Use a recovery code" }).click();
  await submitCode(page, scenario.getValue<string>(RECOVERY_CODE_KEY)!);
});

When("I enter a used recovery code", async ({ page, scenario }) => {
  await page.getByRole("button", { name: "Use a recovery code" }).click();
  await submitCode(page, scenario.getValue<string>(RECOVERY_CODE_KEY)!, 401);
});

Then("I should see the two-factor error {string}", async ({ page }, text: string) => {
  await expect(page.locator("#mfa-error")).toHaveText(text);
  await expect(page).toHaveURL(/\/sign-in/);
});

When("I turn off two-factor authentication with my password and a code", async ({ page, scenario }) => {
  await page.getByRole("button", { name: "Turn off two-factor authentication" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Current password").fill(process.env.E2E_PASSWORD!);
  // The sign-in above already spent the newest authenticator step, so confirm with the unused recovery code.
  await dialog.getByLabel("Code from your app or a recovery code").fill(scenario.getValue<string>(RECOVERY_CODE_KEY)!);
  await dialog.getByRole("button", { name: "Turn off" }).click();
  await page.waitForURL("**/sign-in?notice=*");
  scenario.signOut();
});

When("I regenerate my recovery codes with my password and a recovery code", async ({ page, scenario }) => {
  await page.getByRole("button", { name: "Regenerate recovery codes" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Current password").fill(process.env.E2E_PASSWORD!);
  // The sign-in above already spent the newest authenticator step, so confirm with the unused recovery code.
  await dialog.getByLabel("Code from your app or a recovery code").fill(scenario.getValue<string>(RECOVERY_CODE_KEY)!);
  const response = page.waitForResponse(
    (candidate) => candidate.request().method() === "POST" && candidate.url().endsWith("/api/v1/me/mfa/recovery-codes")
  );
  await dialog.getByRole("button", { name: "Regenerate codes" }).click();
  expect((await response).status()).toBe(200);
});

When("I save the new recovery codes", async ({ page, scenario }) => {
  const codes = await page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem").allTextContents();
  scenario.setValue(NEW_RECOVERY_CODE_KEY, codes[0].trim());
  await page.getByRole("button", { name: "I saved these" }).click();
  await expect(page.getByRole("list", { name: "Recovery codes" })).toHaveCount(0);
});

When("I enter my old recovery code", async ({ page, scenario }) => {
  await page.getByRole("button", { name: "Use a recovery code" }).click();
  await submitCode(page, scenario.getValue<string>(RECOVERY_CODE_KEY)!, 401);
});

When("I enter my old recovery code that was never used", async ({ page, scenario }) => {
  await submitCode(page, scenario.getValue<string>(SPARE_RECOVERY_CODE_KEY)!, 401);
});

When("I enter a new recovery code", async ({ page, scenario }) => {
  const toggle = page.getByRole("button", { name: "Use a recovery code" });
  if (await toggle.isVisible()) await toggle.click();
  await submitCode(page, scenario.getValue<string>(NEW_RECOVERY_CODE_KEY)!);
});

Then("optional two-factor enrollment is available", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Set up two-factor authentication", exact: true })).toBeEnabled();
  await expect(page.getByText("Two-factor authentication is required for your account.", { exact: true })).toHaveCount(
    0
  );
});
