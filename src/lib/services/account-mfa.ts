import "server-only";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import QRCode from "qrcode";
import { mfaRecoveryCodes, trustedDevices, users } from "@/db/schema";
import {
  ActivityEventType,
  SignInNotice,
  type Actor,
  type MfaEnrollmentConfirmed,
  type MfaEnrollmentStart,
  type RecoveryCodesIssued,
  type SecondFactorInput,
  type SessionEnded,
} from "@/data/types";
import { recordActivity } from "@/lib/activity";
import { endApiSession } from "@/lib/api/session";
import { accountTarget } from "@/lib/auth-throttle";
import { decryptField, encryptField, isFieldEncryptionConfigured } from "@/lib/field-encryption";
import { generateTotpSecret, totpUri, verifyTotp } from "@/lib/mfa";
import { lockAppAndUsersForUpdate } from "@/lib/account-lifecycle-locks";
import { readMfaPolicy } from "@/lib/mfa-policy";
import { replaceRecoveryCodes, verifySecondFactor } from "@/lib/mfa-store";
import type { DbTransaction } from "@/lib/server-action-locks";
import { ConflictError } from "@/lib/services/conflict-error";
import { lockCurrentSecurityVersion } from "@/lib/session-version";
import {
  clearAttempts,
  fieldRefusal,
  guarded,
  invalidateResetLinks,
  mfaPolicyUnavailable,
  refuseIfLockedOut,
  reserveCredentialAttempt,
  revokedSession,
} from "@/lib/services/account-security-internal";

// TOTP secrets are stored encrypted, so setup can't work until the install has a data encryption key.
const NEEDS_KEY =
  "Two-factor authentication needs DATA_ENCRYPTION_KEY set on the server. Ask whoever runs this Arrivo install.";
const ALREADY_ON = "Two-factor authentication is already on.";
const WRONG_CODE = "That code didn't work. Check your authenticator app and try again.";
const RESTART_SETUP = "Start two-factor setup again.";

async function assertMfaPolicyReadable(
  transaction: Parameters<typeof readMfaPolicy>[0],
  userId: string
): Promise<void> {
  try {
    await readMfaPolicy(transaction, userId);
  } catch {
    throw mfaPolicyUnavailable();
  }
}

/**
 * Stores a fresh pending TOTP secret for the caller and answers it with a QR code. Runs for a session that still owes
 * enrollment too. The secret is saved under the version lock, and the QR code is drawn after the commit.
 */
export async function startMfaEnrollment(actor: Actor): Promise<MfaEnrollmentStart> {
  if (!isFieldEncryptionConfigured()) throw new ConflictError(NEEDS_KEY);
  const secret = generateTotpSecret();
  const username = await guarded(async (transaction) => {
    if (!(await lockCurrentSecurityVersion(transaction, actor.userId, actor.sessionVersion))) throw revokedSession();
    await assertMfaPolicyReadable(transaction, actor.userId);
    const [user] = await transaction
      .select({ mfaEnabledAt: users.mfaEnabledAt, username: users.username })
      .from(users)
      .where(eq(users.id, actor.userId));
    if (user?.mfaEnabledAt) throw new ConflictError(ALREADY_ON);
    if (!user) throw revokedSession();
    await transaction
      .update(users)
      .set({ totpPendingSecret: encryptField(secret) })
      .where(eq(users.id, actor.userId));
    return user.username;
  });
  const qrDataUrl = await QRCode.toDataURL(totpUri(username, secret), { margin: 1, width: 200 });
  return { secret, qrDataUrl };
}

/**
 * Turns MFA on when the code matches the pending secret, behind the `mfa` failure budget. Success bumps the session
 * version, which signs out every session that never passed a second factor (this one included), forgets trusted
 * browsers, voids unused reset and recovery links and issues recovery codes. The session ends in this request, so the
 * codes come back with the redirect: nothing later could fetch them.
 */
export async function confirmMfaEnrollment(actor: Actor, code: string): Promise<MfaEnrollmentConfirmed> {
  if (!isFieldEncryptionConfigured()) throw new ConflictError(NEEDS_KEY);
  const throttleTargets = [accountTarget("mfa", actor.userId)];
  await refuseIfLockedOut(throttleTargets);

  const outcome = await guarded(async (transaction) => {
    if (!(await lockCurrentSecurityVersion(transaction, actor.userId, actor.sessionVersion))) throw revokedSession();
    await assertMfaPolicyReadable(transaction, actor.userId);
    const [user] = await transaction
      .select({
        username: users.username,
        mfaEnabledAt: users.mfaEnabledAt,
        totpPendingSecret: users.totpPendingSecret,
      })
      .from(users)
      .where(eq(users.id, actor.userId));
    if (!user) throw revokedSession();
    if (user.mfaEnabledAt) throw new ConflictError(ALREADY_ON);
    if (!user.totpPendingSecret) throw new ConflictError(RESTART_SETUP);

    await reserveCredentialAttempt(throttleTargets, transaction);
    const result = verifyTotp(decryptField(user.totpPendingSecret), code, null);
    if (!result.ok) return { status: "wrong-code" as const };

    await transaction
      .update(users)
      .set({
        totpSecret: user.totpPendingSecret,
        totpPendingSecret: null,
        totpLastStep: result.step,
        mfaEnabledAt: new Date(),
        sessionVersion: sql`${users.sessionVersion} + 1`,
      })
      .where(eq(users.id, actor.userId));
    await invalidateResetLinks(transaction, actor.userId);
    await transaction.execute(sql`delete from ${trustedDevices} where ${trustedDevices.userId} = ${actor.userId}`);
    return {
      status: "enabled" as const,
      username: user.username,
      recoveryCodes: await replaceRecoveryCodes(transaction, actor.userId),
    };
  });
  if (outcome.status === "wrong-code") throw fieldRefusal("code", WRONG_CODE);
  await clearAttempts(throttleTargets);
  recordActivity({
    type: ActivityEventType.MfaEnrollmentConfirmed,
    actor: { id: actor.userId, username: outcome.username },
  });
  const ended = await endApiSession(`/sign-in?notice=${SignInNotice.MfaEnabled}`);
  return { ...ended, recoveryCodes: outcome.recoveryCodes };
}

