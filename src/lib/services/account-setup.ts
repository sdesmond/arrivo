import "server-only";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import type { z } from "zod";
import { ActivityEventType, type AccountSetupResult, type AccountSetupStatus, type PasswordPolicy } from "@/data/types";
import { db } from "@/db";
import { recordActivity } from "@/lib/activity";
import { completeAccountSetup as commitAccountSetup } from "@/lib/account-setup-completion";
import {
  ACCOUNT_SETUP_COOKIE,
  accountSetupLinkCookie,
  resolveAccountSetupContext,
  type AccountSetupContext,
} from "@/lib/account-setup-session";
import type { completeAccountSetup as completeAccountSetupEndpoint } from "@/lib/api/contract/account-setup";
import { ApiError, LockedOutError } from "@/lib/api/errors";
import { resolveSessionUser } from "@/lib/db-session";
import {
  PASSWORD_BCRYPT_COST,
  PASSWORD_POLICY_UNAVAILABLE_ERROR,
  validateNewPassword,
  failedPasswordField,
} from "@/lib/password-policy";
import { readPasswordPolicy } from "@/lib/password-policy-store";
import { isHttpsRequest } from "@/lib/request-origin";
import { fieldRefusal } from "./account-security-internal";
import { signInWithPassword } from "./auth-session";

type ReadyContext = Extract<AccountSetupContext, { status: "ready" }>;

async function clearSetupCookie(requestHeaders: Headers): Promise<void> {
  (await cookies()).set(ACCOUNT_SETUP_COOKIE, "", accountSetupLinkCookie.clearOptions(isHttpsRequest(requestHeaders)));
}

function rulesUnavailable(): ApiError {
  return new ApiError({
    status: 503,
    code: "password_policy_unavailable",
    message: PASSWORD_POLICY_UNAVAILABLE_ERROR,
  });
}

async function currentRules(): Promise<PasswordPolicy> {
  try {
    return await readPasswordPolicy(db);
  } catch {
    throw rulesUnavailable();
  }
}

// The one answer for every unusable link, so nothing hints at which accounts exist.
function linkUnavailable(): ApiError {
  return new ApiError({ status: 404, code: "not_found", message: "This setup link can't be used." });
}

async function readLink(requestHeaders: Headers): Promise<{ token: string; context: ReadyContext } | undefined> {
  const token = (await cookies()).get(ACCOUNT_SETUP_COOKIE)?.value;
  const context = await resolveAccountSetupContext(token, { headers: requestHeaders });
  return context.status === "ready" && token ? { token, context } : undefined;
}

/**
 * What the setup link in this browser's cookie allows. An unusable link is the generic `unavailable` state and drops
 * the stale cookie. Never consumes or extends the link.
 */
export async function getAccountSetupStatus(requestHeaders: Headers): Promise<AccountSetupStatus> {
  const link = await readLink(requestHeaders);
  if (!link) {
    await clearSetupCookie(requestHeaders);
    return { state: "unavailable" };
  }
  const { account } = link.context;
  const userId = (await resolveSessionUser())?.id;
  if (userId && userId !== account.userId) return { state: "sign_out_required" };
  return { state: "ready", username: account.username, policy: await currentRules() };
}

/**
 * Finishes setup. Checks run in the order the form shows its fields: name, link, signed-in account, password rules,
 * then the hash. Nothing is written until the guarded completion commits, so any refusal leaves the link intact.
 *
 * The sign-in runs after the commit. If it is refused (throttle) the account is finished without a session: the
 * result says so and the page sends the person to /sign-in.
 */
export async function finishAccountSetup(
  { client, name: rawName, password, confirmPassword }: z.output<typeof completeAccountSetupEndpoint.body>,
  requestHeaders: Headers
): Promise<AccountSetupResult> {
  const name = rawName.trim();
  if (!name) throw fieldRefusal("name", "Name is required.");

  const link = await readLink(requestHeaders);
  if (!link) {
    await clearSetupCookie(requestHeaders);
    throw linkUnavailable();
  }

  const userId = (await resolveSessionUser())?.id;
  if (userId && userId !== link.context.account.userId)
    throw new ApiError({
      status: 409,
      code: "conflict",
      message: "This setup link is for another account. Sign out to continue.",
    });

  const policy = await currentRules();
  const passwordError = validateNewPassword(password, confirmPassword, policy);
  if (passwordError) throw fieldRefusal(failedPasswordField(password, policy), passwordError, policy);

  const passwordHash = await bcrypt.hash(password, PASSWORD_BCRYPT_COST);
  const completion = await commitAccountSetup(db, { token: link.token, name, passwordHash });
  if (!completion.ok) {
    if (completion.reason === "retry")
      throw new ApiError({ status: 503, code: "server_error", message: "Something went wrong. Try again." });
    await clearSetupCookie(requestHeaders);
    throw linkUnavailable();
  }

  // Committed. Identities only: never the token, link or password.
  await clearSetupCookie(requestHeaders);
  recordActivity({
    type: ActivityEventType.SetupCompleted,
    actor: { id: completion.userId, username: completion.username },
  });

  try {
    // A held database session is replaced by startSession; a brand-new account stays signed in like "Keep me signed in".
    const signedIn = await signInWithPassword(
      { client, username: completion.username, password, keepSignedIn: true },
      requestHeaders
    );
    return { signedIn: !signedIn.mfaRequired };
  } catch (error) {
    if (error instanceof ApiError || error instanceof LockedOutError) return { signedIn: false };
    throw error;
  }
}
