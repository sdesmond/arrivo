import { apiRoute } from "@/lib/api/route";
import { createSession } from "@/lib/api/contract/auth";
import { signInWithPassword } from "@/lib/services/auth-session";

// Public: there is no session yet. authorizeCredentials throttles guessing, so there is no per-user rate limit.
export const POST = apiRoute(createSession, ({ body, headers }) => signInWithPassword(body, headers), {
  public: true,
});
