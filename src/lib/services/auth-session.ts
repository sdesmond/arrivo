import "server-only";
import { cookies } from "next/headers";
import type { z } from "zod";
import type { SignInResult } from "@/data/types";
import type { createSession } from "@/lib/api/contract/auth";
import { ApiError, LockedOutError } from "@/lib/api/errors";
import { lockoutMessage } from "@/lib/auth-throttle";
import {
  authorizeCredentials,
  LockedOutError as CredentialsLockedOutError,
  MfaRequiredError,
  type AuthorizedUser,
} from "@/lib/authorize-credentials";
import { startSession } from "@/lib/db-session";
import { MFA_COOKIE, MFA_TICKET_TTL_MS } from "@/lib/mfa";
import { isHttpsRequest } from "@/lib/request-origin";

/**
 * Password sign-in. Throttling, activity records and the second-factor decision all belong to authorizeCredentials,
 * which /api/auth/callback/credentials runs too. A second factor leaves the ticket in a cookie for the code step.
 */
export async function signInWithPassword(
  { client, username, password, keepSignedIn = false }: z.output<typeof createSession.body>,
  requestHeaders: Headers
): Promise<SignInResult> {
  let user: AuthorizedUser | null;
  try {
    user = await authorizeCredentials({ username, password, keepSignedIn }, { headers: requestHeaders });
  } catch (error) {
    if (error instanceof MfaRequiredError) {
      (await cookies()).set(MFA_COOKIE, error.ticket, {
        httpOnly: true,
        sameSite: "lax",
        secure: isHttpsRequest(requestHeaders),
        path: "/",
        maxAge: MFA_TICKET_TTL_MS / 1000,
      });
      return { mfaRequired: true };
    }
    if (error instanceof CredentialsLockedOutError)
      throw new LockedOutError(lockoutMessage(error.retryAfterSeconds), error.retryAfterSeconds);
    throw error;
  }
  if (!user) throw new ApiError({ status: 401, code: "invalid_credentials", message: "Invalid username or password." });
  await startSession(user, client, requestHeaders);
  return { mfaRequired: false };
}
