"use server";

import { requireUser } from "@/lib/auth-helpers";
import { db } from "@/db";
import {
  users,
  userLoyaltyNumbers,
  userWishlistDestinations,
  userCompanions,
  credentialAuthorizations,
  trustedDevices,
} from "@/db/schema";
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
import { lockUserForUpdate } from "@/lib/server-action-locks";
import { deleteOwnAccount } from "@/lib/account-deletion";
import { runAccountDeletionEffects } from "@/lib/account-deletion-effects";
import { TRAVEL_DOCUMENTS_NEED_KEY, travelDocumentsNeedKey } from "@/lib/services/profile";
import {
  PASSWORD_BCRYPT_COST,
  PASSWORD_POLICY_UNAVAILABLE_ERROR,
  validatePasswordAgainstPolicy,
} from "@/lib/password-policy";
import { readPasswordPolicy } from "@/lib/password-policy-store";
import {
  FIELD_LIMITS,
  isValidIsoDate,
  isWithinSignInPasswordLimit,
  MAX_COMPANION_AGE,
  MAX_COMPANIONS,
  overLimitMessage,
} from "@/lib/validation-limits";
import { encryptOptionalField } from "@/lib/field-encryption";
import { accountTarget, checkThrottle, clearFailures, lockoutMessage, recordFailure } from "@/lib/auth-throttle";
import { lockCurrentSecurityVersion } from "@/lib/session-version";
import type {
  AddLoyaltyNumberInput,
  AddWishlistDestinationInput,
  AddCompanionInput,
  UpdateCompanionPatch,
  DeleteAccountResult,
  TripDeletionChoice,
} from "@/data/types";

const COMPANION_LIMIT_EXCEEDED = "CAP_EXCEEDED";

export async function addLoyaltyNumber(input: AddLoyaltyNumberInput): Promise<void> {
  const session = await requireUser();
  if (input.programName.length > FIELD_LIMITS.loyaltyProgram) {
    throw new Error(overLimitMessage("Program name", FIELD_LIMITS.loyaltyProgram));
  }
  if (input.memberNumber.length > FIELD_LIMITS.loyaltyNumber) {
    throw new Error(overLimitMessage("Member number", FIELD_LIMITS.loyaltyNumber));
  }
  const userId = session.id!;
  await db.transaction(async (transaction) => {
    await lockUserForUpdate(transaction, userId);

    const [{ nextPos }] = await transaction
      .select({ nextPos: sql<number>`coalesce(max(${userLoyaltyNumbers.position}), -1) + 1` })
      .from(userLoyaltyNumbers)
      .where(eq(userLoyaltyNumbers.userId, userId));
    await transaction.insert(userLoyaltyNumbers).values({
      userId,
      programName: input.programName,
      memberNumber: input.memberNumber,
      position: nextPos,
    });
  });
  revalidatePath("/profile");
}

export async function deleteLoyaltyNumber(id: string): Promise<void> {
  const session = await requireUser();
  await db
    .delete(userLoyaltyNumbers)
    .where(and(eq(userLoyaltyNumbers.id, id), eq(userLoyaltyNumbers.userId, session.id!)));
  revalidatePath("/profile");
}

export async function addWishlistDestination(input: AddWishlistDestinationInput): Promise<void> {
  const session = await requireUser();
  if (input.name.length > FIELD_LIMITS.wishlistDestination) {
    throw new Error(overLimitMessage("Destination name", FIELD_LIMITS.wishlistDestination));
  }
  const userId = session.id!;
  await db.transaction(async (transaction) => {
    await lockUserForUpdate(transaction, userId);

    const [{ nextPos }] = await transaction
      .select({ nextPos: sql<number>`coalesce(max(${userWishlistDestinations.position}), -1) + 1` })
      .from(userWishlistDestinations)
      .where(eq(userWishlistDestinations.userId, userId));
    await transaction.insert(userWishlistDestinations).values({ userId, name: input.name, position: nextPos });
  });
  revalidatePath("/profile");
}

