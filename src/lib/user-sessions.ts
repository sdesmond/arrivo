import "server-only";
import { and, desc, eq, gt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { db } from "@/db";
import { userSessions, users } from "@/db/schema";
import type { SessionClient, SessionSummary } from "@/data/types";
import { hashSessionToken } from "./db-session";
import type { DbTransaction } from "./row-locks";
import { readBearerToken, SESSION_COOKIE } from "./session-policy";

/** The hash of the token this request signs in with (a bearer token, else the session cookie), if it has one. */
export async function currentSessionTokenHash(): Promise<string | undefined> {
  const token = readBearerToken(await headers()) ?? (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? hashSessionToken(token) : undefined;
}

/**
 * The account's live sessions, browsers and apps together, most recently used first. A session the last
 * sign-out-everywhere revoked or whose expiry passed is not live and is left out.
 */
export async function listUserSessions(
  userId: string,
  currentTokenHash: string | undefined,
  now = new Date()
): Promise<SessionSummary[]> {
  const rows = await db
    .select({
      id: userSessions.id,
      label: userSessions.label,
      client: userSessions.client,
      tokenHash: userSessions.tokenHash,
      lastUsedAt: userSessions.lastUsedAt,
    })
    .from(userSessions)
    .innerJoin(users, and(eq(users.id, userSessions.userId), eq(users.sessionVersion, userSessions.sessionVersion)))
    .where(and(eq(userSessions.userId, userId), gt(userSessions.expiresAt, now)))
    .orderBy(desc(userSessions.lastUsedAt));

  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    client: row.client as SessionClient,
    lastUsedAt: row.lastUsedAt.toISOString(),
    isCurrent: !!currentTokenHash && row.tokenHash === currentTokenHash,
  }));
}

/**
 * Deletes one of the user's own sessions. `null` means nothing matched (unknown or another user's id); otherwise
 * `wasCurrent` says whether it was the session making the request.
 */
export async function deleteUserSession(
  userId: string,
  sessionId: string,
  currentTokenHash: string | undefined,
  executor: Pick<DbTransaction, "delete"> = db
): Promise<{ wasCurrent: boolean } | null> {
  const [removed] = await executor
    .delete(userSessions)
    .where(and(eq(userSessions.id, sessionId), eq(userSessions.userId, userId)))
    .returning({ tokenHash: userSessions.tokenHash });
  if (!removed) return null;
  return { wasCurrent: !!currentTokenHash && removed.tokenHash === currentTokenHash };
}
