import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { auth, signOut } from "@/auth";
import { db } from "@/db";
import { trustedDevices, userSessions, users } from "@/db/schema";
import { SessionClient, type SessionUser } from "@/data/types";
import type { AuthorizedUser } from "./authorize-credentials";
import { readMfaPolicy } from "./mfa-policy";
import { isHttpsRequest } from "./request-origin";
import { AUTH_JS_SESSION_COOKIE, readBearerToken, SESSION_COOKIE, SHORT_SESSION_MS } from "./session-policy";
import { describeUserAgent } from "./trusted-devices";

// Database sessions: a random token in an httpOnly cookie, of which only the SHA-256 is stored. The row's expiry is
// authoritative. A Server Component cannot set cookies, so a kept session slides in the row while its cookie simply
// outlives it.
const KEPT_IDLE_MS = 30 * 24 * 60 * 60 * 1000;
// The longest lifetime browsers honor.
const KEPT_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function cookieOptions(secure: boolean, maxAge: number) {
  return { httpOnly: true, sameSite: "lax" as const, path: "/", secure, maxAge };
}

function expireAuthJsCookies(cookieJar: Awaited<ReturnType<typeof cookies>>): void {
  for (const { name } of cookieJar.getAll()) {
    // A browser ignores a __Secure- Set-Cookie that lacks the Secure attribute.
    if (AUTH_JS_SESSION_COOKIE.test(name)) cookieJar.set(name, "", cookieOptions(name.startsWith("__Secure-"), 0));
  }
}

function deleteByToken(token: string) {
  return db.delete(userSessions).where(eq(userSessions.tokenHash, hashSessionToken(token)));
}

async function insertSession(
  user: AuthorizedUser,
  client: SessionClient,
  label: string,
  now: Date
): Promise<{ token: string; maxAgeSeconds: number }> {
  const token = randomBytes(32).toString("base64url");
  await db.insert(userSessions).values({
    userId: user.id,
    deviceId: user.deviceId,
    client,
    label,
    tokenHash: hashSessionToken(token),
    sessionVersion: user.sessionVersion,
    keepSignedIn: user.keepSignedIn,
    mfaEnrollmentRequired: user.mfaEnrollmentRequired ?? false,
    createdAt: now,
    lastUsedAt: now,
    expiresAt: new Date(now.getTime() + (user.keepSignedIn ? KEPT_IDLE_MS : SHORT_SESSION_MS)),
  });
  return { token, maxAgeSeconds: user.keepSignedIn ? KEPT_COOKIE_MAX_AGE_SECONDS : SHORT_SESSION_MS / 1000 };
}

/** Signs this browser in: stores a session, sets its cookie and expires any Auth.js session cookie. */
export async function startSession(
  user: AuthorizedUser,
  client: SessionClient,
  requestHeaders: Headers,
  now = new Date()
): Promise<void> {
  const cookieJar = await cookies();
  // One cookie slot: the session it replaces is over, so its row goes too.
  const previous = cookieJar.get(SESSION_COOKIE)?.value;
  if (previous) await deleteByToken(previous);

  const { token, maxAgeSeconds } = await insertSession(
    user,
    client,
    describeUserAgent(requestHeaders.get("user-agent")),
    now
  );
  cookieJar.set(SESSION_COOKIE, token, cookieOptions(isHttpsRequest(requestHeaders), maxAgeSeconds));
  expireAuthJsCookies(cookieJar);
}

/** Signs an app in: stores a session under the app's own label and returns its token, which only the app holds. */
export async function startAppSession(user: AuthorizedUser, label: string, now = new Date()): Promise<string> {
  return (await insertSession(user, SessionClient.App, label, now)).token;
}

