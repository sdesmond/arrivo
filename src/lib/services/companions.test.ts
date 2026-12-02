import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { idempotencyKeys, userCompanions } from "@/db/schema";
import { decryptOptionalField, encryptOptionalField } from "@/lib/field-encryption";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  lockIds: vi.fn(),
  lockUser: vi.fn(),
  execute: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/db", () => ({ db: { transaction: mocks.transaction } }));
vi.mock("@/lib/queries", () => ({ getUserById: vi.fn() }));
vi.mock("@/lib/activity", () => ({ recordActivity: vi.fn() }));
vi.mock("./client-ids", () => ({ lockClientIds: mocks.lockIds }));
vi.mock("@/lib/server-action-locks", () => ({ lockUserForUpdate: mocks.lockUser }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));

import { addCompanion, deleteCompanion, updateCompanion } from "./companions";
import { ConflictError } from "./conflict-error";
import { TripNotFoundError } from "./trip-access";
import { ValidationFailedError } from "./validation-failed-error";

const id = "123e4567-e89b-12d3-a456-426614174000";
const actor = { userId: "user" };
const row = {
  id,
  userId: actor.userId,
  name: "Alex",
  age: 0,
  passportNumber: null,
  passportExpiry: null,
  passportNationality: "Canadian",
  knownTravelerNumber: null,
  username: null,
  position: 3,
};
const replay = { key: "retry", method: "POST", path: "/api/v1/me/companions" };
const dialect = new PgDialect();
let selected: unknown[][];
let transaction: unknown;
let records: Record<string, unknown>[];
let steps: string[];

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("DATA_ENCRYPTION_KEY", Buffer.alloc(32, 1).toString("base64"));
  selected = [];
  records = [];
  steps = [];
  mocks.execute.mockImplementation(async (query: SQL) => {
    if (dialect.sqlToQuery(query).sql.includes("pg_advisory_xact_lock")) steps.push("idempotency");
  });
  mocks.lockIds.mockImplementation(async () => void steps.push("client"));
  mocks.lockUser.mockImplementation(async () => void steps.push("user"));
  mocks.remove.mockReturnValue({ returning: async () => [] });
  transaction = {
    execute: mocks.execute,
    select: () => ({
      from: () => ({
        where: () => {
          const rows = selected.shift() ?? [];
          return Object.assign(Promise.resolve(rows), { limit: async () => rows, for: async () => rows });
        },
      }),
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        mocks.insert(table, values);
        return {
          onConflictDoUpdate: async () => {
            records.push(values);
          },
        };
      },
    }),
    update: () => ({ set: (patch: unknown) => ({ where: (condition: SQL) => mocks.update(patch, condition) }) }),
    delete: () => ({ where: mocks.remove }),
  };
  mocks.transaction.mockImplementation(async (work: (tx: unknown) => unknown) => work(transaction));
});
afterEach(() => vi.unstubAllEnvs());

it("takes replay, client ID and user locks in order, appends and stores only the ID in the response", async () => {
  selected = [[], [], [], [{ count: 19, nextPosition: 31 }]];
  await expect(
    addCompanion(actor, { id, name: " Alex ", age: 0, passportNumber: "P1", knownTravelerNumber: "K1" }, replay)
  ).resolves.toEqual({ id });
  expect(steps).toEqual(["idempotency", "client", "user"]);
  expect(mocks.lockIds).toHaveBeenCalledWith(transaction, [`companion:${id}`]);
  expect(mocks.insert).toHaveBeenCalledWith(
    userCompanions,
    expect.objectContaining({
      id,
      userId: actor.userId,
      name: "Alex",
      age: 0,
      position: 31,
    })
  );
  const inserted = mocks.insert.mock.calls[0][1];
  expect(inserted.passportNumber).toMatch(/^enc:v1:/);
  expect(decryptOptionalField(inserted.passportNumber)).toBe("P1");
  expect(decryptOptionalField(inserted.knownTravelerNumber)).toBe("K1");
  expect(records).toEqual([expect.objectContaining({ result: expect.objectContaining({ response: { id } }) })]);
  expect(JSON.stringify(records)).not.toMatch(/P1|K1/);
  expect(mocks.revalidate).toHaveBeenCalledWith("/profile");
});

