import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { credentialAuthorizations } from "@/db/schema";
import type { PasswordPolicy } from "@/data/types";
import { ApiError, LockedOutError } from "@/lib/api/errors";
import { checkThrottle, clearFailures, lockoutMessage, reserveAttempt, type ThrottleTarget } from "@/lib/auth-throttle";
import { guardTransactionDeadline } from "@/lib/request-deadline";
import type { DbTransaction } from "@/lib/server-action-locks";

/** One transaction that commits only before the request deadline, so a late commit can't outrun the client's timeout. */
export function guarded<Result>(work: (transaction: DbTransaction) => Promise<Result>): Promise<Result> {
  return db.transaction((transaction) => guardTransactionDeadline(transaction, () => work(transaction)));
}

export function revokedSession(): ApiError {
  return new ApiError({ status: 401, code: "unauthenticated", message: "Sign in to continue." });
}

export function mfaPolicyUnavailable(): ApiError {
  return new ApiError({ status: 503, code: "mfa_policy_unavailable", message: "Two-factor policy is unavailable." });
}

/** Refuses before any credential work when the failure budget for these targets is already spent. */
export async function refuseIfLockedOut(targets: ThrottleTarget[]): Promise<void> {
  const throttle = await checkThrottle(targets);
  if (throttle.locked) throw new LockedOutError(lockoutMessage(throttle.retryAfterSeconds), throttle.retryAfterSeconds);
}

/**
 * Counts one attempt against the failure budget before its credential is checked, so parallel guesses are counted
 * before any of them verifies. A refusal means the budget is spent. A correct attempt clears the count afterwards.
 */
export async function reserveCredentialAttempt(targets: ThrottleTarget[], transaction?: DbTransaction): Promise<void> {
  const reservation = await reserveAttempt(targets, undefined, transaction);
  if (reservation.locked) {
    throw new LockedOutError(lockoutMessage(reservation.retryAfterSeconds), reservation.retryAfterSeconds);
  }
}

/** Clears the budget after the change committed; a failure here leaves a stale count, which only fails safe. */
export async function clearAttempts(targets: ThrottleTarget[]): Promise<void> {
  try {
    await clearFailures(targets);
  } catch (error) {
    console.warn("Could not clear the failure budget after a committed change", error);
  }
}

export function fieldRefusal(field: string, message: string, policy?: PasswordPolicy): ApiError {
  return new ApiError({ status: 422, code: "validation_failed", message, fields: { [field]: [message] }, policy });
}

export async function invalidateResetLinks(transaction: DbTransaction, userId: string): Promise<void> {
  await transaction.execute(sql`update ${credentialAuthorizations} set invalidated_at = now()
    where ${credentialAuthorizations.userId} = ${userId} and ${credentialAuthorizations.purpose} in ('reset', 'recovery')
    and ${credentialAuthorizations.consumedAt} is null and ${credentialAuthorizations.invalidatedAt} is null`);
}
