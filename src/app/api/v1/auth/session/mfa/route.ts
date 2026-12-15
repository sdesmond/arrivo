import { apiRoute } from "@/lib/api/route";
import { signInResultResponse } from "@/lib/api/response/auth";
import { completeMfaSession } from "@/lib/api/contract/auth";
import { signInWithMfaCode } from "@/lib/services/auth-session";

// Public: there is no session yet. authorizeCredentials throttles code guessing, so there is no per-user rate limit.
export const POST = apiRoute(completeMfaSession, ({ body, headers }) => signInWithMfaCode(body, headers), {
  public: true,
  response: signInResultResponse,
});
