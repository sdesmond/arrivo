"use server";

import { requireUser } from "@/lib/auth-helpers";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { signOut } from "@/auth";
import bcrypt from "bcryptjs";
import { AccountDeletionFailure, ActivityEventType } from "@/data/types";
import { deleteOwnAccount } from "@/lib/account-deletion";
import { runAccountDeletionEffects } from "@/lib/account-deletion-effects";
import { isWithinSignInPasswordLimit } from "@/lib/validation-limits";
import { accountTarget, checkThrottle, clearFailures, lockoutMessage, recordFailure } from "@/lib/auth-throttle";
import type { DeleteAccountResult, TripDeletionChoice } from "@/data/types";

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
