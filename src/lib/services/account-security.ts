import "server-only";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { credentialAuthorizations, trustedDevices, users } from "@/db/schema";
import QRCode from "qrcode";
import {
  ActivityEventType,
  SignInNotice,
  type Actor,
  type MfaEnrollmentConfirmed,
  type MfaEnrollmentStart,
  type PasswordPolicy,
  type SessionEnded,
} from "@/data/types";
import { recordActivity } from "@/lib/activity";
import { ApiError, LockedOutError } from "@/lib/api/errors";
import { endApiSession } from "@/lib/api/session";
import { accountTarget, checkThrottle, clearFailures, lockoutMessage, recordFailure } from "@/lib/auth-throttle";
import {
  PASSWORD_BCRYPT_COST,
  PASSWORD_POLICY_UNAVAILABLE_ERROR,
  validatePasswordAgainstPolicy,
} from "@/lib/password-policy";
import { decryptField, encryptField, isFieldEncryptionConfigured } from "@/lib/field-encryption";
import { generateTotpSecret, totpUri, verifyTotp } from "@/lib/mfa";
import { readMfaPolicy } from "@/lib/mfa-policy";
import { replaceRecoveryCodes } from "@/lib/mfa-store";
import { ConflictError } from "@/lib/services/conflict-error";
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

// TOTP secrets are stored encrypted, so setup can't work until the install has a data encryption key.
const NEEDS_KEY =
  "Two-factor authentication needs DATA_ENCRYPTION_KEY set on the server. Ask whoever runs this Arrivo install.";
const ALREADY_ON = "Two-factor authentication is already on.";
const WRONG_CODE = "That code didn't work. Check your authenticator app and try again.";
const RESTART_SETUP = "Start two-factor setup again.";

function revokedSession(): ApiError {
  return new ApiError(401, "unauthenticated", "Sign in to continue.");
}

async function assertMfaPolicyReadable(
  transaction: Parameters<typeof readMfaPolicy>[0],
  userId: string
): Promise<void> {
  try {
    await readMfaPolicy(transaction, userId);
  } catch {
    throw new ApiError(503, "mfa_policy_unavailable", "Two-factor policy is unavailable.");
  }
}

/**
 * Stores a fresh pending TOTP secret for the caller and answers it with a QR code. Runs for a session that still owes
 * enrollment too. The secret is saved under the version lock, and the QR code is drawn after the commit.
 */
export async function startMfaEnrollment(actor: Actor): Promise<MfaEnrollmentStart> {
  if (!isFieldEncryptionConfigured()) throw new ConflictError(NEEDS_KEY);
  const secret = generateTotpSecret();
  const username = await db.transaction(async (transaction) => {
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

  const outcome = await db.transaction(async (transaction) => {
    if (!(await lockCurrentSecurityVersion(transaction, actor.userId, actor.sessionVersion))) throw revokedSession();
    await assertMfaPolicyReadable(transaction, actor.userId);
    const [user] = await transaction
      .select({ mfaEnabledAt: users.mfaEnabledAt, totpPendingSecret: users.totpPendingSecret })
      .from(users)
      .where(eq(users.id, actor.userId));
    if (!user) throw revokedSession();
    if (user.mfaEnabledAt) throw new ConflictError(ALREADY_ON);
    if (!user.totpPendingSecret) throw new ConflictError(RESTART_SETUP);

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
    await transaction.execute(sql`update ${credentialAuthorizations} set invalidated_at = now()
      where ${credentialAuthorizations.userId} = ${actor.userId} and ${credentialAuthorizations.purpose} in ('reset', 'recovery')
      and ${credentialAuthorizations.consumedAt} is null and ${credentialAuthorizations.invalidatedAt} is null`);
    await transaction.execute(sql`delete from ${trustedDevices} where ${trustedDevices.userId} = ${actor.userId}`);
    return { status: "enabled" as const, recoveryCodes: await replaceRecoveryCodes(transaction, actor.userId) };
  });
  if (outcome.status === "wrong-code") {
    await recordFailure(throttleTargets);
    throw fieldRefusal("code", WRONG_CODE);
  }
  await clearFailures(throttleTargets);
  const ended = await endApiSession(`/sign-in?notice=${SignInNotice.MfaEnabled}`);
  return { ...ended, recoveryCodes: outcome.recoveryCodes };
}
