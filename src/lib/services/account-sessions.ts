import "server-only";
import { SignInNotice, type Actor, type SessionEnded, type SessionSummary } from "@/data/types";
import { ApiError } from "@/lib/api/errors";
import { endApiSession } from "@/lib/api/session";
import { bumpSessionVersion, lockCurrentSecurityVersion } from "@/lib/session-version";
import { currentSessionTokenHash, deleteUserSession, listUserSessions } from "@/lib/user-sessions";
import { guarded, revokedSession } from "@/lib/services/account-security-internal";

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
  if (!current) throw revokedSession();
  return endApiSession(`/sign-in?notice=${SignInNotice.SignedOutEverywhere}`);
}

/** The caller's live sessions, browsers and apps together, most recently used first, with the current one marked. */
export async function listSessions(actor: Actor): Promise<SessionSummary[]> {
  return listUserSessions(actor.userId, await currentSessionTokenHash());
}

/**
 * Signs one of the caller's own sessions out under the version lock. An unknown id and another user's answer the same
 * 404 and delete nothing. Signing out the session making the request also ends it and answers where to go; any other
 * id answers `null`. The `arrivo_device` cookie stays: the browser remains trusted for throttling and two-factor.
 */
export async function removeSession(actor: Actor, sessionId: string): Promise<SessionEnded | null> {
  const currentHash = await currentSessionTokenHash();
  const outcome = await guarded(async (transaction) => {
    if (!(await lockCurrentSecurityVersion(transaction, actor.userId, actor.sessionVersion))) return "revoked";
    return deleteUserSession(actor.userId, sessionId, currentHash, transaction);
  });
  if (outcome === "revoked") throw revokedSession();
  if (!outcome) throw new ApiError({ status: 404, code: "not_found", message: "Session not found." });
  if (!outcome.wasCurrent) return null;
  return endApiSession("/sign-in");
}
