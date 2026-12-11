import "server-only";
import { eq } from "drizzle-orm";
import { consumedMfaChallenges } from "@/db/schema";
import type { DbTransaction } from "./row-locks";

/**
 * A sign-in second-factor ticket completes at most one session. Both calls run in the sign-in transaction, under the
 * account row lock, so concurrent submissions of one ticket are serialized: the loser sees the winner's row. Only the
 * ticket's random challenge id is kept, never a token or a factor, and a failed factor records nothing.
 */
export async function isMfaChallengeConsumed(transaction: DbTransaction, challengeId: string): Promise<boolean> {
  const [row] = await transaction
    .select({ challengeId: consumedMfaChallenges.challengeId })
    .from(consumedMfaChallenges)
    .where(eq(consumedMfaChallenges.challengeId, challengeId));
  return !!row;
}

/** Records acceptance. The primary key backs the lock: a duplicate throws, which rolls the whole sign-in back. */
export async function consumeMfaChallenge(
  transaction: DbTransaction,
  challengeId: string,
  expiresAt: number
): Promise<void> {
  await transaction.insert(consumedMfaChallenges).values({ challengeId, expiresAt: new Date(expiresAt) });
}
