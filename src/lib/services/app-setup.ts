import "server-only";
import bcrypt from "bcryptjs";
import type { z } from "zod";
import { ActivityEventType, type PasswordPolicy } from "@/data/types";
import { db } from "@/db";
import { recordActivity } from "@/lib/activity";
import type { createFirstAdmin as createFirstAdminEndpoint } from "@/lib/api/contract/auth";
import { ApiError } from "@/lib/api/errors";
import { bootstrapFirstAccount } from "@/lib/app-bootstrap";
import { isAppSetupOpen } from "@/lib/app-setup";
import { PASSWORD_BCRYPT_COST, PASSWORD_POLICY_UNAVAILABLE_ERROR, validateNewPassword } from "@/lib/password-policy";
import { readPasswordPolicy } from "@/lib/password-policy-store";
import { isUniqueViolationOn } from "@/lib/sql-state";
import { detectPreferredCurrency } from "@/lib/utils";
import { normalizeUsername, validateUsername } from "@/lib/username";
import { FIELD_LIMITS, overLimitMessage } from "@/lib/validation-limits";
import { fieldRefusal } from "./account-security-internal";
import { signInWithPassword } from "./auth-session";

/** The case-insensitive username index (schema.ts); any other unique violation is not a taken username. */
const USERNAME_UNIQUE_INDEX = "users_username_lower_unique";

function setupComplete(): ApiError {
  return new ApiError({ status: 409, code: "conflict", message: "Setup is already complete. Sign in to continue." });
}

/**
 * Creates the first admin and signs them in. The checks run in the order the form shows its fields; each refusal
 * names its field. `bootstrapFirstAccount` decides atomically whether setup is still open, so a stale open form or a
 * second attempt writes nothing.
 *
 * The sign-in runs after the commit. If it fails (throttle, database blip) the admin exists without a session: the
 * error propagates rather than rolling back, and the user signs in at /sign-in, where the closed /setup page already
 * sends them.
 */
export async function createFirstAdmin(
  {
    client,
    username: rawUsername,
    name: rawName,
    password,
    confirmPassword,
  }: z.output<typeof createFirstAdminEndpoint.body>,
  requestHeaders: Headers
): Promise<void> {
  const username = normalizeUsername(rawUsername);
  const name = rawName.trim();

  const usernameError = validateUsername(username);
  if (usernameError) throw fieldRefusal("username", usernameError);
  if (!name) throw fieldRefusal("name", "Name is required.");
  if (name.length > FIELD_LIMITS.profileName) {
    throw fieldRefusal("name", overLimitMessage("Name", FIELD_LIMITS.profileName));
  }
  // PostgreSQL text cannot store NUL, so it would surface as a 500 after the hash was paid for.
  if (name.includes("\0")) throw fieldRefusal("name", "Text must not contain a null character.");

  let policy: PasswordPolicy;
  try {
    policy = await readPasswordPolicy(db);
  } catch {
    throw new ApiError({
      status: 503,
      code: "password_policy_unavailable",
      message: PASSWORD_POLICY_UNAVAILABLE_ERROR,
    });
  }
  const passwordError = validateNewPassword(password, confirmPassword, policy);
  if (passwordError) throw fieldRefusal("password", passwordError, policy);

  // A cheap read before the bcrypt hash: this route is public, so a closed app must not buy anyone free hashing. The
  // transaction below stays the authority, since it decides under a row lock.
  if (!(await isAppSetupOpen())) throw setupComplete();

  const currency = detectPreferredCurrency(requestHeaders.get("accept-language") ?? "");
  const passwordHash = await bcrypt.hash(password, PASSWORD_BCRYPT_COST);
  let result: Awaited<ReturnType<typeof bootstrapFirstAccount>>;
  try {
    result = await bootstrapFirstAccount(db, { username, name, passwordHash, currency });
  } catch (error) {
    if (isUniqueViolationOn(error, USERNAME_UNIQUE_INDEX)) throw fieldRefusal("username", "That username is taken.");
    throw error;
  }
  if (!result.ok) throw setupComplete();
  // Committed; recorded before the sign-in so creation precedes that account's first sign-in.
  recordActivity({
    type: ActivityEventType.AccountCreated,
    actor: { id: result.userId, username: result.username },
  });

  // A brand-new account on the browser that created it stays signed in like a ticked "Keep me signed in".
  await signInWithPassword({ client, username, password, keepSignedIn: true }, requestHeaders);
}
