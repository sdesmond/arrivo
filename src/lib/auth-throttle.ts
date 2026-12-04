import "server-only";
import { and, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { authThrottle } from "@/db/schema";
import type { DbTransaction } from "@/lib/server-action-locks";
import { normalizeUsername } from "@/lib/username";

// Failed-attempt limits for sign-in, password change and two-factor codes, kept in Postgres so they survive
// restarts. Times use the real clock (`new Date()`), not getNow(): the dev date picker must not move a lockout.

export interface ThrottlePolicy {
  maxFailures: number;
  windowMs: number;
  baseLockMs: number;
  maxLockMs: number;
}

export interface ThrottleTarget {
  key: string;
  policy: ThrottlePolicy;
}

export type ThrottleRow = typeof authThrottle.$inferSelect;
export type ThrottleStatus = { locked: false } | { locked: true; retryAfterSeconds: number };

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const STALE_ROW_MS = 24 * HOUR_MS;

// Per account (username, password change, two-factor) and per trusted browser: each repeat lockout doubles, up to
// an hour, so someone who knows a username can't keep its owner locked out for long. A browser the owner has
// signed in from before is limited by its own key instead (see authorize-credentials.ts).
export const ACCOUNT_POLICY: ThrottlePolicy = {
  maxFailures: 5,
  windowMs: 15 * MINUTE_MS,
  baseLockMs: 15 * MINUTE_MS,
  maxLockMs: HOUR_MS,
};

// Per IP: looser, since many people can share one address; stops one client spraying many accounts.
export const IP_POLICY: ThrottlePolicy = {
  maxFailures: 30,
  windowMs: 15 * MINUTE_MS,
  baseLockMs: 15 * MINUTE_MS,
  maxLockMs: HOUR_MS,
};

function positiveIntFromEnv(name: string): number | undefined {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

export function getAccountPolicy(): ThrottlePolicy {
  return { ...ACCOUNT_POLICY, maxFailures: positiveIntFromEnv("AUTH_MAX_FAILURES") ?? ACCOUNT_POLICY.maxFailures };
}

export function getIpPolicy(): ThrottlePolicy {
  return { ...IP_POLICY, maxFailures: positiveIntFromEnv("AUTH_IP_MAX_FAILURES") ?? IP_POLICY.maxFailures };
}

// Keyed by the typed username, not the user id, so unknown usernames lock too and nothing reveals which exist.
export function signInTargets(username: string, ip: string | undefined): ThrottleTarget[] {
  const targets = [{ key: `username:${normalizeUsername(username)}`, policy: getAccountPolicy() }];
  if (ip) targets.push({ key: `ip:${ip}`, policy: getIpPolicy() });
  return targets;
}

// A setup link is a valid credential for its holder, so its budget counts successful exchanges (not failures) and
// is wider than the sign-in budget: a person reopening their own link on a few devices must not lock themselves out.
export const SETUP_MAX_ATTEMPTS = 10;

export function accountTarget(
  kind: "pwchange" | "mfa" | "device" | "setup" | "reset" | "delete",
  id: string
): ThrottleTarget {
  const policy = getAccountPolicy();
  return {
    key: `${kind}:${id}`,
    policy: kind === "setup" || kind === "reset" ? { ...policy, maxFailures: SETUP_MAX_ATTEMPTS } : policy,
  };
}

// The standalone server has no socket address to offer, so this relies on the reverse proxy's headers (the
// image already sets AUTH_TRUST_HOST). The last X-Forwarded-For entry is the one the nearest proxy appended;
// earlier entries come from the client and can be anything. Without a proxy the per-IP limit is skipped.
export function clientIpFromHeaders(headers: Headers): string | undefined {
  const forwarded = headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || undefined;
}

export function lockoutMessage(retryAfterSeconds: number | undefined): string {
  if (retryAfterSeconds === undefined) return "Too many attempts. Try again later.";
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

export function applyFailure(row: ThrottleRow, now: Date, policy: ThrottlePolicy): ThrottleRow {
  const windowExpired = now.getTime() - row.windowStart.getTime() > policy.windowMs;
  const failures = windowExpired ? 1 : row.failures + 1;
  const windowStart = windowExpired ? now : row.windowStart;

  if (failures < policy.maxFailures) {
    return { ...row, failures, windowStart, lockedUntil: null, updatedAt: now };
  }

  const lockMs = Math.min(policy.baseLockMs * 2 ** row.lockCount, policy.maxLockMs);
  return {
    ...row,
    failures: 0,
    windowStart: now,
    lockedUntil: new Date(now.getTime() + lockMs),
    lockCount: row.lockCount + 1,
    updatedAt: now,
  };
}

export async function checkThrottle(targets: ThrottleTarget[], now = new Date()): Promise<ThrottleStatus> {
  if (targets.length === 0) return { locked: false };

  const rows = await db
    .select({ lockedUntil: authThrottle.lockedUntil })
    .from(authThrottle)
    .where(
      inArray(
        authThrottle.key,
        targets.map((target) => target.key)
      )
    );

  const latestLock = Math.max(0, ...rows.map((throttleRow) => throttleRow.lockedUntil?.getTime() ?? 0));
  if (latestLock <= now.getTime()) return { locked: false };
  return { locked: true, retryAfterSeconds: Math.ceil((latestLock - now.getTime()) / 1000) };
}

/**
 * Counts one attempt before its credential is checked, so concurrent attempts are counted before any verifies; the
 * caller clears the count on success. Each key is locked for update first, which serializes attempts for one key, and
 * a key that is locked is refused without counting. Pass the caller's transaction as `executor` when one is open, so
 * the reservation takes no second connection (parallel requests would starve the pool) and shares its lock order. The attempt that exhausts the budget sets the lock but is still
 * let through, as a wrong final guess would have been.
 */
export async function reserveAttempt(
  targets: ThrottleTarget[],
  now = new Date(),
  executor?: DbTransaction
): Promise<ThrottleStatus> {
  if (targets.length === 0) return { locked: false };

  const reserve = async (transaction: DbTransaction): Promise<ThrottleStatus> => {
    const rows: ThrottleRow[] = [];
    for (const target of targets) {
      await transaction
        .insert(authThrottle)
        .values({ key: target.key, failures: 0, windowStart: now, updatedAt: now })
        .onConflictDoNothing();
      const [current] = await transaction
        .select()
        .from(authThrottle)
        .where(eq(authThrottle.key, target.key))
        .for("update");
      rows.push(current);
    }

    const latestLock = Math.max(0, ...rows.map((current) => current.lockedUntil?.getTime() ?? 0));
    if (latestLock > now.getTime())
      return { locked: true, retryAfterSeconds: Math.ceil((latestLock - now.getTime()) / 1000) };

    for (const [index, target] of targets.entries()) {
      const { key, ...next } = applyFailure(rows[index], now, target.policy);
      await transaction.update(authThrottle).set(next).where(eq(authThrottle.key, key));
    }
    await purgeStaleRows(transaction, now);
    return { locked: false };
  };
  return executor ? reserve(executor) : db.transaction(reserve);
}

/**
 * Gives back an attempt `reserveAttempt` counted, for a budget that only failures should spend (sign-in's username and
 * IP keys, a link flow's IP key) once the attempt turned out to succeed. A lock the reservation set stays: undoing it
 * would need the row's state from before, and keeping it only fails safe.
 */
export async function refundAttempt(
  targets: ThrottleTarget[],
  now = new Date(),
  executor?: DbTransaction
): Promise<void> {
  if (targets.length === 0) return;

  const refund = async (transaction: DbTransaction): Promise<void> => {
    for (const target of targets) {
      const [current] = await transaction
        .select()
        .from(authThrottle)
        .where(eq(authThrottle.key, target.key))
        .for("update");
      if (!current || current.failures === 0) continue;
      if (current.lockedUntil && current.lockedUntil.getTime() > now.getTime()) continue;
      await transaction
        .update(authThrottle)
        .set({ failures: current.failures - 1, updatedAt: now })
        .where(eq(authThrottle.key, target.key));
    }
  };
  return executor ? refund(executor) : db.transaction(refund);
}

async function purgeStaleRows(transaction: DbTransaction, now: Date): Promise<void> {
  await transaction
    .delete(authThrottle)
    .where(
      and(
        lt(authThrottle.updatedAt, new Date(now.getTime() - STALE_ROW_MS)),
        or(isNull(authThrottle.lockedUntil), lt(authThrottle.lockedUntil, now))
      )
    );
}

// Call with account targets only: clearing the IP key on one good sign-in would let a client with a single
// valid account reset its budget for guessing at others.
export async function clearFailures(targets: ThrottleTarget[]): Promise<void> {
  if (targets.length === 0) return;
  await db.delete(authThrottle).where(
    inArray(
      authThrottle.key,
      targets.map((target) => target.key)
    )
  );
}
