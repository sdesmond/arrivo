import "server-only";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { credentialAuthorizations, mfaRecoveryCodes, trustedDevices, users } from "@/db/schema";
import QRCode from "qrcode";
import {
  AccountDeletionFailure,
  ActivityEventType,
  SignInNotice,
  type Actor,
  type MfaEnrollmentConfirmed,
  type MfaEnrollmentStart,
  type PasswordPolicy,
  type RecoveryCodesIssued,
  type SecondFactorInput,
  type SessionEnded,
  type TripDeletionChoice,
} from "@/data/types";
import { deleteOwnAccount } from "@/lib/account-deletion";
import { runAccountDeletionEffects } from "@/lib/account-deletion-effects";
import { recordActivity } from "@/lib/activity";
import { ApiError, LockedOutError } from "@/lib/api/errors";
import { endApiSession } from "@/lib/api/session";
import {
  accountTarget,
  checkThrottle,
  clearFailures,
  lockoutMessage,
  reserveAttempt,
  type ThrottleTarget,
} from "@/lib/auth-throttle";
import {
  PASSWORD_BCRYPT_COST,
  PASSWORD_POLICY_UNAVAILABLE_ERROR,
  validatePasswordAgainstPolicy,
} from "@/lib/password-policy";
import { decryptField, encryptField, isFieldEncryptionConfigured } from "@/lib/field-encryption";
import { generateTotpSecret, totpUri, verifyTotp } from "@/lib/mfa";
import { lockAppAndUsersForUpdate } from "@/lib/account-lifecycle-locks";
import { readMfaPolicy } from "@/lib/mfa-policy";
import { replaceRecoveryCodes, verifySecondFactor } from "@/lib/mfa-store";
import type { DbTransaction } from "@/lib/server-action-locks";
import { ConflictError } from "@/lib/services/conflict-error";
import { readPasswordPolicy } from "@/lib/password-policy-store";
import { bumpSessionVersion, lockCurrentSecurityVersion } from "@/lib/session-version";
import { guardTransactionDeadline } from "@/lib/request-deadline";
import { DEVICE_COOKIE, forgetTrustedDevice } from "@/lib/trusted-devices";

/** One transaction that commits only before the request deadline, so a late commit can't outrun the client's timeout. */
function guarded<Result>(work: (transaction: DbTransaction) => Promise<Result>): Promise<Result> {
  return db.transaction((transaction) => guardTransactionDeadline(transaction, () => work(transaction)));
}

/**
 * Bumps the account's session version, which invalidates every token issued before, then ends this session. A
 * session revoked after authentication fails the lock and is refused without a second bump.
 */
export async function signOutEverywhere(actor: Actor): Promise<SessionEnded> {
  const current = await guarded(async (transaction) => {
    if (!(await lockCurrentSecurityVersion(transaction, actor.userId, actor.sessionVersion))) return false;
    await bumpSessionVersion(actor.userId, transaction);
    return true;
  });
  if (!current) throw new ApiError({ status: 401, code: "unauthenticated", message: "Sign in to continue." });
  return endApiSession(`/sign-in?notice=${SignInNotice.SignedOutEverywhere}`);
}

/**
 * Removes the caller's own trusted browser under the version lock; a missing or foreign id deletes nothing. Removing
 * the browser making the request ends this session too, and answers with where to go; any other id answers `null`.
 */
export async function removeTrustedDevice(actor: Actor, deviceId: string): Promise<SessionEnded | null> {
  const cookieJar = await cookies();
  const outcome = await guarded(async (transaction) => {
    if (!(await lockCurrentSecurityVersion(transaction, actor.userId, actor.sessionVersion))) return null;
    return forgetTrustedDevice(actor.userId, deviceId, cookieJar.get(DEVICE_COOKIE)?.value, transaction);
  });
  if (!outcome) throw new ApiError({ status: 401, code: "unauthenticated", message: "Sign in to continue." });
  if (!outcome.wasCurrent) return null;
  cookieJar.delete(DEVICE_COOKIE);
  return endApiSession("/sign-in");
}

const WRONG_CURRENT_PASSWORD = "Current password is incorrect.";
const NO_PASSWORD_SET = "No password set on this account.";

/**
 * Counts one attempt against the failure budget before its credential is checked, so parallel guesses are counted
 * before any of them verifies. A refusal means the budget is spent. A correct attempt clears the count afterwards.
 */
async function reserveCredentialAttempt(targets: ThrottleTarget[], transaction?: DbTransaction): Promise<void> {
  const reservation = await reserveAttempt(targets, undefined, transaction);
  if (reservation.locked) {
    throw new LockedOutError(lockoutMessage(reservation.retryAfterSeconds), reservation.retryAfterSeconds);
  }
}

/** Clears the budget after the change committed; a failure here leaves a stale count, which only fails safe. */
async function clearAttempts(targets: ThrottleTarget[]): Promise<void> {
  try {
    await clearFailures(targets);
  } catch (error) {
    console.warn("Could not clear the failure budget after a committed change", error);
  }
}

