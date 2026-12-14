import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { userLoyaltyNumbers, userWishlistDestinations } from "@/db/schema";
import type { Actor, IdempotentRequest, LoyaltyNumber, WishlistDestination } from "@/data/types";
import {
  addLoyaltyNumber as addLoyaltyContract,
  addWishlistDestination as addWishlistContract,
  deleteLoyaltyNumber as deleteLoyaltyContract,
  deleteWishlistDestination as deleteWishlistContract,
} from "@/lib/api/contract/profile";
import { withIdempotency } from "@/lib/api/idempotency";
import { dbLoyaltyToType, dbWishlistToType } from "@/lib/db-mappers";
import { guardTransactionDeadline } from "@/lib/request-deadline";
import { lockUserForUpdate } from "@/lib/row-locks";
import { MAX_LOYALTY_NUMBERS, MAX_WISHLIST_DESTINATIONS } from "@/lib/validation-limits";
import { lockClientIds } from "./client-ids";
import { ConflictError } from "./conflict-error";
import { recordDeletions, refuseRecentlyDeleted } from "./deletion-records";
import { TripNotFoundError } from "./trip-access";
import { ValidationFailedError } from "./validation-failed-error";

const LOYALTY_REUSED = "This ID was already used for a different loyalty number.";
const WISHLIST_REUSED = "This ID was already used for a different destination.";
const REPLAY_GONE = "This item was changed or removed since the original request.";

/**
 * Adds a loyalty number under the client id, last in the list. A retry of the same id and content returns the stored
 * row without writing; the stored row must still exist for a keyed replay to be answered.
 */
export async function addLoyaltyNumber(
  actor: Actor,
  input: unknown,
  replay?: IdempotentRequest
): Promise<LoyaltyNumber> {
  const body = addLoyaltyContract.body.parse(input);
  const same = (row: { programName: string; memberNumber: string }) =>
    row.programName === body.programName && row.memberNumber === body.memberNumber;
  let created = false;
  const { value, replayed } = await db.transaction((transaction) =>
    guardTransactionDeadline(transaction, () =>
      withIdempotency<LoyaltyNumber>(
        transaction,
        { actor, request: replay, payload: body },
        {
          authorize: async () => {
            await lockClientIds(transaction, [`loyalty-number:${body.id}`]);
            await lockUserForUpdate(transaction, actor.userId);
            const [existing] = await transaction
              .select({ userId: userLoyaltyNumbers.userId })
              .from(userLoyaltyNumbers)
              .where(eq(userLoyaltyNumbers.id, body.id));
            if (existing && existing.userId !== actor.userId) throw new TripNotFoundError();
          },
          validateReplay: async (result) => {
            const [row] = await transaction
              .select()
              .from(userLoyaltyNumbers)
              .where(and(eq(userLoyaltyNumbers.id, body.id), eq(userLoyaltyNumbers.userId, actor.userId)));
            if (!row || row.id !== result.id || !same(row)) throw new ConflictError(REPLAY_GONE);
          },
          mutate: async () => {
            created = false;
            const [existing] = await transaction
              .select()
              .from(userLoyaltyNumbers)
              .where(eq(userLoyaltyNumbers.id, body.id));
            if (existing) {
              if (!same(existing)) throw new ConflictError(LOYALTY_REUSED);
              return dbLoyaltyToType(existing);
            }
            await refuseRecentlyDeleted(transaction, "loyalty-number", body.id);
            const [{ count, nextPosition }] = await transaction
              .select({
                count: sql<number>`count(*)::int`,
                nextPosition: sql<number>`coalesce(max(${userLoyaltyNumbers.position}), -1) + 1`,
              })
              .from(userLoyaltyNumbers)
              .where(eq(userLoyaltyNumbers.userId, actor.userId));
            if (count >= MAX_LOYALTY_NUMBERS)
              throw new ValidationFailedError(`Loyalty number limit reached (${MAX_LOYALTY_NUMBERS} maximum).`);
            const [row] = await transaction
              .insert(userLoyaltyNumbers)
              .values({
                id: body.id,
                userId: actor.userId,
                programName: body.programName,
                memberNumber: body.memberNumber,
                position: nextPosition,
              })
              .returning();
            created = true;
            return dbLoyaltyToType(row);
          },
        }
      )
    )
  );
  if (created && !replayed) revalidatePath("/profile");
  return value;
}

