import "server-only";
import { cookies } from "next/headers";
import { db } from "@/db";
import { SignInNotice, type Actor, type SessionEnded } from "@/data/types";
import { ApiError } from "@/lib/api/errors";
import { endApiSession } from "@/lib/api/session";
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
