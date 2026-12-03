import "server-only";
import { signOut } from "@/auth";
import type { SessionEnded } from "@/data/types";

/**
 * The one place an API handler ends the caller's session, so the mechanism has a single swap point. Auth.js clears
 * its session cookie on the response; the body tells the client where to go next.
 */
export async function endApiSession(redirectTo = "/sign-in"): Promise<SessionEnded> {
  await signOut({ redirect: false });
  return { signedOut: true, redirectTo };
}
