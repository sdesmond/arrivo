import "server-only";
import bcrypt from "bcryptjs";
import { eq, sql, type SQL } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db";
import { users } from "@/db/schema";
import { ActivityEventType, AuthErrorCode, type ActivityTarget } from "@/data/types";
import {
  accountTarget,
  checkThrottle,
  clearFailures,
  clientIpFromHeaders,
  refundAttempt,
  reserveAttempt,
  signInTargets,
} from "./auth-throttle";
import { recordActivity } from "./activity";
import { readMfaPolicy } from "./mfa-policy";
import { createMfaTicket, verifyMfaTicket } from "./mfa";
import { consumeMfaChallenge, isMfaChallengeConsumed } from "./mfa-challenges";
import { verifySecondFactor } from "./mfa-store";
import { isHttpsRequest } from "./request-origin";
import { lockCurrentSecurityVersion } from "./session-version";
import { normalizeUsername, USERNAME_MAX_LENGTH, validateUsername } from "./username";
import { isWithinSignInPasswordLimit } from "./validation-limits";
import {
  DEVICE_COOKIE,
  DEVICE_COOKIE_MAX_AGE_SECONDS,
  findTrustedDevice,
  isMfaRemembered,
  readDeviceToken,
  rememberDevice,
} from "./trusted-devices";

export class LockedOutError extends Error {
  code = AuthErrorCode.Locked;
  constructor(readonly retryAfterSeconds: number) {
    super("Sign-in temporarily locked.");
    this.name = "LockedOutError";
  }
}

export class MfaRequiredError extends Error {
  code = AuthErrorCode.MfaRequired;
  constructor(readonly ticket: string) {
    super("Second factor required.");
    this.name = "MfaRequiredError";
  }
}

export interface AuthorizedUser {
  id: string;
  name: string | null;
  sessionVersion: number;
  // Stored with the session. Sessions are listed under Profile → Security, where each can be signed out.
  deviceId: string;
  // "Keep me signed in"; unticked sessions end 12 hours after sign-in (src/lib/session-policy.ts).
  keepSignedIn: boolean;
  mfaEnrollmentRequired?: boolean;
  // An app sign-in only: the app holds the token itself, where a browser's lives in its cookie.
  deviceToken?: string;
}

/** An app signs in without cookies: its device token and the name it gave itself come from the request body. */
export interface AppSignIn {
  label: string;
  deviceToken?: string;
}

// Only the headers are read, so callers need no real request.
type SignInRequest = Pick<Request, "headers">;

// Compared against when the username is unknown, so a miss costs the same bcrypt time as a wrong password.
const DUMMY_PASSWORD_HASH = "$2a$10$CwTycUXWue0Thq9StjUM0uJ8ZxHgx4G7R2nqvdTq7SR1RbpqW3k7y";

const userColumns = {
  id: users.id,
  name: users.name,
  username: users.username,
  passwordHash: users.passwordHash,
  sessionVersion: users.sessionVersion,
  mfaEnabledAt: users.mfaEnabledAt,
  totpSecret: users.totpSecret,
  totpLastStep: users.totpLastStep,
};

type UserRow = {
  id: string;
  name: string | null;
  username: string;
  sessionVersion: number;
};

// Every successful sign-in remembers the browser (OWASP device cookies): it then gets its own failure budget, and it
// is only remembered for throttling and two-factor. `rememberMfa` is the code step's 30-day opt-in.
async function completeSignIn(
  user: UserRow,
  request: SignInRequest,
  { keepSignedIn, rememberMfa }: { keepSignedIn: boolean; rememberMfa: boolean },
  app?: AppSignIn
): Promise<AuthorizedUser> {
  const { token, deviceId } = await rememberDevice({
    userId: user.id,
    sessionVersion: user.sessionVersion,
    existingToken: deviceTokenOf(request, app),
    userAgent: request.headers.get("user-agent"),
    ...(app ? { label: app.label } : {}),
    rememberMfa,
  });
  // Every other caller is a route handler or a server action, so cookies can be set here.
  if (!app) {
    (await cookies()).set(DEVICE_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttpsRequest(request.headers),
      path: "/",
      maxAge: DEVICE_COOKIE_MAX_AGE_SECONDS,
    });
  }
  // Last, once the sign-in has succeeded; never throws and runs after the response.
  recordActivity({ type: ActivityEventType.SignIn, actor: { id: user.id, username: user.username } });
  return {
    id: user.id,
    name: user.name,
    sessionVersion: user.sessionVersion,
    deviceId,
    keepSignedIn,
    ...(app ? { deviceToken: token } : {}),
  };
}

