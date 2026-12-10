import "server-only";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import type { z } from "zod";
import {
  ActivityEventType,
  SessionClient,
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
  type AppSignIn,
  type AuthorizedUser,
} from "@/lib/authorize-credentials";
import { endBrowserSession, startAppSession, startSession } from "@/lib/db-session";
import { MFA_COOKIE, MFA_TICKET_TTL_MS } from "@/lib/mfa";
import { isHttpsRequest } from "@/lib/request-origin";
import { isAppClientRequest } from "@/lib/session-policy";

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

// The header decides whether the origin checks ran (an app sends no browser metadata), and the body decides whether
// the session lands in a cookie. They must agree, or a browser could skip the checks and still be given a cookie.
function assertClientMatchesHeader(client: SessionClient, requestHeaders: Headers): void {
  if ((client === SessionClient.App) !== isAppClientRequest(requestHeaders))
    throw new ApiError({
      status: 422,
      code: "validation_failed",
      message: "Check the submitted fields.",
      fields: { client: ["The client must match the X-Arrivo-Client header."] },
    });
}

function appSignIn(body: { client: SessionClient; label?: string; deviceToken?: string }): AppSignIn | undefined {
  if (body.client !== SessionClient.App) return undefined;
  return { label: body.label!, ...(body.deviceToken ? { deviceToken: body.deviceToken } : {}) };
}

// An app holds its session and device as tokens, so the response is the only place they ever appear.
function appResult(token: string, user: AuthorizedUser): SignInResult {
  return { mfaRequired: false, sessionToken: token, deviceToken: user.deviceToken! };
}

/**
 * Password sign-in. Throttling, activity records and the second-factor decision all belong to authorizeCredentials,
 * which /api/auth/callback/credentials runs too. A second factor leaves the ticket in a cookie for the code step, or in
 * the response for an app, which keeps no cookies.
 */
export async function signInWithPassword(
  body: z.output<typeof createSession.body>,
  requestHeaders: Headers
): Promise<SignInResult> {
  const { client, username, password, keepSignedIn = false } = body;
  assertClientMatchesHeader(client, requestHeaders);
  const app = appSignIn(body);
  let user: AuthorizedUser | null;
  try {
    user = await authorizeCredentials({ username, password, keepSignedIn }, { headers: requestHeaders }, app);
  } catch (error) {
    if (error instanceof MfaRequiredError) {
      if (app) return { mfaRequired: true, mfaTicket: error.ticket };
      const options = ticketCookieOptions(requestHeaders, MFA_TICKET_TTL_MS / 1000);
      (await cookies()).set(MFA_COOKIE, error.ticket, options);
      return { mfaRequired: true };
    }
    if (error instanceof CredentialsLockedOutError) throw lockedOut(error);
    throw error;
  }
  if (!user) throw new ApiError({ status: 401, code: "invalid_credentials", message: "Invalid username or password." });
  if (app) return appResult(await startAppSession(user, app.label), user);
  await startSession(user, client, requestHeaders);
  return { mfaRequired: false };
}

/**
 * The code step. The ticket carries the account, "Keep me signed in" and the session version; authorizeCredentials
 * verifies it with the code, throttles and records. A refused code keeps the ticket for another try. A browser's ticket
 * is in its cookie and it is answered with nothing (null); an app's is in the body and it is answered with its tokens.
 */
export async function signInWithMfaCode(
  body: z.output<typeof completeMfaSession.body>,
  requestHeaders: Headers
): Promise<SignInResult | null> {
  const { client, code, remember = false } = body;
  assertClientMatchesHeader(client, requestHeaders);
  const cookieJar = body.client === SessionClient.App ? undefined : await cookies();
  const ticket = body.client === SessionClient.App ? body.mfaTicket : cookieJar!.get(MFA_COOKIE)?.value;
  if (!ticket)
    throw new ApiError({
      status: 401,
      code: "sign_in_expired",
      message: "Your sign-in timed out. Enter your username and password again.",
    });

  const app = appSignIn(body);
  let user: AuthorizedUser | null;
  try {
    user = await authorizeCredentials({ mfaTicket: ticket, code, remember }, { headers: requestHeaders }, app);
  } catch (error) {
    if (error instanceof CredentialsLockedOutError) throw lockedOut(error);
    throw error;
  }
  if (!user) throw new ApiError({ status: 401, code: "invalid_code", message: "That code didn't work. Try again." });
  if (app) return appResult(await startAppSession(user, app.label), user);
  await startSession(user, client, requestHeaders);
  cookieJar!.set(MFA_COOKIE, "", ticketCookieOptions(requestHeaders, 0));
  return null;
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
