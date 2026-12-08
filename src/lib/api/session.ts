import "server-only";
import { signOut } from "@/auth";
import type { SessionEnded } from "@/data/types";
import { endDatabaseSession } from "@/lib/db-session";

/**
 * The one place an API handler ends the caller's session, so the mechanism has a single swap point. The database
 * session and the Auth.js one both have their cookie cleared on the response; the body tells the client where to go
 * next.
 */
export async function endApiSession(redirectTo = "/sign-in"): Promise<SessionEnded> {
  // Callers have already committed, and the row is dead by version bump or cascade: a failure here must not undo
  // their answer.
  await endDatabaseSession().catch(() => {});
  await signOut({ redirect: false });
  return { signedOut: true, redirectTo };
}
