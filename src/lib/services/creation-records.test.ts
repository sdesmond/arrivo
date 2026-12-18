// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const now = new Date("2026-12-15T12:00:00.000Z");
vi.mock("@/lib/mock-date", () => ({ getNow: () => now }));

import { idempotencyKeys } from "@/db/schema";
import { IDEMPOTENCY_RETENTION_MS } from "@/lib/idempotency-retention";
import type { DbTransaction } from "@/lib/row-locks";
import {
  CREATION_RECORD_NAMESPACE,
  creationFingerprint,
  matchesRecordedCreation,
  recordCreation,
} from "./creation-records";

const tripId = "123E4567-E89B-12D3-A456-426614174000";
const key = `${CREATION_RECORD_NAMESPACE}trip:${tripId.toLowerCase()}`;

function fakeTransaction(rows: { result: unknown; createdAt: Date }[] = []) {
  const calls = { values: undefined as unknown, upsert: undefined as unknown, where: undefined as unknown };
  const transaction = {
    insert: (table: unknown) => {
      expect(table).toBe(idempotencyKeys);
      return {
        values: (values: unknown) => {
          calls.values = values;
          return {
            onConflictDoUpdate: async (upsert: unknown) => {
              calls.upsert = upsert;
            },
          };
        },
      };
    },
    select: () => ({
      from: () => ({
        where: (condition: unknown) => {
          calls.where = condition;
          return { limit: async () => rows };
        },
      }),
    }),
  };
  return { transaction: transaction as unknown as DbTransaction, calls };
}

beforeEach(() => vi.clearAllMocks());

it("fingerprints a body the same whatever its key order, and tells different bodies apart", () => {
  expect(creationFingerprint({ name: "Paris", tags: ["a"], id: "x" })).toBe(
    creationFingerprint({ id: "x", tags: ["a"], name: "Paris" })
  );
  expect(creationFingerprint({ name: "Paris" })).not.toBe(creationFingerprint({ name: "Rome" }));
  expect(creationFingerprint({ a: { b: 1, c: 2 } })).toBe(creationFingerprint({ a: { c: 2, b: 1 } }));
});

it("records the creation under a lowercased key with the body's fingerprint", async () => {
  const { transaction, calls } = fakeTransaction();
  await recordCreation(transaction, "user", "trip", tripId, { name: "Paris" });
  expect(calls.values).toEqual({
    key,
    userId: "user",
    result: { fingerprint: creationFingerprint({ name: "Paris" }) },
    createdAt: now,
  });
  expect(calls.upsert).toBeDefined();
});

it("answers undefined when no record exists, so the caller compares the live row", async () => {
  const { transaction } = fakeTransaction([]);
  await expect(
    matchesRecordedCreation(transaction, "user", "trip", tripId, { name: "Paris" })
  ).resolves.toBeUndefined();
});

it("only reads records newer than the retention window, so a record past 30 days is ignored", async () => {
  const { transaction, calls } = fakeTransaction([]);
  await matchesRecordedCreation(transaction, "user", "trip", tripId, { name: "Paris" });
  const query = new PgDialect().sqlToQuery(calls.where as SQL);
  expect(query.params).toContain("user");
  const cutoff = query.params.find((param) => typeof param === "string" && /^\d{4}-/.test(param)) as string;
  expect(new Date(cutoff).getTime()).toBe(now.getTime() - IDEMPOTENCY_RETENTION_MS);
});

it("answers undefined for a record without a fingerprint", async () => {
  const { transaction } = fakeTransaction([{ result: {}, createdAt: now }]);
  await expect(
    matchesRecordedCreation(transaction, "user", "trip", tripId, { name: "Paris" })
  ).resolves.toBeUndefined();
});

it("compares the retry against the recorded body, not the live row", async () => {
  const recorded = [{ result: { fingerprint: creationFingerprint({ name: "Paris" }) }, createdAt: now }];
  await expect(
    matchesRecordedCreation(fakeTransaction(recorded).transaction, "user", "trip", tripId, { name: "Paris" })
  ).resolves.toBe(true);
  await expect(
    matchesRecordedCreation(fakeTransaction(recorded).transaction, "user", "trip", tripId, { name: "Rome" })
  ).resolves.toBe(false);
});

it("records cover upload IDs in their own namespace", async () => {
  const { transaction, calls } = fakeTransaction();
  await recordCreation(transaction, "user", "trip-cover", tripId, { tripId });
  expect(calls.values).toMatchObject({ key: `created:trip-cover:${tripId.toLowerCase()}` });
});
