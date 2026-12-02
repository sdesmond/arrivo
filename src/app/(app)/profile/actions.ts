"use server";

import { requireUser } from "@/lib/auth-helpers";
import { db } from "@/db";
import { users, credentialAuthorizations, trustedDevices } from "@/db/schema";
import { eq, and, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { signOut } from "@/auth";
import bcrypt from "bcryptjs";
import {
  AccountDeletionFailure,
  ActivityEventType,
  SignInNotice,
  type ChangePasswordResult,
  type PasswordPolicy,
} from "@/data/types";
import { recordActivity } from "@/lib/activity";
import { deleteOwnAccount } from "@/lib/account-deletion";
import { runAccountDeletionEffects } from "@/lib/account-deletion-effects";
import {
  PASSWORD_BCRYPT_COST,
  PASSWORD_POLICY_UNAVAILABLE_ERROR,
  validatePasswordAgainstPolicy,
} from "@/lib/password-policy";
import { readPasswordPolicy } from "@/lib/password-policy-store";
import { isWithinSignInPasswordLimit } from "@/lib/validation-limits";
import { accountTarget, checkThrottle, clearFailures, lockoutMessage, recordFailure } from "@/lib/auth-throttle";
import { lockCurrentSecurityVersion } from "@/lib/session-version";
import type { DeleteAccountResult, TripDeletionChoice } from "@/data/types";

export async function changePassword({
  currentPassword,
  newPassword,
}: {
  currentPassword: string;
  newPassword: string;
}): Promise<ChangePasswordResult> {
  const session = await requireUser();
  const userId = session.id!;
  const throttleTargets = [accountTarget("pwchange", userId)];

  const throttle = await checkThrottle(throttleTargets);
  if (throttle.locked) return { error: lockoutMessage(throttle.retryAfterSeconds) };

  // Rules are read per submission, after the throttle check and before bcrypt, so a policy change applies at once.
  let policy: PasswordPolicy;
  try {
    policy = await readPasswordPolicy(db);
  } catch {
    return { error: PASSWORD_POLICY_UNAVAILABLE_ERROR };
  }
  const policyError = validatePasswordAgainstPolicy(newPassword, policy);
  if (policyError) return { error: policyError, policy };

  const hash = await bcrypt.hash(newPassword, PASSWORD_BCRYPT_COST);
  let outcome: { error?: string; username?: string };
  try {
    outcome = await db.transaction(async (transaction) => {
      if (!(await lockCurrentSecurityVersion(transaction, userId, session.sessionVersion)))
        return { error: "Session expired. Sign in again." };
      const [user] = await transaction
        .select({ passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, userId));
      if (!user?.passwordHash) return { error: "No password set on this account." };
      if (!(await bcrypt.compare(currentPassword, user.passwordHash)))
        return { error: "Current password is incorrect." };
      const [updated] = await transaction
        .update(users)
        .set({ passwordHash: hash, sessionVersion: sql`${users.sessionVersion} + 1`, totpPendingSecret: null })
        .where(eq(users.id, userId))
        .returning({ username: users.username });
      if (!updated) throw new Error("Account disappeared during password change.");
      await transaction.execute(sql`delete from ${trustedDevices} where ${trustedDevices.userId} = ${userId}`);
      await transaction.execute(sql`update ${credentialAuthorizations} set invalidated_at = now()
        where ${credentialAuthorizations.userId} = ${userId} and ${credentialAuthorizations.purpose} in ('reset', 'recovery')
        and ${credentialAuthorizations.consumedAt} is null and ${credentialAuthorizations.invalidatedAt} is null`);
      return { username: updated.username };
    });
  } catch {
    return { error: "Something went wrong." };
  }
  if (outcome.error) {
    if (outcome.error === "Current password is incorrect.") await recordFailure(throttleTargets);
    return { error: outcome.error };
  }
  await clearFailures(throttleTargets);
  // Recorded before sign-out, whose redirect ends this action. No logout event: the revocation is part of this one.
  if (outcome.username) {
    recordActivity({
      type: ActivityEventType.PasswordChanged,
      actor: { id: userId, username: outcome.username },
    });
  }
  await signOut({ redirectTo: `/sign-in?notice=${SignInNotice.PasswordChanged}` });
  return {};
}

const ACCOUNT_DELETION_STALE_MESSAGE = "Your shared trips changed. Review them and try again.";
const LAST_ADMIN_MESSAGE =
  "You're the only admin with a finished account. Make another account an admin before deleting yours.";

const WRONG_PASSWORD_MESSAGE = "Current password is incorrect.";

/**
 * Deletes the signed-in user's account; the transaction, trip handoff and last-admin guard live in
 * `deleteOwnAccount`. Events, file cleanup and sign-out run here, only after it commits.
 * A live session alone is not enough: the account password must be re-entered, with its own failure budget.
 */
export async function deleteAccount(
  choices: TripDeletionChoice[],
  currentPassword: string
): Promise<DeleteAccountResult> {
  const session = await requireUser();
  const userId = session.id!;
  const staleResult: DeleteAccountResult = { status: "error", message: ACCOUNT_DELETION_STALE_MESSAGE, stale: true };
  if (!Array.isArray(choices)) return staleResult;

  const throttleTargets = [accountTarget("delete", userId)];
  const throttle = await checkThrottle(throttleTargets);
  if (throttle.locked) {
    return { status: "error", message: lockoutMessage(throttle.retryAfterSeconds), field: "password" };
  }

  // Never runs bcrypt on junk: not a string, empty, or longer than any password this app accepts.
  const wellFormed =
    typeof currentPassword === "string" && currentPassword.length > 0 && isWithinSignInPasswordLimit(currentPassword);
  const [user] = wellFormed
    ? await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, userId))
    : [];
  if (!user?.passwordHash || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    await recordFailure(throttleTargets);
    return { status: "error", message: WRONG_PASSWORD_MESSAGE, field: "password" };
  }
  await clearFailures(throttleTargets);

  const result = await deleteOwnAccount(db, userId, choices, session.sessionVersion);
  if (!result.ok) {
    if (result.reason === AccountDeletionFailure.Unauthorized) redirect("/sign-in");
    return result.reason === AccountDeletionFailure.Stale
      ? staleResult
      : { status: "error", message: LAST_ADMIN_MESSAGE };
  }
  // Committed. Effects run before sign-out, whose redirect ends this action; no logout event for the implied sign-out.
  await runAccountDeletionEffects(result.summary, {
    type: ActivityEventType.AccountDeleted,
    actor: result.summary.account,
  });

  revalidatePath("/trips");
  await signOut({ redirectTo: "/sign-in" });
  return { status: "success" };
}