/** The account behind a session token, or null for an unknown, expired or revoked one. Fails closed. */
export async function resolveSession(token: string, now = new Date()): Promise<SessionUser | null> {
  try {
    const [session] = await db
      .select({
        id: userSessions.id,
        userId: userSessions.userId,
        deviceId: userSessions.deviceId,
        sessionVersion: userSessions.sessionVersion,
        userSessionVersion: users.sessionVersion,
        keepSignedIn: userSessions.keepSignedIn,
        mfaEnrollmentRequired: userSessions.mfaEnrollmentRequired,
        lastUsedAt: userSessions.lastUsedAt,
        expiresAt: userSessions.expiresAt,
      })
      .from(userSessions)
      .innerJoin(users, eq(users.id, userSessions.userId))
      .where(eq(userSessions.tokenHash, hashSessionToken(token)));
    if (!session || session.expiresAt <= now || session.sessionVersion !== session.userSessionVersion) return null;

    const user: SessionUser = { id: session.userId, sessionVersion: session.sessionVersion };
    // Only a session restricted at sign-in is re-checked, as the jwt callback in src/auth.ts does: turning the policy
    // on later must not restrict sessions that already exist.
    if (session.mfaEnrollmentRequired) {
      const policy = await readMfaPolicy(db, session.userId);
      if (policy.sessionVersion !== session.sessionVersion || policy.enrolled) return null;
      user.mfaEnrollmentRequired = policy.required;
    }

    if (session.keepSignedIn && now.getTime() - session.lastUsedAt.getTime() >= TOUCH_INTERVAL_MS) {
      await slide(session, now);
    }
    return user;
  } catch {
    return null;
  }
}

// The browser's row is bumped too: the 365-day purge of stale browsers would otherwise cascade away a live session.
async function slide(session: { id: string; deviceId: string }, now: Date): Promise<void> {
  try {
    await db
      .update(userSessions)
      .set({ lastUsedAt: now, expiresAt: new Date(now.getTime() + KEPT_IDLE_MS) })
      .where(eq(userSessions.id, session.id));
    await db.update(trustedDevices).set({ lastUsedAt: now }).where(eq(trustedDevices.id, session.deviceId));
  } catch {
    // The session is valid either way; the next request tries again.
  }
}

/**
 * The one answer to "who is calling". A bearer token is the app's session; the database cookie is authoritative: when it is present and invalid there is no
 * fallback. Without it, an Auth.js session still counts.
 */
export async function resolveSessionUser(): Promise<SessionUser | null> {
  // An app sends only a bearer token: there is no cookie to fall back to, so an invalid one is simply signed out.
  const bearer = readBearerToken(await headers());
  if (bearer) return resolveSession(bearer);
  // An empty value is a cookie expired earlier in this same request, not a session.
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) return resolveSession(token);
  return (await auth())?.user ?? null;
}

/** Deletes this browser's database session, if it has one, and expires its cookie. */
export async function endDatabaseSession(): Promise<void> {
  // An app's session is its token: the row goes and there is no cookie to expire.
  const bearer = readBearerToken(await headers());
  if (bearer) return void (await deleteByToken(bearer));
  const cookieJar = await cookies();
  const token = cookieJar.get(SESSION_COOKIE)?.value;
  if (!token) return;
  await deleteByToken(token);
  cookieJar.set(SESSION_COOKIE, "", cookieOptions(isHttpsRequest(await headers()), 0));
}

/**
 * Ends the session this browser is signed in with: the database one, then any Auth.js one it falls back to. A row
 * that cannot be deleted throws, leaving the browser signed in.
 */
export async function endBrowserSession(): Promise<void> {
  await endDatabaseSession();
  // A bearer request has no Auth.js session to end, and signOut would set cookies.
  if (readBearerToken(await headers())) return;
  await signOut({ redirect: false });
}

/**
 * The fallback when ending a session fails: expires this browser's session cookies and nothing else. For callers whose
 * session is already dead server-side, since a row left behind would otherwise still be usable.
 */
export async function abandonBrowserSession(): Promise<void> {
  if (readBearerToken(await headers())) return;
  const cookieJar = await cookies();
  cookieJar.set(SESSION_COOKIE, "", cookieOptions(isHttpsRequest(await headers()), 0));
  expireAuthJsCookies(cookieJar);
}