/** Removes the actor's own loyalty number. An absent or foreign id is a quiet success that records nothing. */
export async function deleteLoyaltyNumber(
  actor: Actor,
  id: string,
  input: unknown = {},
  replay?: IdempotentRequest
): Promise<null> {
  id = deleteLoyaltyContract.params.parse({ id }).id;
  const body = deleteLoyaltyContract.body.parse(input);
  let removed = false;
  const { replayed } = await db.transaction((transaction) =>
    guardTransactionDeadline(transaction, () =>
      withIdempotency<null>(
        transaction,
        { actor, request: replay, payload: body },
        {
          authorize: async () => {
            await lockClientIds(transaction, [`loyalty-number:${id}`]);
          },
          mutate: async () => {
            removed = false;
            const rows = await transaction
              .delete(userLoyaltyNumbers)
              .where(and(eq(userLoyaltyNumbers.id, id), eq(userLoyaltyNumbers.userId, actor.userId)))
              .returning({ id: userLoyaltyNumbers.id });
            if (rows.length > 0) {
              await recordDeletions(transaction, "loyalty-number", [id], actor.userId);
              removed = true;
            }
            return null;
          },
        }
      )
    )
  );
  if (removed && !replayed) revalidatePath("/profile");
  return null;
}

/**
 * Adds a wishlist destination under the client id, last in the list. A retry of the same id and content returns the
 * stored row without writing; the stored row must still exist for a keyed replay to be answered.
 */
export async function addWishlistDestination(
  actor: Actor,
  input: unknown,
  replay?: IdempotentRequest
): Promise<WishlistDestination> {
  const body = addWishlistContract.body.parse(input);
  let created = false;
  const { value, replayed } = await db.transaction((transaction) =>
    guardTransactionDeadline(transaction, () =>
      withIdempotency<WishlistDestination>(
        transaction,
        { actor, request: replay, payload: body },
        {
          authorize: async () => {
            await lockClientIds(transaction, [`wishlist-destination:${body.id}`]);
            await lockUserForUpdate(transaction, actor.userId);
            const [existing] = await transaction
              .select({ userId: userWishlistDestinations.userId })
              .from(userWishlistDestinations)
              .where(eq(userWishlistDestinations.id, body.id));
            if (existing && existing.userId !== actor.userId) throw new TripNotFoundError();
          },
          validateReplay: async (result) => {
            const [row] = await transaction
              .select()
              .from(userWishlistDestinations)
              .where(and(eq(userWishlistDestinations.id, body.id), eq(userWishlistDestinations.userId, actor.userId)));
            if (!row || row.id !== result.id || row.name !== body.name) throw new ConflictError(REPLAY_GONE);
          },
          mutate: async () => {
            created = false;
            const [existing] = await transaction
              .select()
              .from(userWishlistDestinations)
              .where(eq(userWishlistDestinations.id, body.id));
            if (existing) {
              if (existing.name !== body.name) throw new ConflictError(WISHLIST_REUSED);
              return dbWishlistToType(existing);
            }
            await refuseRecentlyDeleted(transaction, "wishlist-destination", body.id);
            const [{ count, nextPosition }] = await transaction
              .select({
                count: sql<number>`count(*)::int`,
                nextPosition: sql<number>`coalesce(max(${userWishlistDestinations.position}), -1) + 1`,
              })
              .from(userWishlistDestinations)
              .where(eq(userWishlistDestinations.userId, actor.userId));
            if (count >= MAX_WISHLIST_DESTINATIONS)
              throw new ValidationFailedError(
                `Wishlist destination limit reached (${MAX_WISHLIST_DESTINATIONS} maximum).`
              );
            const [row] = await transaction
              .insert(userWishlistDestinations)
              .values({ id: body.id, userId: actor.userId, name: body.name, position: nextPosition })
              .returning();
            created = true;
            return dbWishlistToType(row);
          },
        }
      )
    )
  );
  if (created && !replayed) revalidatePath("/profile");
  return value;
}

/** Removes the actor's own wishlist destination. An absent or foreign id is a quiet success that records nothing. */
export async function deleteWishlistDestination(
  actor: Actor,
  id: string,
  input: unknown = {},
  replay?: IdempotentRequest
): Promise<null> {
  id = deleteWishlistContract.params.parse({ id }).id;
  const body = deleteWishlistContract.body.parse(input);
  let removed = false;
  const { replayed } = await db.transaction((transaction) =>
    guardTransactionDeadline(transaction, () =>
      withIdempotency<null>(
        transaction,
        { actor, request: replay, payload: body },
        {
          authorize: async () => {
            await lockClientIds(transaction, [`wishlist-destination:${id}`]);
          },
          mutate: async () => {
            removed = false;
            const rows = await transaction
              .delete(userWishlistDestinations)
              .where(and(eq(userWishlistDestinations.id, id), eq(userWishlistDestinations.userId, actor.userId)))
              .returning({ id: userWishlistDestinations.id });
            if (rows.length > 0) {
              await recordDeletions(transaction, "wishlist-destination", [id], actor.userId);
              removed = true;
            }
            return null;
          },
        }
      )
    )
  );
  if (removed && !replayed) revalidatePath("/profile");
  return null;
}