// An app names its device in the body; a browser's token rides in its cookie.
function deviceTokenOf(request: SignInRequest, app: AppSignIn | undefined): string | undefined {
  return app ? app.deviceToken : readDeviceToken(request.headers.get("cookie"));
}

// Failed sign-ins name the account that was attempted, never an authenticated actor. Nothing but the canonical
// username of a matched row, or a bounded username-shaped string that matched nothing, is ever kept.
function knownTarget(user: { id: string; username: string }): ActivityTarget {
  return { id: user.id, username: user.username };
}

function suppliedTarget(username: string | undefined): ActivityTarget | undefined {
  if (!username) return undefined;
  const normalized = normalizeUsername(username);
  return validateUsername(normalized) === null ? { id: null, username: normalized } : undefined;
}

// An extra read only for the event: any failure leaves the identity unavailable and never changes the outcome.
async function lookupTarget(condition: SQL, fallback: ActivityTarget | undefined): Promise<ActivityTarget | undefined> {
  try {
    const [row] = await db.select({ id: users.id, username: users.username }).from(users).where(condition);
    return row ? knownTarget(row) : fallback;
  } catch {
    return undefined;
  }
}

function lookupByUsername(username: string | undefined): Promise<ActivityTarget | undefined> {
  const supplied = suppliedTarget(username);
  if (!supplied) return Promise.resolve(undefined);
  return lookupTarget(sql`lower(${users.username}) = ${supplied.username}`, supplied);
}

