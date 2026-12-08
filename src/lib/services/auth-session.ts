import "server-only";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import type { z } from "zod";
import {
  ActivityEventType,
  type ActivityIdentity,
  type Actor,
  type SessionEnded,
  type SignInResult,
} from "@/data/types";
import { db } from "@/db";
import { users } from "@/db/schema";
import { recordActivity } from "@/lib/activity";
import { completeMfaSession, type createSession } from "@/lib/api/contract/auth";
import { ApiError, LockedOutError } from "@/lib/api/errors";
import { lockoutMessage } from "@/lib/auth-throttle";
import {
  authorizeCredentials,
  LockedOutError as CredentialsLockedOutError,
  MfaRequiredError,
  type AuthorizedUser,
} from "@/lib/authorize-credentials";
import { endBrowserSession, startSession } from "@/lib/db-session";
import { MFA_COOKIE, MFA_TICKET_TTL_MS } from "@/lib/mfa";
import { isHttpsRequest } from "@/lib/request-origin";

// The ticket cookie goes to the code step and nowhere else; expiring it needs the same path.
function ticketCookieOptions(requestHeaders: Headers, maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isHttpsRequest(requestHeaders),
    path: completeMfaSession.path,
    maxAge,
  };
}

function lockedOut({ retryAfterSeconds }: CredentialsLockedOutError): LockedOutError {
  return new LockedOutError(lockoutMessage(retryAfterSeconds), retryAfterSeconds);
}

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
      const options = ticketCookieOptions(requestHeaders, MFA_TICKET_TTL_MS / 1000);
      (await cookies()).set(MFA_COOKIE, error.ticket, options);
      return { mfaRequired: true };
    }
    if (error instanceof CredentialsLockedOutError) throw lockedOut(error);
    throw error;
  }
  if (!user) throw new ApiError({ status: 401, code: "invalid_credentials", message: "Invalid username or password." });
  await startSession(user, client, requestHeaders);
  return { mfaRequired: false };
}

/**
 * The code step. The ticket carries the account, "Keep me signed in" and the session version; authorizeCredentials
 * verifies it with the code, throttles and records. A refused code keeps the ticket for another try.
 */
export async function signInWithMfaCode(
  { client, code, remember = false }: z.output<typeof completeMfaSession.body>,
  requestHeaders: Headers
): Promise<void> {
  const cookieJar = await cookies();
  const ticket = cookieJar.get(MFA_COOKIE)?.value;
  if (!ticket)
    throw new ApiError({
      status: 401,
      code: "sign_in_expired",
      message: "Your sign-in timed out. Enter your username and password again.",
    });

  let user: AuthorizedUser | null;
  try {
    user = await authorizeCredentials({ mfaTicket: ticket, code, remember }, { headers: requestHeaders });
  } catch (error) {
    if (error instanceof CredentialsLockedOutError) throw lockedOut(error);
    throw error;
  }
  if (!user) throw new ApiError({ status: 401, code: "invalid_code", message: "That code didn't work. Try again." });
  await startSession(user, client, requestHeaders);
  cookieJar.set(MFA_COOKIE, "", ticketCookieOptions(requestHeaders, 0));
}

// Best-effort and read-only: the event needs the stable ID and canonical username, but a lookup failure must never
// block signing out.
async function signOutIdentity(userId: string): Promise<ActivityIdentity | null> {
  try {
    const [row] = await db.select({ id: users.id, username: users.username }).from(users).where(eq(users.id, userId));
    return row ?? null;
  } catch {
    return null;
  }
}

export async function signOutCurrentSession(actor: Actor): Promise<SessionEnded> {
  const identity = await signOutIdentity(actor.userId);
  // A failure propagates: the user is still signed in, so nothing is recorded.
  await endBrowserSession();
  recordActivity({ type: ActivityEventType.SignOut, actor: identity });
  return { signedOut: true, redirectTo: "/sign-in" };
}
