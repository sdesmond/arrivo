import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/db";
import {
  CredentialAuthorizationPurpose,
  type CredentialAuthorizationAccount,
  type CredentialSecurityClock,
} from "@/data/types";
import {
  accountTarget,
  checkThrottle,
  clientIpFromHeaders,
  getIpPolicy,
  refundAttempt,
  reserveAttempt,
  type ThrottleTarget,
} from "@/lib/auth-throttle";
import { validateCredentialAuthorization, type CredentialAuthorizationDatabase } from "@/lib/credential-authorizations";
import { credentialLinkCookie } from "@/lib/credential-link-cookie";

// Limited, reset-only browser context. The cookie carries the raw reset token so every request revalidates it by
// digest in the database: replacing the link, expiry or deleting the account revokes it with no cookie-side state.
// The reset cookie grants access only to the password reset flow.
export const PASSWORD_RESET_COOKIE = "arrivo_password_reset";
// Only the reset API handles requests carrying this cookie.
export const PASSWORD_RESET_COOKIE_PATH = "/api/v1/password-reset";

export type PasswordResetContext =
  { status: "ready"; account: CredentialAuthorizationAccount } | { status: "unavailable" };

const UNAVAILABLE: PasswordResetContext = { status: "unavailable" };
const realClock: CredentialSecurityClock = () => new Date();

export const passwordResetLinkCookie = credentialLinkCookie(PASSWORD_RESET_COOKIE, PASSWORD_RESET_COOKIE_PATH);

interface ResolveOptions {
  headers: Headers;
  database?: CredentialAuthorizationDatabase;
  clock?: CredentialSecurityClock;
  /** Page views do not spend a budget; exchanges and submissions have separate budgets per link. */
  attempt?: "exchange" | "submit";
}

// Separate key from sign-in's `ip:` so spraying reset tokens cannot lock the same address out of signing in.
function ipTargets(headers: Headers): ThrottleTarget[] {
  const ip = clientIpFromHeaders(headers);
  return ip ? [{ key: `reset-ip:${ip}`, policy: getIpPolicy() }] : [];
}

/**
 * Resolves the reset link behind `token` for this request. Every failure (missing, malformed, wrong purpose,
 * expired, replaced, consumed, deleted, throttled) is the same `unavailable` result, so nothing hints at which
 * accounts exist. Never consumes or extends the link.
 */
export async function resolvePasswordResetContext(
  token: string | undefined,
  { headers, database = db, clock = realClock, attempt }: ResolveOptions
): Promise<PasswordResetContext> {
  if (!token) return UNAVAILABLE;

  const failureTargets = ipTargets(headers);
  if ((await checkThrottle(failureTargets, clock())).locked) return UNAVAILABLE;
  // Counted before validating, so parallel bad tokens can't all pass the check above; only an invalid token keeps it.
  if ((await reserveAttempt(failureTargets, clock())).locked) return UNAVAILABLE;

  const validated = await validateCredentialAuthorization(
    database,
    { token, purpose: CredentialAuthorizationPurpose.Reset },
    clock
  );
  if (!validated.ok && validated.reason === "invalid") return UNAVAILABLE;
  await refundAttempt(failureTargets, clock());
  if (!validated.ok) return UNAVAILABLE;

  if (attempt) {
    const digest = createHash("sha256").update(token).digest("hex");
    const target = { ...accountTarget("reset", digest), key: `reset-${attempt}:${digest}` };
    // Reserved, not checked then recorded, so parallel uses of one link can't exceed its budget.
    if ((await reserveAttempt([target], clock())).locked) return UNAVAILABLE;
  }
  return { status: "ready", account: validated.account };
}
