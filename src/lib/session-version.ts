import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { userSessions, users } from "@/db/schema";
import type { Actor } from "@/data/types";
import type { DbTransaction } from "./row-locks";

/**
 * Pre-session guard (sign-in's second factor, which has no session row): lock the account and reject a ticket issued
 * under an older security version.
 */
export async function lockCurrentSecurityVersion(
  transaction: DbTransaction,
  userId: string,
  sessionVersion: number | undefined
): Promise<boolean> {
  if (sessionVersion === undefined) return false;
  const rows = (await transaction.execute(sql`select ${users.sessionVersion} as "sessionVersion"
    from ${users} where ${users.id} = ${userId} for update`)) as unknown as { sessionVersion: number }[];
  return rows[0]?.sessionVersion === sessionVersion;
}

/**
 * Account-security guard: lock the account, then the caller's own session row (the order every writer uses), and
 * refuse unless that row still belongs to the account, carries its current security version and has not expired. A
 * session revoked individually after requireApiUser() keeps its version, so the version alone would let it write.
 * Missing identity or row fails closed.
 */
export async function lockCurrentSession(transaction: DbTransaction, actor: Actor): Promise<boolean> {
  const { userId, sessionId, sessionVersion } = actor;
  if (!sessionId || sessionVersion === undefined) return false;
  if (!(await lockCurrentSecurityVersion(transaction, userId, sessionVersion))) return false;
  const rows = await transaction.execute(sql`select 1 as "live" from ${userSessions}
    where ${userSessions.id} = ${sessionId} and ${userSessions.userId} = ${userId}
    and ${userSessions.sessionVersion} = ${sessionVersion} and ${userSessions.expiresAt} > now() for update`);
  return rows.length === 1;
}

// Bumping the user's security version revokes sessions issued at an older version.
export async function bumpSessionVersion(userId: string, executor: Pick<DbTransaction, "update"> = db): Promise<void> {
  await executor
    .update(users)
    .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, userId));
}
