import { createHash } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { idempotencyKeys } from "@/db/schema";
import { IDEMPOTENCY_RETENTION_MS } from "@/lib/idempotency-retention";
import { getNow } from "@/lib/mock-date";
import type { DbTransaction } from "@/lib/row-locks";

/**
 * Prefix for rows that remember what a create request asked for. A retry sent after someone edited the row compares
 * against this, not the edited row, so it still returns the row instead of a 409. They share `idempotency_keys`, so
 * the retention sweep removes them with the same 30-day window.
 */
export const CREATION_RECORD_NAMESPACE = "created:";

export type CreationRecordResource = "trip" | "packing-list" | "trip-cover";

function recordKey(resource: CreationRecordResource, id: string): string {
  return `${CREATION_RECORD_NAMESPACE}${resource}:${id.toLowerCase()}`;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return `{${entries.map(([name, entry]) => `${JSON.stringify(name)}:${stableJson(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** A digest of the parsed request body that does not depend on key order. */
export function creationFingerprint(body: unknown): string {
  return createHash("sha256").update(stableJson(body)).digest("hex");
}

/** Call inside the creating transaction, so the record commits or rolls back with the row. */
export async function recordCreation(
  transaction: DbTransaction,
  userId: string,
  resource: CreationRecordResource,
  id: string,
  body: unknown
): Promise<void> {
  const now = getNow();
  const result = { fingerprint: creationFingerprint(body) };
  await transaction
    .insert(idempotencyKeys)
    .values({ key: recordKey(resource, id), userId, result, createdAt: now })
    .onConflictDoUpdate({ target: [idempotencyKeys.key, idempotencyKeys.userId], set: { result, createdAt: now } });
}

/**
 * Whether `body` is the request that created the row: `true` or `false` when this user's creation record is still
 * within the retention window, `undefined` when there is none (an older row, or one past 30 days), so the caller
 * falls back to comparing the live row.
 */
export async function matchesRecordedCreation(
  transaction: DbTransaction,
  userId: string,
  resource: CreationRecordResource,
  id: string,
  body: unknown
): Promise<boolean | undefined> {
  const cutoff = new Date(getNow().getTime() - IDEMPOTENCY_RETENTION_MS);
  const [row] = await transaction
    .select({ result: idempotencyKeys.result })
    .from(idempotencyKeys)
    .where(
      and(
        eq(idempotencyKeys.key, recordKey(resource, id)),
        eq(idempotencyKeys.userId, userId),
        gt(idempotencyKeys.createdAt, cutoff)
      )
    )
    .limit(1);
  const fingerprint = (row?.result as { fingerprint?: unknown } | undefined)?.fingerprint;
  if (typeof fingerprint !== "string") return undefined;
  return fingerprint === creationFingerprint(body);
}
