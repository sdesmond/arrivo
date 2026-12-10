import { apiRoute } from "@/lib/api/route";
import { createSession, endSession } from "@/lib/api/contract/auth";
import { signInWithPassword, signOutCurrentSession } from "@/lib/services/auth-session";

// Public: there is no session yet. authorizeCredentials throttles guessing, so there is no per-user rate limit.
export const POST = apiRoute(createSession, ({ body, headers }) => signInWithPassword(body, headers), {
  public: true,
});

// A session that still owes MFA enrollment must be able to leave.
export const DELETE = apiRoute(endSession, ({ actor }) => signOutCurrentSession(actor), { allowEnrollment: true });
