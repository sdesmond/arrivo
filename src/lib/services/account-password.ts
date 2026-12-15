import "server-only";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { trustedDevices, users } from "@/db/schema";
import {
  AccountDeletionFailure,
  ActivityEventType,
  SignInNotice,
  type Actor,
  type PasswordPolicy,
  type SessionEnded,
  type TripDeletionChoice,
} from "@/data/types";
import { deleteOwnAccount } from "@/lib/account-deletion";
import { runAccountDeletionEffects } from "@/lib/account-deletion-effects";
import { recordActivity } from "@/lib/activity";
import { ApiError } from "@/lib/api/errors";
import { endApiSession } from "@/lib/api/session";
import { accountTarget } from "@/lib/auth-throttle";
import {
  PASSWORD_BCRYPT_COST,
  PASSWORD_POLICY_UNAVAILABLE_ERROR,
  validatePasswordAgainstPolicy,
} from "@/lib/password-policy";
import { readPasswordPolicy } from "@/lib/password-policy-store";
import { lockCurrentSession } from "@/lib/session-version";
import { ConflictError } from "@/lib/services/conflict-error";
import {
  clearAttempts,
  fieldRefusal,
  guarded,
  invalidateResetLinks,
  refuseIfLockedOut,
  reserveCredentialAttempt,
  revokedSession,
} from "@/lib/services/account-security-internal";

const WRONG_CURRENT_PASSWORD = "Current password is incorrect.";
const NO_PASSWORD_SET = "No password set on this account.";

/**
 * Re-authenticates the caller outside the transaction. Deletion rechecks the session version and trip choices under
 * the account and trip locks. Effects and session clearing follow a successful commit.
 */
export async function deleteAccount(
  actor: Actor,
  { password, choices }: { password: string; choices: TripDeletionChoice[] }
): Promise<SessionEnded> {
  const throttleTargets = [accountTarget("delete", actor.userId)];
  await refuseIfLockedOut(throttleTargets);

  const [user] = await db
    .select({ passwordHash: users.passwordHash, sessionVersion: users.sessionVersion })
    .from(users)
    .where(eq(users.id, actor.userId));
  if (!user || user.sessionVersion !== actor.sessionVersion) throw revokedSession();
  await reserveCredentialAttempt(throttleTargets);
  if (!user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    throw fieldRefusal("password", WRONG_CURRENT_PASSWORD);
  }
  await clearAttempts(throttleTargets);

  const result = await deleteOwnAccount(db, actor.userId, choices, actor.sessionVersion, (transaction) =>
    lockCurrentSession(transaction, actor)
  );
  if (!result.ok) {
    if (result.reason === AccountDeletionFailure.Unauthorized) throw revokedSession();
    if (result.reason === AccountDeletionFailure.LastAdmin) {
      throw new ConflictError(
        "You're the only admin with a finished account. Make another account an admin before deleting yours."
      );
    }
    if (result.reason === AccountDeletionFailure.Retry) {
      throw new ConflictError("Your account couldn't be deleted just now. Try again.");
    }
    throw new ApiError({
      status: 409,
      code: "conflict",
      message: "Your shared trips changed. Review them and try again.",
      stale: true,
    });
  }

  await runAccountDeletionEffects(result.summary, {
    type: ActivityEventType.AccountDeleted,
    actor: result.summary.account,
  });
  revalidatePath("/trips");
  return endApiSession("/sign-in");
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
  await refuseIfLockedOut(throttleTargets);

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
  const policyError = validatePasswordAgainstPolicy(newPassword, policy);
  if (policyError) throw fieldRefusal("newPassword", policyError, policy);

  const hash = await bcrypt.hash(newPassword, PASSWORD_BCRYPT_COST);
  const outcome = await guarded(async (transaction) => {
    if (!(await lockCurrentSession(transaction, actor))) {
      return { status: "revoked" as const };
    }
    const [user] = await transaction
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, actor.userId));
    if (!user?.passwordHash) return { status: "no-password" as const };
    await reserveCredentialAttempt(throttleTargets, transaction);
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) return { status: "wrong-password" as const };
    const [updated] = await transaction
      .update(users)
      .set({ passwordHash: hash, sessionVersion: sql`${users.sessionVersion} + 1`, totpPendingSecret: null })
      .where(eq(users.id, actor.userId))
      .returning({ username: users.username });
    if (!updated) throw new Error("Account disappeared during password change.");
    await transaction.execute(sql`delete from ${trustedDevices} where ${trustedDevices.userId} = ${actor.userId}`);
    await invalidateResetLinks(transaction, actor.userId);
    return { status: "changed" as const, username: updated.username };
  });
  if (outcome.status === "revoked") throw revokedSession();
  if (outcome.status === "no-password") throw fieldRefusal("currentPassword", NO_PASSWORD_SET);
  if (outcome.status === "wrong-password") throw fieldRefusal("currentPassword", WRONG_CURRENT_PASSWORD);
  await clearAttempts(throttleTargets);
  recordActivity({
    type: ActivityEventType.PasswordChanged,
    actor: { id: actor.userId, username: outcome.username },
  });
  return endApiSession(`/sign-in?notice=${SignInNotice.PasswordChanged}`);
}
