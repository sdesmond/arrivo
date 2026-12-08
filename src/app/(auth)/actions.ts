"use server";

import { signIn } from "@/auth";
import { db } from "@/db";
import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import { detectPreferredCurrency } from "@/lib/utils";
import { ActivityEventType, type PasswordPolicy } from "@/data/types";
import { recordActivity } from "@/lib/activity";
import { endDatabaseSession } from "@/lib/db-session";
import { bootstrapFirstAccount } from "@/lib/app-bootstrap";
import { isUniqueViolation } from "@/lib/error-utils";
import { PASSWORD_BCRYPT_COST, PASSWORD_POLICY_UNAVAILABLE_ERROR, validateNewPassword } from "@/lib/password-policy";
import { readPasswordPolicy } from "@/lib/password-policy-store";
import { normalizeUsername, validateUsername } from "@/lib/username";

type ActionState = { error?: string; policy?: PasswordPolicy } | undefined;

export async function setupAdminAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const username = normalizeUsername(String(formData.get("username") ?? ""));
  const password = String(formData.get("password") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  const usernameError = validateUsername(username);
  if (usernameError) return { error: usernameError };
  if (!name) return { error: "Name is required." };
  let policy: PasswordPolicy;
  try {
    policy = await readPasswordPolicy(db);
  } catch {
    return { error: PASSWORD_POLICY_UNAVAILABLE_ERROR };
  }
  const passwordError = validateNewPassword(password, confirmPassword, policy);
  if (passwordError) return { error: passwordError, policy };

  const acceptLanguage = (await headers()).get("accept-language") ?? "";
  const currency = detectPreferredCurrency(acceptLanguage);
  const passwordHash = await bcrypt.hash(password, PASSWORD_BCRYPT_COST);
  try {
    const result = await bootstrapFirstAccount(db, { username, name, passwordHash, currency });
    if (!result.ok) return { error: "Setup is already complete. Sign in to continue." };
    // Committed; recorded before the auto sign-in so creation precedes that account's first sign-in.
    recordActivity({
      type: ActivityEventType.AccountCreated,
      actor: { id: result.userId, username: result.username },
    });
  } catch (error) {
    if (isUniqueViolation(error)) return { error: "That username is taken." };
    throw error;
  }

  const signInFormData = new FormData();
  signInFormData.set("username", username);
  signInFormData.set("password", password);
  signInFormData.set("redirectTo", "/trips");
  // A brand-new account on the browser that created it stays signed in like a ticked "Keep me signed in".
  signInFormData.set("keepSignedIn", "true");

  // Before signIn, which redirects: a database cookie left behind would win over the Auth.js session.
  await endDatabaseSession();
  await signIn("credentials", signInFormData);
}
