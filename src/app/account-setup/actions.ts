"use server";

import bcrypt from "bcryptjs";
import { AuthError } from "next-auth";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { signIn, signOut } from "@/auth";
import { eq } from "drizzle-orm";
import { users } from "@/db/schema";
import { db } from "@/db";
import {
  ActivityEventType,
  type ActivityIdentity,
  type PasswordPolicy,
  type SignInActionState,
  type AccountSetupActionState,
} from "@/data/types";
import { recordActivity } from "@/lib/activity";
import { endDatabaseSession, resolveSessionUser } from "@/lib/db-session";
import { completeAccountSetup } from "@/lib/account-setup-completion";
import {
  ACCOUNT_SETUP_COOKIE,
  ACCOUNT_SETUP_COOKIE_PATH,
  resolveAccountSetupContext,
} from "@/lib/account-setup-session";
import {
  PASSWORD_BCRYPT_COST,
  PASSWORD_POLICY_UNAVAILABLE_ERROR,
  failedPasswordField,
  validateNewPassword,
} from "@/lib/password-policy";
import { readPasswordPolicy } from "@/lib/password-policy-store";
import { isHttpsRequest } from "@/lib/request-origin";

async function clearSetupCookie(): Promise<void> {
  const jar = await cookies();
  jar.set(ACCOUNT_SETUP_COOKIE, "", {
    path: ACCOUNT_SETUP_COOKIE_PATH,
    maxAge: 0,
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(await headers()),
  });
}

// An unusable link is the generic unavailable page: nothing was saved, and the stale cookie is dropped on the way.
async function unavailable(): Promise<never> {
  await clearSetupCookie();
  return redirect("/account-setup");
}

export async function completeAccountSetupAction(
  _prev: AccountSetupActionState,
  formData: FormData
): Promise<AccountSetupActionState> {
  const name = String(formData.get("name") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  // A missing name costs no database work. The password is validated after the link checks, against current rules,
  // and before bcrypt: a bad form never hashes and leaves the link untouched.
  if (!name) return { error: "Name is required.", field: "name", name };

  const token = (await cookies()).get(ACCOUNT_SETUP_COOKIE)?.value;
  const context = await resolveAccountSetupContext(token, { headers: await headers() });
  if (context.status !== "ready" || !token) return unavailable();

  const userId = (await resolveSessionUser())?.id;
  if (userId && userId !== context.account.userId) return redirect("/account-setup");

  let policy: PasswordPolicy;
  try {
    policy = await readPasswordPolicy(db);
  } catch {
    return { error: PASSWORD_POLICY_UNAVAILABLE_ERROR, field: "password", name };
  }
  const passwordError = validateNewPassword(password, confirmPassword, policy);
  if (passwordError) return { error: passwordError, field: failedPasswordField(password, policy), name, policy };

  const passwordHash = await bcrypt.hash(password, PASSWORD_BCRYPT_COST);
  const completion = await completeAccountSetup(db, { token, name, passwordHash });
  if (!completion.ok) {
    if (completion.reason === "retry") {
      return { error: "Something went wrong. Try again.", field: "password", name };
    }
    return unavailable();
  }

  // Committed. Identities only: never the token, link or password.
  await clearSetupCookie();
  recordActivity({
    type: ActivityEventType.SetupCompleted,
    actor: { id: completion.userId, username: completion.username },
  });

  const signInFormData = new FormData();
  signInFormData.set("username", completion.username);
  signInFormData.set("password", password);
  signInFormData.set("redirectTo", "/trips");
  signInFormData.set("keepSignedIn", "true");
  // Before signIn, which redirects: a database cookie left behind would win over the Auth.js session. The link is
  // already consumed, so a failure here must not fail the completion.
  await endDatabaseSession().catch(() => {});
  try {
    await signIn("credentials", signInFormData);
  } catch (error) {
    // The account is finished; a refused sign-in only means the person signs in themselves.
    if (error instanceof AuthError) return redirect("/sign-in");
    throw error;
  }
  return undefined;
}

// Match ordinary auth sign-out: identity lookup is best effort and never blocks logout.
async function currentIdentity(): Promise<ActivityIdentity | null | undefined> {
  try {
    const userId = (await resolveSessionUser())?.id;
    if (!userId) return undefined;
    const [row] = await db.select({ id: users.id, username: users.username }).from(users).where(eq(users.id, userId));
    return row ?? null;
  } catch {
    return null;
  }
}

export async function signOutAndContinueSetupAction(
  _prev: SignInActionState,
  _formData: FormData
): Promise<SignInActionState> {
  // Confirmation carries no setup identity or token from the browser.
  void _formData;
  const token = (await cookies()).get(ACCOUNT_SETUP_COOKIE)?.value;
  const context = await resolveAccountSetupContext(token, { headers: await headers() });
  if (!token || context.status !== "ready") return unavailable();

  const identity = await currentIdentity();
  try {
    await endDatabaseSession();
    await signOut({ redirect: false });
  } catch {
    return { error: "Could not sign out. Try again." };
  }
  if (identity !== undefined) recordActivity({ type: ActivityEventType.SignOut, actor: identity });
  // Preserve the setup cookie and original expiry. The destination resolves database state again.
  redirect("/account-setup");
}