export async function deleteWishlistDestination(id: string): Promise<void> {
  const session = await requireUser();
  await db
    .delete(userWishlistDestinations)
    .where(and(eq(userWishlistDestinations.id, id), eq(userWishlistDestinations.userId, session.id!)));
  revalidatePath("/profile");
}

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

export async function addCompanion(input: AddCompanionInput): Promise<{ error?: string }> {
  const session = await requireUser();
  const userId = session.id!;

  const trimmedName = input.name?.trim() ?? "";
  if (!trimmedName) return { error: "Companion name is required." };
  if (trimmedName.length > FIELD_LIMITS.companionName) {
    return { error: overLimitMessage("Companion name", FIELD_LIMITS.companionName) };
  }

  try {
    await db.transaction(async (transaction) => {
      await lockUserForUpdate(transaction, userId);

      const [{ count }] = await transaction
        .select({ count: sql<number>`count(*)::int` })
        .from(userCompanions)
        .where(eq(userCompanions.userId, userId));
      if (count >= MAX_COMPANIONS) {
        throw new Error(COMPANION_LIMIT_EXCEEDED);
      }

      const [{ nextPos }] = await transaction
        .select({ nextPos: sql<number>`coalesce(max(${userCompanions.position}), -1) + 1` })
        .from(userCompanions)
        .where(eq(userCompanions.userId, userId));

      await transaction.insert(userCompanions).values({
        userId,
        name: trimmedName,
        age: input.age ?? null,
        position: nextPos,
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === COMPANION_LIMIT_EXCEEDED) {
      return { error: `Companion limit reached (${MAX_COMPANIONS} maximum).` };
    }
    return { error: "Something went wrong." };
  }
  revalidatePath("/profile");
  return {};
}

export async function updateCompanion(id: string, patch: UpdateCompanionPatch): Promise<{ error?: string }> {
  const session = await requireUser();

  const trimmedName = patch.name !== undefined ? patch.name.trim() : undefined;
  if (trimmedName !== undefined) {
    if (!trimmedName) return { error: "Companion name is required." };
    if (trimmedName.length > FIELD_LIMITS.companionName) {
      return { error: overLimitMessage("Companion name", FIELD_LIMITS.companionName) };
    }
  }
  if (patch.age !== undefined && patch.age !== null) {
    if (!Number.isInteger(patch.age) || patch.age < 0 || patch.age > MAX_COMPANION_AGE) {
      return { error: `Age must be between 0 and ${MAX_COMPANION_AGE}.` };
    }
  }
  if (patch.passportExpiry !== undefined && !isValidIsoDate(patch.passportExpiry)) {
    return { error: "Passport expiry must be a valid date (YYYY-MM-DD)." };
  }

  if (travelDocumentsNeedKey(patch)) return { error: TRAVEL_DOCUMENTS_NEED_KEY };

  let updated: { id: string }[];
  try {
    updated = await db
      .update(userCompanions)
      .set({
        name: trimmedName,
        age: patch.age ?? null,
        passportNumber: encryptOptionalField(patch.passportNumber) ?? null,
        passportExpiry: patch.passportExpiry ?? null,
        passportNationality: patch.passportNationality ?? null,
        knownTravelerNumber: encryptOptionalField(patch.knownTravelerNumber) ?? null,
        username: patch.username ?? null,
      })
      .where(and(eq(userCompanions.id, id), eq(userCompanions.userId, session.id!)))
      .returning({ id: userCompanions.id });
  } catch {
    return { error: "Something went wrong." };
  }
  if (updated.length === 0) return { error: "Companion not found." };
  revalidatePath("/profile");
  return {};
}

export async function deleteCompanion(id: string): Promise<void> {
  const session = await requireUser();
  await db.delete(userCompanions).where(and(eq(userCompanions.id, id), eq(userCompanions.userId, session.id!)));
  revalidatePath("/profile");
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
