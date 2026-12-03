import "server-only";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { credentialAuthorizations, trustedDevices, users } from "@/db/schema";
import { ActivityEventType, SignInNotice, type Actor, type PasswordPolicy, type SessionEnded } from "@/data/types";
import { recordActivity } from "@/lib/activity";
import { ApiError, LockedOutError } from "@/lib/api/errors";
import { endApiSession } from "@/lib/api/session";
import { accountTarget, checkThrottle, clearFailures, lockoutMessage, recordFailure } from "@/lib/auth-throttle";
import {
  PASSWORD_BCRYPT_COST,
  PASSWORD_POLICY_UNAVAILABLE_ERROR,
  validatePasswordAgainstPolicy,
} from "@/lib/password-policy";
import { readPasswordPolicy } from "@/lib/password-policy-store";
import { bumpSessionVersion, lockCurrentSecurityVersion } from "@/lib/session-version";
import { DEVICE_COOKIE, forgetTrustedDevice } from "@/lib/trusted-devices";

/**
 * Bumps the account's session version, which invalidates every token issued before, then ends this session. A
 * session revoked after authentication fails the lock and is refused without a second bump.
 */
export async function signOutEverywhere(actor: Actor): Promise<SessionEnded> {
  const current = await db.transaction(async (transaction) => {
    if (!(await lockCurrentSecurityVersion(transaction, actor.userId, actor.sessionVersion))) return false;
    await bumpSessionVersion(actor.userId, transaction);
    return true;
  });
  if (!current) throw new ApiError(401, "unauthenticated", "Sign in to continue.");
  return endApiSession(`/sign-in?notice=${SignInNotice.SignedOutEverywhere}`);
}

/**
 * Removes the caller's own trusted browser under the version lock; a missing or foreign id deletes nothing. Removing
 * the browser making the request ends this session too, and answers with where to go; any other id answers `null`.
 */
export async function removeTrustedDevice(actor: Actor, deviceId: string): Promise<SessionEnded | null> {
  const cookieJar = await cookies();
  const outcome = await db.transaction(async (transaction) => {
    if (!(await lockCurrentSecurityVersion(transaction, actor.userId, actor.sessionVersion))) return null;
    return forgetTrustedDevice(actor.userId, deviceId, cookieJar.get(DEVICE_COOKIE)?.value, transaction);
  });
  if (!outcome) throw new ApiError(401, "unauthenticated", "Sign in to continue.");
  if (!outcome.wasCurrent) return null;
  cookieJar.delete(DEVICE_COOKIE);
  return endApiSession("/sign-in");
}

const WRONG_CURRENT_PASSWORD = "Current password is incorrect.";
const NO_PASSWORD_SET = "No password set on this account.";

function fieldRefusal(field: string, message: string, policy?: PasswordPolicy): ApiError {
  return new ApiError(422, "validation_failed", message, { [field]: [message] }, undefined, undefined, policy);
}

/**
 * Replaces the caller's password after re-checking the current one, which has its own failure budget. The new
 * password is judged against the rules read for this request, and hashed before the transaction so the account row is
 * locked only for the compare and the writes. A change signs the account out everywhere: it bumps the session version,
 * forgets every trusted browser and voids unused reset and recovery links. The activity event is recorded before this
 * session ends, and there is no separate logout event.
 */
export async function changePassword(
  actor: Actor,
  { currentPassword, newPassword }: { currentPassword: string; newPassword: string }
): Promise<SessionEnded> {
  const throttleTargets = [accountTarget("pwchange", actor.userId)];
  const throttle = await checkThrottle(throttleTargets);
  if (throttle.locked) throw new LockedOutError(lockoutMessage(throttle.retryAfterSeconds), throttle.retryAfterSeconds);

  let policy: PasswordPolicy;
  try {
    policy = await readPasswordPolicy(db);
  } catch {
    throw new ApiError(503, "password_policy_unavailable", PASSWORD_POLICY_UNAVAILABLE_ERROR);
  }
  const policyError = validatePasswordAgainstPolicy(newPassword, policy);
  if (policyError) throw fieldRefusal("newPassword", policyError, policy);

  const hash = await bcrypt.hash(newPassword, PASSWORD_BCRYPT_COST);
  const outcome = await db.transaction(async (transaction) => {
    if (!(await lockCurrentSecurityVersion(transaction, actor.userId, actor.sessionVersion))) {
      return { status: "revoked" as const };
    }
    const [user] = await transaction
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, actor.userId));
    if (!user?.passwordHash) return { status: "no-password" as const };
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) return { status: "wrong-password" as const };
    const [updated] = await transaction
      .update(users)
      .set({ passwordHash: hash, sessionVersion: sql`${users.sessionVersion} + 1`, totpPendingSecret: null })
      .where(eq(users.id, actor.userId))
      .returning({ username: users.username });
    if (!updated) throw new Error("Account disappeared during password change.");
    await transaction.execute(sql`delete from ${trustedDevices} where ${trustedDevices.userId} = ${actor.userId}`);
    await transaction.execute(sql`update ${credentialAuthorizations} set invalidated_at = now()
      where ${credentialAuthorizations.userId} = ${actor.userId} and ${credentialAuthorizations.purpose} in ('reset', 'recovery')
      and ${credentialAuthorizations.consumedAt} is null and ${credentialAuthorizations.invalidatedAt} is null`);
    return { status: "changed" as const, username: updated.username };
  });
  if (outcome.status === "revoked") throw new ApiError(401, "unauthenticated", "Sign in to continue.");
  if (outcome.status === "no-password") throw fieldRefusal("currentPassword", NO_PASSWORD_SET);
  if (outcome.status === "wrong-password") {
    await recordFailure(throttleTargets);
    throw fieldRefusal("currentPassword", WRONG_CURRENT_PASSWORD);
  }
  await clearFailures(throttleTargets);
  recordActivity({
    type: ActivityEventType.PasswordChanged,
    actor: { id: actor.userId, username: outcome.username },
  });
  return endApiSession(`/sign-in?notice=${SignInNotice.PasswordChanged}`);
}
