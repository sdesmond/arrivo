"use server";

import { readMfaPolicy } from "@/lib/mfa-policy";
import { lockAppAndUsersForUpdate } from "@/lib/account-lifecycle-locks";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { signOut } from "@/auth";
import { db } from "@/db";
import { credentialAuthorizations, mfaRecoveryCodes, trustedDevices, users } from "@/db/schema";
import { SignInNotice, type SecondFactorInput } from "@/data/types";
import { requireUser } from "@/lib/auth-helpers";
import { accountTarget, checkThrottle, clearFailures, lockoutMessage, recordFailure } from "@/lib/auth-throttle";
import { replaceRecoveryCodes, verifySecondFactor } from "@/lib/mfa-store";
import { lockCurrentSecurityVersion } from "@/lib/session-version";
import type { DbTransaction } from "@/lib/server-action-locks";

type RecoveryCodesResult = { recoveryCodes?: string[]; error?: string };

const EXPIRED_SESSION = "Session expired. Sign in again.";

async function invalidateResetLinks(transaction: DbTransaction, userId: string): Promise<void> {
  await transaction.execute(sql`update ${credentialAuthorizations} set invalidated_at = now()
    where ${credentialAuthorizations.userId} = ${userId} and ${credentialAuthorizations.purpose} in ('reset', 'recovery')
    and ${credentialAuthorizations.consumedAt} is null and ${credentialAuthorizations.invalidatedAt} is null`);
}

// Changes to an enrolled account need both factors, so a borrowed unlocked session alone can't remove them.
async function checkPasswordAndCode(
  transaction: DbTransaction,
  userId: string,
  { password, code }: SecondFactorInput
): Promise<string | null> {
  const [user] = await transaction
    .select({
      passwordHash: users.passwordHash,
      totpSecret: users.totpSecret,
      totpLastStep: users.totpLastStep,
      mfaEnabledAt: users.mfaEnabledAt,
    })
    .from(users)
    .where(eq(users.id, userId));
  if (!user?.mfaEnabledAt) return "Two-factor authentication is not on.";

  const passwordOk = !!user.passwordHash && (await bcrypt.compare(password, user.passwordHash));
  const codeOk =
    passwordOk &&
    (await verifySecondFactor(
      { id: userId, totpSecret: user.totpSecret, totpLastStep: user.totpLastStep },
      code,
      Date.now(),
      transaction
    ));
  if (!codeOk) {
    return "Password or code is incorrect.";
  }
  return null;
}

async function changeMfa(input: SecondFactorInput, disable: boolean): Promise<RecoveryCodesResult> {
  const session = await requireUser();
  const userId = session.id!;
  const throttleTargets = [accountTarget("mfa", userId)];
  const throttle = await checkThrottle(throttleTargets);
  if (throttle.locked) return { error: lockoutMessage(throttle.retryAfterSeconds) };
  const outcome = await db.transaction(async (transaction): Promise<RecoveryCodesResult> => {
    if (disable) {
      const scope = await lockAppAndUsersForUpdate(transaction, [userId]);
      if (!scope.appLocked || !scope.lockedUserIds.has(userId.toLowerCase())) return { error: EXPIRED_SESSION };
      try {
        const policy = await readMfaPolicy(transaction, userId);
        if (policy.required) return { error: "Two-factor authentication is required for your account." };
      } catch {
        return { error: "Two-factor policy is unavailable." };
      }
    }
    if (!(await lockCurrentSecurityVersion(transaction, userId, session.sessionVersion)))
      return { error: EXPIRED_SESSION };
    const error = await checkPasswordAndCode(transaction, userId, input);
    if (error) return { error };
    await invalidateResetLinks(transaction, userId);
    if (!disable) return { recoveryCodes: await replaceRecoveryCodes(transaction, userId) };
    await transaction
      .update(users)
      .set({
        totpSecret: null,
        totpPendingSecret: null,
        totpLastStep: null,
        mfaEnabledAt: null,
        sessionVersion: sql`${users.sessionVersion} + 1`,
      })
      .where(eq(users.id, userId));
    await transaction.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
    await transaction.execute(sql`delete from ${trustedDevices} where ${trustedDevices.userId} = ${userId}`);
    return {};
  });
  if (outcome.error === "Password or code is incorrect.") await recordFailure(throttleTargets);
  else if (!outcome.error) await clearFailures(throttleTargets);
  if (!outcome.error && disable) await signOut({ redirectTo: `/sign-in?notice=${SignInNotice.MfaDisabled}` });
  return outcome;
}

export async function regenerateRecoveryCodes(input: SecondFactorInput): Promise<RecoveryCodesResult> {
  return changeMfa(input, false);
}

export async function disableMfa(input: SecondFactorInput): Promise<{ error?: string }> {
  return changeMfa(input, true);
}