function recordRejection(target: ActivityTarget | undefined): void {
  recordActivity({
    type: ActivityEventType.SignInFailed,
    actor: null,
    ...(target ? { target } : {}),
  });
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

// Credentials arrive form-encoded, so booleans are strings.
function booleanField(value: unknown): boolean {
  return value === true || value === "true" || value === "on";
}

async function authorizePassword(
  username: string,
  password: string,
  keepSignedIn: boolean,
  request: SignInRequest,
  app?: AppSignIn
) {
  const [user] = await db
    .select(userColumns)
    .from(users)
    .where(sql`lower(${users.username}) = ${normalizeUsername(username)}`);
  // A browser the owner signed in from before gets its own failure budget, so guesses from anywhere else
  // (which count against the username and IP) can't lock them out there.
  const device = user ? await findTrustedDevice(deviceTokenOf(request, app), user) : null;
  const targets = device
    ? [accountTarget("device", device.id)]
    : signInTargets(username, clientIpFromHeaders(request.headers));

  const throttle = await checkThrottle(targets);
  const attempted = user ? knownTarget(user) : suppliedTarget(username);
  if (throttle.locked) {
    recordRejection(attempted);
    throw new LockedOutError(throttle.retryAfterSeconds);
  }
  // Counted before bcrypt, so parallel guesses can't all pass the check above before any of them is recorded.
  const reservation = await reserveAttempt(targets);
  if (reservation.locked) {
    recordRejection(attempted);
    throw new LockedOutError(reservation.retryAfterSeconds);
  }

  const valid = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
  if (!user?.passwordHash || !valid) {
    recordRejection(attempted);
    return null;
  }

  // The account key is cleared; the IP key only gives back this attempt, so one valid account can't reset the IP
  // budget for guessing at others.
  await clearFailures([targets[0]]);
  if (targets.length > 1) await refundAttempt(targets.slice(1));
  if (user.mfaEnabledAt && !isMfaRemembered(device)) {
    throw new MfaRequiredError(createMfaTicket(user.id, { keepSignedIn, sessionVersion: user.sessionVersion }));
  }
  const policy = await readMfaPolicy(db, user.id);
  if (policy.sessionVersion !== user.sessionVersion || policy.enrolled !== !!user.mfaEnabledAt) return null;
  const result = await completeSignIn(user, request, { keepSignedIn, rememberMfa: false }, app);
  if (policy.required && !policy.enrolled) result.mfaEnrollmentRequired = true;
  return result;
}

async function authorizeSecondFactor(
  ticket: string,
  code: string | undefined,
  rememberMfa: boolean,
  request: SignInRequest,
  app?: AppSignIn
) {
  const verified = verifyMfaTicket(ticket);
  if (!verified) {
    // An unverified ticket's identity is never trusted, so nothing is attributed.
    recordRejection(undefined);
    return null;
  }
  const { userId, keepSignedIn, sessionVersion, challengeId, expiresAt } = verified;

  if (!code) {
    recordRejection(await lookupTarget(eq(users.id, userId), undefined));
    return null;
  }

  const target = accountTarget("mfa", userId);
  const throttle = await checkThrottle([target]);
  if (throttle.locked) {
    recordRejection(await lookupTarget(eq(users.id, userId), undefined));
    throw new LockedOutError(throttle.retryAfterSeconds);
  }

  const outcome = await db.transaction(async (transaction) => {
    if (!(await lockCurrentSecurityVersion(transaction, userId, sessionVersion)))
      return { user: undefined, accepted: false };
    const [user] = await transaction.select(userColumns).from(users).where(eq(users.id, userId));
    if (!user?.mfaEnabledAt) return { user, accepted: false };
    const policy = await readMfaPolicy(transaction, userId);
    if (!policy.enrolled || policy.sessionVersion !== sessionVersion) return { user, accepted: false };
    // Rechecked now that the account lock is held: a ticket can expire, or a sibling submission can complete it,
    // while this one waited. Nothing is counted or verified for a challenge that can no longer sign in.
    if (expiresAt < Date.now() || (await isMfaChallengeConsumed(transaction, challengeId)))
      return { user, accepted: false };
    // Counted on this transaction before the code is checked, so parallel codes can't outrun the budget.
    const reservation = await reserveAttempt([target], undefined, transaction);
    if (reservation.locked) return { user, accepted: false, retryAfterSeconds: reservation.retryAfterSeconds };
    const accepted = await verifySecondFactor(
      { id: user.id, totpSecret: user.totpSecret, totpLastStep: user.totpLastStep },
      code,
      Date.now(),
      transaction
    );
    // Recorded with the factor's own effects (a spent recovery code, an advanced TOTP step) in one commit, so a
    // challenge is consumed exactly when a factor was. A refused factor consumes nothing.
    if (accepted) await consumeMfaChallenge(transaction, challengeId, expiresAt);
    return { user, accepted };
  });
  const { user, accepted } = outcome;
  if (!user?.mfaEnabledAt) {
    recordRejection(user ? knownTarget(user) : undefined);
    return null;
  }
  if (outcome.retryAfterSeconds !== undefined) {
    recordRejection(knownTarget(user));
    throw new LockedOutError(outcome.retryAfterSeconds);
  }
  if (!accepted) {
    recordRejection(knownTarget(user));
    return null;
  }

  await clearFailures([target]);
  return completeSignIn(user, request, { keepSignedIn, rememberMfa }, app);
}

// Both password and MFA sign-in requests go through the same credential checks. The sign-in service supplies
// app session metadata after validating the client.
export async function authorizeCredentials(
  credentials: Partial<Record<string, unknown>>,
  request: SignInRequest,
  app?: AppSignIn
): Promise<AuthorizedUser | null> {
  const ticket = stringField(credentials.mfaTicket);
  if (ticket) {
    return authorizeSecondFactor(
      ticket,
      stringField(credentials.code),
      booleanField(credentials.remember),
      request,
      app
    );
  }

  const username = stringField(credentials.username);
  const password = stringField(credentials.password);
  if (!username || !password) {
    recordRejection(await lookupByUsername(username));
    return null;
  }
  // Oversize input can't match an account; stop before it reaches the throttle table, a query or bcrypt.
  if (normalizeUsername(username).length > USERNAME_MAX_LENGTH || !isWithinSignInPasswordLimit(password)) {
    recordRejection(undefined);
    return null;
  }
  return authorizePassword(username, password, booleanField(credentials.keepSignedIn), request, app);
}
