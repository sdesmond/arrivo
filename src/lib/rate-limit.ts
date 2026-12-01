import "server-only";

// Per-user request budgets for the routes and actions that spend the server's Mapbox/Unsplash quota or its CPU
// (avatar image decoding). Counts live in
// process memory (fixed windows), so each server instance enforces its own budget: enough to stop one signed-in
// account draining a shared API key, with no table to maintain. Real clock on purpose: the dev date picker must not
// move a window. `mapboxRouting` counts Mapbox Directions calls, not requests.

export interface RateLimitPolicy {
  max: number;
  windowMs: number;
}

export const RATE_LIMITS = {
  api: { max: 600, windowMs: 60_000 },
  // Typeahead fires on a 300ms debounce, so this leaves room for fast typists and several open forms.
  mapboxSearch: { max: 120, windowMs: 60_000 },
  mapboxStatic: { max: 120, windowMs: 60_000 },
  mapboxRouting: { max: 120, windowMs: 60_000 },
  unsplashSearch: { max: 30, windowMs: 60_000 },
  // Each upload decodes an image of up to 25 megapixels, so this stops a flood of decodes, not a few retries.
  avatarUpload: { max: 10, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitPolicy>;

export type RateLimitBucket = keyof typeof RATE_LIMITS;

export type RateLimitResult = { limited: false } | { limited: true; retryAfterSeconds: number };

interface WindowEntry {
  count: number;
  resetAt: number;
}

declare global {
  var __rateLimitWindows: Map<string, WindowEntry> | undefined;
}

const PRUNE_THRESHOLD = 2_000;

// Held on globalThis so hot reloads in dev keep one table (same pattern as the currency cache).
function getWindows(): Map<string, WindowEntry> {
  globalThis.__rateLimitWindows ??= new Map();
  return globalThis.__rateLimitWindows;
}

export function resetRateLimits(): void {
  globalThis.__rateLimitWindows = undefined;
}

function getRetryAfterSeconds(entry: WindowEntry, now: number): number {
  return Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
}

export function checkRateLimit(bucket: string, userId: string, policy: RateLimitPolicy): RateLimitResult {
  const windows = getWindows();
  const now = Date.now();

  if (windows.size > PRUNE_THRESHOLD) {
    for (const [key, entry] of windows) {
      if (entry.resetAt <= now) windows.delete(key);
    }
  }

  const key = `${bucket}:${userId}`;
  const existing = windows.get(key);
  if (!existing || existing.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + policy.windowMs });
    return { limited: false };
  }
  if (existing.count >= policy.max) {
    return { limited: true, retryAfterSeconds: getRetryAfterSeconds(existing, now) };
  }
  existing.count += 1;
  return { limited: false };
}

export class RateLimitError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super("Too many requests. Try again in a moment.");
    this.name = "RateLimitError";
  }
}

/** For server actions: throws `RateLimitError` once `userId` has spent the bucket's budget. */
export function assertWithinRateLimit(bucket: RateLimitBucket, userId: string): void {
  const result = checkRateLimit(bucket, userId, RATE_LIMITS[bucket]);
  if (result.limited) throw new RateLimitError(result.retryAfterSeconds);
}

/** Throws `RateLimitError` if the bucket's budget is already spent, without counting against it. */
export function assertRateLimitAvailable(bucket: RateLimitBucket, userId: string): void {
  const now = Date.now();
  const entry = getWindows().get(`${bucket}:${userId}`);
  if (entry && entry.resetAt > now && entry.count >= RATE_LIMITS[bucket].max) {
    throw new RateLimitError(getRetryAfterSeconds(entry, now));
  }
}

/** Spends one token if the bucket has one left; returns whether it was granted. */
export function spendRateLimitToken(bucket: RateLimitBucket, userId: string): boolean {
  return !checkRateLimit(bucket, userId, RATE_LIMITS[bucket]).limited;
}
