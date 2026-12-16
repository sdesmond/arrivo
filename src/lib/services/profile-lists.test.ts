import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { userLoyaltyNumbers, userWishlistDestinations } from "@/db/schema";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  idempotent: vi.fn(),
  lockIds: vi.fn(),
  lockUser: vi.fn(),
  revalidate: vi.fn(),
  insert: vi.fn(),
  values: vi.fn(),
  deleteReturning: vi.fn(),
  recordDeletions: vi.fn(),
  refuseRecentlyDeleted: vi.fn(),
}));
vi.mock("@/db", () => ({ db: { transaction: mocks.transaction } }));
vi.mock("@/lib/api/idempotency", () => ({ withIdempotency: mocks.idempotent }));
vi.mock("@/lib/request-deadline", () => ({
  guardTransactionDeadline: (_transaction: unknown, work: () => Promise<unknown>) => work(),
}));
vi.mock("@/lib/row-locks", () => ({ lockUserForUpdate: mocks.lockUser }));
vi.mock("./client-ids", () => ({ lockClientIds: mocks.lockIds }));
vi.mock("./deletion-records", () => ({
  recordDeletions: mocks.recordDeletions,
  refuseRecentlyDeleted: mocks.refuseRecentlyDeleted,
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));

import { MAX_LOYALTY_NUMBERS, MAX_WISHLIST_DESTINATIONS } from "@/lib/validation-limits";
import { ConflictError } from "./conflict-error";
import { ValidationFailedError } from "./validation-failed-error";
import { TripNotFoundError } from "./trip-access";
import {
  addLoyaltyNumber,
  addWishlistDestination,
  deleteLoyaltyNumber,
  deleteWishlistDestination,
} from "./profile-lists";

const id = "123e4567-e89b-12d3-a456-426614174000";
const actor = { userId: "user" };
const loyaltyRow = { id, userId: "user", programName: "Sky", memberNumber: "42", position: 3 };
const wishlistRow = { id, userId: "user", name: "Kyoto", position: 3 };
const loyaltyBody = { id, programName: " Sky ", memberNumber: "42" };
const wishlistBody = { id, name: " Kyoto " };
const replay = { key: "retry", method: "POST", path: "/api/v1/me/x" };

let selectResults: unknown[][];
let replayed: boolean;
let order: string[];
let deleteWheres: SQL[];

beforeEach(() => {
  vi.clearAllMocks();
  selectResults = [];
  replayed = false;
  order = [];
  deleteWheres = [];
  mocks.lockIds.mockImplementation(async () => void order.push("client"));
  mocks.lockUser.mockImplementation(async () => void order.push("user"));
  const transaction = {
    select: () => ({ from: () => ({ where: async () => selectResults.shift() ?? [] }) }),
    insert: mocks.insert,
    delete: () => ({
      where: (condition: SQL) => {
        deleteWheres.push(condition);
        return { returning: mocks.deleteReturning };
      },
    }),
  };
  mocks.deleteReturning.mockResolvedValue([]);
  mocks.insert.mockReturnValue({ values: mocks.values });
  mocks.transaction.mockImplementation(async (work: (tx: unknown) => unknown) => work(transaction));
  mocks.idempotent.mockImplementation(
    async (
      _tx: unknown,
      _input: unknown,
      steps: {
        authorize: () => Promise<void>;
        mutate: () => Promise<unknown>;
        validateReplay: (r: unknown) => Promise<void>;
      }
    ) => {
      await steps.authorize();
      if (replayed) {
        const stored = { id };
        await steps.validateReplay(stored);
        return { value: stored, replayed: true };
      }
      return { value: await steps.mutate(), replayed: false };
    }
  );
});

describe.each([
  {
    label: "loyalty number",
    cap: MAX_LOYALTY_NUMBERS,
    resource: "loyalty-number",
    table: userLoyaltyNumbers,
    add: addLoyaltyNumber,
    remove: deleteLoyaltyNumber,
    body: loyaltyBody,
    differing: { id, programName: "Sky", memberNumber: "43" },
    row: loyaltyRow,
    expected: { id, programName: "Sky", memberNumber: "42", position: 3 },
    inserted: { id, userId: "user", programName: "Sky", memberNumber: "42", position: 4 },
  },
  {
    label: "wishlist destination",
    cap: MAX_WISHLIST_DESTINATIONS,
    resource: "wishlist-destination",
    table: userWishlistDestinations,
    add: addWishlistDestination,
    remove: deleteWishlistDestination,
    body: wishlistBody,
    differing: { id, name: "Lisbon" },
    row: wishlistRow,
    expected: { id, name: "Kyoto", position: 3 },
    inserted: { id, userId: "user", name: "Kyoto", position: 4 },
  },
])("$label", ({ cap, resource, table, add, remove, body, differing, row, expected, inserted }) => {
  it("inserts a trimmed row last under the client-id lock, then the user lock", async () => {
    selectResults = [[], [], [{ count: 1, nextPosition: 4 }]];
    mocks.values.mockReturnValue({ returning: async () => [row] });
    await expect(add(actor, body, replay)).resolves.toEqual(expected);
    expect(mocks.lockIds).toHaveBeenCalledWith(expect.anything(), [`${resource}:${id}`]);
    expect(order).toEqual(["client", "user"]);
    expect(mocks.insert).toHaveBeenCalledWith(table);
    expect(mocks.values).toHaveBeenCalledWith(inserted);
    expect(mocks.refuseRecentlyDeleted).toHaveBeenCalledWith(expect.anything(), resource, id);
    expect(mocks.revalidate).toHaveBeenCalledWith("/profile");
  });

  it("refuses a new row at the per-user cap with a limit message and writes nothing", async () => {
    selectResults = [[], [], [{ count: cap, nextPosition: cap }]];
    await expect(add(actor, body)).rejects.toMatchObject({ message: expect.stringContaining(String(cap)) });
    selectResults = [[], [], [{ count: cap, nextPosition: cap }]];
    await expect(add(actor, body)).rejects.toBeInstanceOf(ValidationFailedError);
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("still answers a retry of an existing row when the list is at the cap", async () => {
    selectResults = [[{ userId: "user" }], [row]];
    await expect(add(actor, body)).resolves.toEqual(expected);
  });

  it("returns the existing row without writing or revalidating on a retry of the same content", async () => {
    selectResults = [[{ userId: "user" }], [row]];
    await expect(add(actor, body)).resolves.toEqual(expected);
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("conflicts when the id holds different content", async () => {
    selectResults = [[{ userId: "user" }], [row]];
    await expect(add(actor, differing)).rejects.toBeInstanceOf(ConflictError);
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("is not found when the id belongs to another user", async () => {
    selectResults = [[{ userId: "someone-else" }]];
    await expect(add(actor, body)).rejects.toBeInstanceOf(TripNotFoundError);
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("conflicts when the id was deleted recently and writes nothing", async () => {
    selectResults = [[], []];
    mocks.refuseRecentlyDeleted.mockRejectedValueOnce(new ConflictError("deleted"));
    await expect(add(actor, body)).rejects.toBeInstanceOf(ConflictError);
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it.each([
    ["a malformed id", { id: "nope" }],
    ["blank values", { blank: true }],
    ["over-limit values", { long: true }],
  ])("rejects %s before touching the database", async (_label, change) => {
    const blank = "blank" in change;
    const long = "long" in change;
    const text = blank ? "  " : "x".repeat(101);
    const input = {
      ...body,
      ...("id" in change ? change : {}),
      ...(blank || long ? ("name" in body ? { name: text } : { programName: text, memberNumber: text }) : {}),
    };
    await expect(add(actor, input)).rejects.toThrow();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("answers a keyed replay from the stored row without revalidating", async () => {
    replayed = true;
    selectResults = [[{ userId: "user" }], [row]];
    await expect(add(actor, body, replay)).resolves.toEqual({ id });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("conflicts on a keyed replay whose row is gone or changed", async () => {
    replayed = true;
    selectResults = [[], []];
    await expect(add(actor, body, replay)).rejects.toBeInstanceOf(ConflictError);
    selectResults = [[], [{ ...row, programName: "Other", name: "Other" }]];
    await expect(add(actor, body, replay)).rejects.toBeInstanceOf(ConflictError);
  });

  it("deletes an owned row, records it in the same transaction and revalidates", async () => {
    mocks.deleteReturning.mockResolvedValue([{ id }]);
    await expect(remove(actor, id.toUpperCase())).resolves.toBeNull();
    expect(mocks.lockIds).toHaveBeenCalledWith(expect.anything(), [`${resource}:${id}`]);
    expect(mocks.recordDeletions).toHaveBeenCalledWith(expect.anything(), resource, [id], "user");
    expect(mocks.revalidate).toHaveBeenCalledWith("/profile");
    const query = new PgDialect().sqlToQuery(deleteWheres[0]);
    expect(query.sql).toMatch(/"id" = \$1 and .*"user_id" = \$2/);
    expect(query.params).toEqual([id, "user"]);
  });

  it("answers 204 and records nothing for an absent or foreign id", async () => {
    await expect(remove(actor, id)).resolves.toBeNull();
    expect(mocks.recordDeletions).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("rejects a malformed id on delete", async () => {
    await expect(remove(actor, "nope")).rejects.toThrow();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
