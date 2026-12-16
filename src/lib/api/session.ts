import "server-only";
import type { SessionEnded } from "@/data/types";
import { abandonBrowserSession, endBrowserSession } from "@/lib/db-session";

// The name only: a failed delete's message carries the session token hash.
function logFailure(step: string, error: unknown): void {
  console.error(`[session] ${step} failed (${error instanceof Error ? error.name : "UnknownError"})`);
}

/**
 * The one place an API handler ends the caller's session after committing an operation that revoked it (version bump
 * or cascade). It never fails, so a committed operation is never answered with an error; the body tells the client
 * where to go next.
 */
export async function endApiSession(redirectTo = "/sign-in"): Promise<SessionEnded> {
  try {
    await endBrowserSession();
  } catch (error) {
    logFailure("Ending the session", error);
    await abandonBrowserSession().catch((failure) => logFailure("Expiring the session cookies", failure));
  }
  return { signedOut: true, redirectTo };
}