const NOT_ON = "Two-factor authentication is not on.";
const MFA_REQUIRED = "Two-factor authentication is required for your account.";
const WRONG_PASSWORD_OR_CODE = "Password or code is incorrect.";

/**
 * Changes to an enrolled account need both factors, so a borrowed unlocked session alone can't remove them. A used
 * recovery code is consumed in this transaction, and only when the password matched. Runs after the version lock; a
 * the attempt is reserved against the failure budget just before the factors are checked, and a wrong factor is reported to the caller.
 */
async function checkPasswordAndCode(
  transaction: DbTransaction,
  userId: string,
  { password, code }: SecondFactorInput,
  beforeVerify: () => Promise<void>
): Promise<{ username: string } | null> {
  const [user] = await transaction
    .select({
      username: users.username,
      passwordHash: users.passwordHash,
      totpSecret: users.totpSecret,
      totpLastStep: users.totpLastStep,
      mfaEnabledAt: users.mfaEnabledAt,
    })
    .from(users)
    .where(eq(users.id, userId));
  if (!user?.mfaEnabledAt) throw new ConflictError(NOT_ON);
  await beforeVerify();
  const passwordOk = !!user.passwordHash && (await bcrypt.compare(password, user.passwordHash));
  const codeOk =
    passwordOk &&
    (await verifySecondFactor(
      { id: userId, totpSecret: user.totpSecret, totpLastStep: user.totpLastStep },
      code,
      Date.now(),
      transaction
    ));
  return codeOk ? { username: user.username } : null;
}

/**
 * Runs `change` once password and second factor check out, under the `mfa` failure budget. Disabling first takes the
 * app-then-user lock (AD-2) so it queues behind an instance policy change, and refuses while the policy requires MFA.
 * Both then take the version lock. A wrong factor commits nothing, records a failure and answers one message that does
 * not say which half was wrong.
 */
async function withSecondFactor<Result>(
  actor: Actor,
  input: SecondFactorInput,
  disabling: boolean,
  event: typeof ActivityEventType.RecoveryCodesRegenerated | typeof ActivityEventType.MfaTurnedOff,
  change: (transaction: DbTransaction) => Promise<Result>
): Promise<Result> {
  const throttleTargets = [accountTarget("mfa", actor.userId)];
  await refuseIfLockedOut(throttleTargets);

  const outcome = await guarded(async (transaction) => {
    if (disabling) {
      const scope = await lockAppAndUsersForUpdate(transaction, [actor.userId]);
      if (!scope.appLocked || !scope.lockedUserIds.has(actor.userId.toLowerCase())) throw revokedSession();
      let required: boolean;
      try {
        required = (await readMfaPolicy(transaction, actor.userId)).required;
      } catch {
        throw mfaPolicyUnavailable();
      }
      if (required) throw new ConflictError(MFA_REQUIRED);
    }
    if (!(await lockCurrentSecurityVersion(transaction, actor.userId, actor.sessionVersion))) throw revokedSession();
    const verified = await checkPasswordAndCode(transaction, actor.userId, input, () =>
      reserveCredentialAttempt(throttleTargets, transaction)
    );
    if (!verified) return { status: "wrong" as const };
    await invalidateResetLinks(transaction, actor.userId);
    return { status: "ok" as const, username: verified.username, result: await change(transaction) };
  });
  if (outcome.status === "wrong") throw fieldRefusal("code", WRONG_PASSWORD_OR_CODE);
  await clearAttempts(throttleTargets);
  recordActivity({ type: event, actor: { id: actor.userId, username: outcome.username } });
  return outcome.result;
}

/** Replaces the caller's recovery codes after both factors. The old codes die, the session stays, no version bump. */
export async function regenerateRecoveryCodes(actor: Actor, input: SecondFactorInput): Promise<RecoveryCodesIssued> {
  const recoveryCodes = await withSecondFactor(
    actor,
    input,
    false,
    ActivityEventType.RecoveryCodesRegenerated,
    (transaction) => replaceRecoveryCodes(transaction, actor.userId)
  );
  return { recoveryCodes };
}

/**
 * Turns MFA off after both factors, unless the policy requires it. Clears the secrets, recovery codes and trusted
 * browsers and bumps the session version, which signs out every session; this one ends with the redirect.
 */
export async function disableMfa(actor: Actor, input: SecondFactorInput): Promise<SessionEnded> {
  await withSecondFactor(actor, input, true, ActivityEventType.MfaTurnedOff, async (transaction) => {
    await transaction
      .update(users)
      .set({
        totpSecret: null,
        totpPendingSecret: null,
        totpLastStep: null,
        mfaEnabledAt: null,
        sessionVersion: sql`${users.sessionVersion} + 1`,
      })
      .where(eq(users.id, actor.userId));
    await transaction.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, actor.userId));
    await transaction.execute(sql`delete from ${trustedDevices} where ${trustedDevices.userId} = ${actor.userId}`);
  });
  return endApiSession(`/sign-in?notice=${SignInNotice.MfaDisabled}`);
}