it("retries the decrypted, normalized content without even checking the cap", async () => {
  selected = [[{ ...row, passportNumber: encryptOptionalField("P1") }]];
  await expect(
    addCompanion(actor, { id, name: "  Alex ", age: 0, passportNationality: "Canadian", passportNumber: " P1 " })
  ).resolves.toEqual({ id });
  expect(mocks.insert).not.toHaveBeenCalled();
  expect(mocks.revalidate).not.toHaveBeenCalled();
});

it("conflicts when the stored encrypted document differs and the retry omits it", async () => {
  selected = [[{ ...row, passportNumber: encryptOptionalField("P1") }]];
  vi.stubEnv("DATA_ENCRYPTION_KEY", "");
  await expect(
    addCompanion(actor, { id, name: "Alex", age: 0, passportNationality: "Canadian" })
  ).rejects.toBeInstanceOf(ConflictError);
});

it("rejects new companions at the cap, reused content, tombstones and foreign IDs", async () => {
  selected = [[], [], [{ count: 20, nextPosition: 20 }]];
  await expect(addCompanion(actor, { id, name: "Alex" })).rejects.toBeInstanceOf(ValidationFailedError);
  selected = [[row]];
  await expect(addCompanion(actor, { id, name: "Sam" })).rejects.toBeInstanceOf(ConflictError);
  selected = [[], [{ key: `deleted:companion:${id}` }]];
  await expect(addCompanion(actor, { id, name: "Alex" })).rejects.toBeInstanceOf(ConflictError);
  selected = [[{ ...row, userId: "other" }]];
  await expect(addCompanion(actor, { id, name: "Alex" }, replay)).rejects.toBeInstanceOf(TripNotFoundError);
  expect(mocks.insert).not.toHaveBeenCalled();
});

it("rejects keyed create replay if the original row is gone or changed", async () => {
  selected = [[], [], [], [{ count: 0, nextPosition: 0 }]];
  const body = { id, name: "Alex" };
  await addCompanion(actor, body, replay);
  for (const rows of [[], [{ ...row, name: "Changed" }]]) {
    selected = [rows, [{ result: records[0].result }]];
    await expect(addCompanion(actor, body, replay)).rejects.toBeInstanceOf(ConflictError);
  }
});

it("clears explicit nulls without a key and leaves omitted fields untouched", async () => {
  vi.stubEnv("DATA_ENCRYPTION_KEY", "");
  selected = [[row]];
  await expect(updateCompanion(actor, id, { age: null, passportNumber: null })).resolves.toEqual({ id });
  expect(mocks.update).toHaveBeenCalledWith({ age: null, passportNumber: null }, expect.anything());
  selected = [[row]];
  await expect(updateCompanion(actor, id, { knownTravelerNumber: "K1" })).rejects.toMatchObject({
    fields: { knownTravelerNumber: expect.any(Array) },
  });
  selected = [[], [], [{ count: 0, nextPosition: 0 }]];
  await expect(
    addCompanion(actor, { id, name: "Alex", passportNumber: "P1", knownTravelerNumber: "K1" })
  ).rejects.toMatchObject({
    fields: { passportNumber: expect.any(Array), knownTravelerNumber: expect.any(Array) },
  });
  expect(mocks.update).toHaveBeenCalledTimes(1);
  expect(mocks.insert).not.toHaveBeenCalled();
});

it("checks deleted IDs and the cap before checking encryption on a new insert", async () => {
  vi.stubEnv("DATA_ENCRYPTION_KEY", "");
  const body = { id, name: "Alex", passportNumber: "P1" };
  selected = [[], [{ key: `deleted:companion:${id}` }]];
  await expect(addCompanion(actor, body)).rejects.toBeInstanceOf(ConflictError);
  selected = [[], [], [{ count: 20, nextPosition: 20 }]];
  await expect(addCompanion(actor, body)).rejects.toThrow("Companion limit reached (20 maximum).");
  expect(mocks.insert).not.toHaveBeenCalled();
});

