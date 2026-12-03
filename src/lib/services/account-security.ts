import "server-only";
import { db } from "@/db";
import { SignInNotice, type Actor, type SessionEnded } from "@/data/types";
import { ApiError } from "@/lib/api/errors";
import { endApiSession } from "@/lib/api/session";
import { bumpSessionVersion, lockCurrentSecurityVersion } from "@/lib/session-version";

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
