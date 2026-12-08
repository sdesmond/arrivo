import { test as setup } from "@playwright/test";
import fs from "fs";
import path from "path";
import { waitForApiResponse } from "./api-response";

const authFile = path.join("tests/e2e/.auth/user.json");

setup("authenticate", async ({ page }) => {
  fs.mkdirSync(path.dirname(authFile), { recursive: true });
  await page.goto("/sign-in");
  await page.getByRole("textbox", { name: "Username" }).fill(process.env.E2E_USERNAME!);
  await page.getByRole("textbox", { name: "Password" }).fill(process.env.E2E_PASSWORD!);
  const signedIn = waitForApiResponse(page, { method: "POST", path: "/api/v1/auth/session", timeoutMs: 30_000 });
  await page.getByRole("button", { name: "Sign in" }).click();
  await signedIn;
  await page.waitForURL("**/trips");
  await page.context().storageState({ path: authFile });
});