it("replays a keyed create against the matching owned row without writing again", async () => {
  const body = { id, name: "Alex", age: 0, passportNationality: "Canadian", passportNumber: "P1" };
  selected = [[], [], [], [{ count: 0, nextPosition: 0 }]];
  await addCompanion(actor, body, replay);
  selected = [[{ ...row, passportNumber: encryptOptionalField("P1") }], [{ result: records[0].result }]];
  await expect(addCompanion(actor, body, replay)).resolves.toEqual({ id });
  expect(mocks.insert).toHaveBeenCalledTimes(2);
  expect(mocks.revalidate).toHaveBeenCalledTimes(1);
});

it("replays a keyed delete without deleting again or recording another tombstone", async () => {
  const deleteReplay = { ...replay, method: "DELETE", path: `${replay.path}/${id}` };
  mocks.remove.mockReturnValueOnce({ returning: async () => [{ id }] });
  await expect(deleteCompanion(actor, id, {}, deleteReplay)).resolves.toBeNull();
  const stored = records.find(({ key }) => key === "api:v1:retry");
  expect(stored?.result).toMatchObject({ response: null });
  selected = [[{ result: stored?.result }]];
  await expect(deleteCompanion(actor, id, {}, deleteReplay)).resolves.toBeNull();
  expect(mocks.remove).toHaveBeenCalledTimes(1);
  expect(mocks.insert).toHaveBeenCalledTimes(2);
  expect(mocks.revalidate).toHaveBeenCalledTimes(1);
});

it("checks ownership for empty PATCH and rechecks it on keyed replay", async () => {
  const patchReplay = { ...replay, method: "PATCH", path: `${replay.path}/${id}` };
  selected = [[row], []];
  await expect(updateCompanion(actor, id, {}, patchReplay)).resolves.toEqual({ id });
  expect(mocks.update).not.toHaveBeenCalled();
  expect(mocks.revalidate).not.toHaveBeenCalled();
  for (const rows of [[], [{ ...row, userId: "other" }]]) {
    selected = [rows, [{ result: records[0].result }]];
    await expect(updateCompanion(actor, id, {}, patchReplay)).rejects.toBeInstanceOf(TripNotFoundError);
  }
  selected = [[row], [{ result: records[0].result }]];
  await expect(updateCompanion(actor, id, {}, patchReplay)).resolves.toEqual({ id });
});

it("updates encrypted fields and stores only the ID for keyed PATCH replay", async () => {
  const patchReplay = { ...replay, method: "PATCH", path: `${replay.path}/${id}` };
  selected = [[row], []];
  await expect(updateCompanion(actor, id, { passportNumber: "P1" }, patchReplay)).resolves.toEqual({ id });
  expect(decryptOptionalField(mocks.update.mock.calls[0][0].passportNumber)).toBe("P1");
  expect(records).toEqual([expect.objectContaining({ result: expect.objectContaining({ response: { id } }) })]);
});

it("writes a tombstone inside the deleting transaction only for an owned row", async () => {
  await expect(deleteCompanion(actor, id)).resolves.toBeNull();
  expect(mocks.insert).not.toHaveBeenCalled();
  expect(mocks.revalidate).not.toHaveBeenCalled();
  expect(dialect.sqlToQuery(mocks.remove.mock.calls[0][0]).params).toEqual([id, actor.userId]);
  mocks.remove.mockReturnValueOnce({ returning: async () => [{ id }] });
  await expect(deleteCompanion(actor, id)).resolves.toBeNull();
  expect(mocks.insert).toHaveBeenCalledWith(idempotencyKeys, [
    expect.objectContaining({ key: `deleted:companion:${id}`, userId: actor.userId, result: {} }),
  ]);
  expect(mocks.revalidate).toHaveBeenCalledWith("/profile");
});
