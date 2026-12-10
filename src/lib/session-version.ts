import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import type { DbTransaction } from "./row-locks";

/** Lock the account and reject a session that was revoked after requireUser(). */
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

// Bumping the user's security version revokes sessions issued at an older version.
export async function bumpSessionVersion(userId: string, executor: Pick<DbTransaction, "update"> = db): Promise<void> {
  await executor
    .update(users)
    .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, userId));
}