function fieldRefusal(field: string, message: string, policy?: PasswordPolicy): ApiError {
  return new ApiError({ status: 422, code: "validation_failed", message, fields: { [field]: [message] }, policy });
}

/**
 * Re-authenticates the caller outside the transaction. Deletion rechecks the session version and trip choices under
 * the account and trip locks. Effects and session clearing follow a successful commit.
 */
export async function deleteAccount(
  actor: Actor,
  { password, choices }: { password: string; choices: TripDeletionChoice[] }
): Promise<SessionEnded> {
  const throttleTargets = [accountTarget("delete", actor.userId)];
  const throttle = await checkThrottle(throttleTargets);
  if (throttle.locked) throw new LockedOutError(lockoutMessage(throttle.retryAfterSeconds), throttle.retryAfterSeconds);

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

  const result = await deleteOwnAccount(db, actor.userId, choices, actor.sessionVersion);
  if (!result.ok) {
    if (result.reason === AccountDeletionFailure.Unauthorized) throw revokedSession();
    if (result.reason === AccountDeletionFailure.LastAdmin) {
      throw new ConflictError(
        "You're the only admin with a finished account. Make another account an admin before deleting yours."
      );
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
  const throttle = await checkThrottle(throttleTargets);
  if (throttle.locked) throw new LockedOutError(lockoutMessage(throttle.retryAfterSeconds), throttle.retryAfterSeconds);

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
    if (!(await lockCurrentSecurityVersion(transaction, actor.userId, actor.sessionVersion))) {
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
    await transaction.execute(sql`update ${credentialAuthorizations} set invalidated_at = now()
      where ${credentialAuthorizations.userId} = ${actor.userId} and ${credentialAuthorizations.purpose} in ('reset', 'recovery')
      and ${credentialAuthorizations.consumedAt} is null and ${credentialAuthorizations.invalidatedAt} is null`);
    return { status: "changed" as const, username: updated.username };
  });
  if (outcome.status === "revoked")
    throw new ApiError({ status: 401, code: "unauthenticated", message: "Sign in to continue." });
  if (outcome.status === "no-password") throw fieldRefusal("currentPassword", NO_PASSWORD_SET);
  if (outcome.status === "wrong-password") throw fieldRefusal("currentPassword", WRONG_CURRENT_PASSWORD);
  await clearAttempts(throttleTargets);
  recordActivity({
    type: ActivityEventType.PasswordChanged,
    actor: { id: actor.userId, username: outcome.username },
  });
  return endApiSession(`/sign-in?notice=${SignInNotice.PasswordChanged}`);
}

// TOTP secrets are stored encrypted, so setup can't work until the install has a data encryption key.
const NEEDS_KEY =
  "Two-factor authentication needs DATA_ENCRYPTION_KEY set on the server. Ask whoever runs this Arrivo install.";
const ALREADY_ON = "Two-factor authentication is already on.";
const WRONG_CODE = "That code didn't work. Check your authenticator app and try again.";
const RESTART_SETUP = "Start two-factor setup again.";

function revokedSession(): ApiError {
  return new ApiError({ status: 401, code: "unauthenticated", message: "Sign in to continue." });
}

async function assertMfaPolicyReadable(
  transaction: Parameters<typeof readMfaPolicy>[0],
  userId: string
): Promise<void> {
  try {
    await readMfaPolicy(transaction, userId);
  } catch {
    throw new ApiError({ status: 503, code: "mfa_policy_unavailable", message: "Two-factor policy is unavailable." });
  }
}

async function invalidateResetLinks(transaction: DbTransaction, userId: string): Promise<void> {
  await transaction.execute(sql`update ${credentialAuthorizations} set invalidated_at = now()
    where ${credentialAuthorizations.userId} = ${userId} and ${credentialAuthorizations.purpose} in ('reset', 'recovery')
    and ${credentialAuthorizations.consumedAt} is null and ${credentialAuthorizations.invalidatedAt} is null`);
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
  const throttle = await checkThrottle(throttleTargets);
  if (throttle.locked) throw new LockedOutError(lockoutMessage(throttle.retryAfterSeconds), throttle.retryAfterSeconds);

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
  const throttle = await checkThrottle(throttleTargets);
  if (throttle.locked) throw new LockedOutError(lockoutMessage(throttle.retryAfterSeconds), throttle.retryAfterSeconds);

  const outcome = await guarded(async (transaction) => {
    if (disabling) {
      const scope = await lockAppAndUsersForUpdate(transaction, [actor.userId]);
      if (!scope.appLocked || !scope.lockedUserIds.has(actor.userId.toLowerCase())) throw revokedSession();
      let required: boolean;
      try {
        required = (await readMfaPolicy(transaction, actor.userId)).required;
      } catch {
        throw new ApiError({
          status: 503,
          code: "mfa_policy_unavailable",
          message: "Two-factor policy is unavailable.",
        });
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
