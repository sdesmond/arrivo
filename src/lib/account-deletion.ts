import {} from "node:crypto";
import { and, eq, inArray, notLike } from "drizzle-orm";
import type { db } from "@/db";
import { collaborators, idempotencyKeys, invitations, trips, users } from "@/db/schema";
import { AccountDeletionFailure, CollaboratorRole, InvitationStatus, TripDeletionAction, UserRole } from "@/data/types";
import type { DeletedAccountSummary, DeleteOwnAccountResult, TripDeletionChoice } from "@/data/types";
import {
  assertAnotherCompletedAdmin,
  LastCompletedAdminError,
  lockAppAndUsersForUpdate,
} from "@/lib/account-lifecycle-locks";
import { guardTransactionDeadline } from "@/lib/request-deadline";
import { DELETION_RECORD_NAMESPACE } from "@/lib/services/deletion-records";
import { recordTripCascade, selectTripCascade, type TripCascade } from "@/lib/services/trip-cascade";
import { lockTripForUpdate, TRIP_NOT_FOUND_MESSAGE } from "@/lib/server-action-locks";
import type { DbTransaction } from "@/lib/server-action-locks";
import { areDeletionChoicesValid, buildSharedOwnedTrips } from "@/lib/trip-ownership";

export type AccountDeletionDatabase = Pick<typeof db, "transaction">;

/**
 * Deletes one account in a single transaction. `trips.ownerId` cascades, so every trip the user owns is dealt with
 * first: shared trips go to the collaborator the user picked (promoted to manager and creator) or are deleted because
 * the user chose to; trips nobody else is on are deleted. Lock order (AD-2): app singleton, sorted account/successors, sorted owned trips.
 * Refusals (stale choices, last completed admin) write nothing. Events, file cleanup and sign-out belong to the caller.
 */
export async function deleteOwnAccount(
  database: AccountDeletionDatabase,
  userId: string,
  choices: TripDeletionChoice[],
  sessionVersion: number | undefined
): Promise<DeleteOwnAccountResult> {
  if (sessionVersion === undefined) return { ok: false, reason: AccountDeletionFailure.Unauthorized };
  if (
    !Array.isArray(choices) ||
    choices.some(
      (choice) =>
        !choice ||
        typeof choice.tripId !== "string" ||
        (choice.action !== TripDeletionAction.Delete && choice.action !== TripDeletionAction.Transfer) ||
        (choice.action === TripDeletionAction.Transfer &&
          (typeof choice.newOwnerUserId !== "string" || !UUID_PATTERN.test(choice.newOwnerUserId)))
    )
  )
    return { ok: false, reason: AccountDeletionFailure.Stale };
  const accountId = userId.toLowerCase();
  const heirIds = choices.flatMap((choice) =>
    choice.action === TripDeletionAction.Transfer ? [choice.newOwnerUserId] : []
  );

  return database.transaction((transaction) =>
    guardTransactionDeadline(transaction, async (): Promise<DeleteOwnAccountResult> => {
      const scope = await lockAppAndUsersForUpdate(transaction, [accountId, ...heirIds]);
      if (!scope.appLocked) throw new Error("App state not found.");
      if (!scope.lockedUserIds.has(accountId)) return { ok: false, reason: AccountDeletionFailure.Unauthorized };

      const [account] = await transaction
        .select({
          username: users.username,
          image: users.image,
          role: users.role,
          passwordHash: users.passwordHash,
          sessionVersion: users.sessionVersion,
        })
        .from(users)
        .where(eq(users.id, accountId));
      if (!account || account.sessionVersion !== sessionVersion)
        return { ok: false, reason: AccountDeletionFailure.Unauthorized };
      if (heirIds.some((heirId) => !scope.lockedUserIds.has(heirId.toLowerCase())))
        return { ok: false, reason: AccountDeletionFailure.Stale };
      // Only a completed admin counts toward the guard, so an unfinished admin leaving never strands the app.
      if (account.role === UserRole.Admin && account.passwordHash !== null) {
        try {
          await assertAnotherCompletedAdmin(transaction, accountId);
        } catch (error) {
          if (error instanceof LastCompletedAdminError) return { ok: false, reason: AccountDeletionFailure.LastAdmin };
          throw error;
        }
      }

      const ownedTrips = (await selectOwnedTrips(transaction, accountId)).sort((left, right) =>
        compareText(left.id, right.id)
      );
      try {
        for (const trip of ownedTrips) await lockTripForUpdate(transaction, trip.id);
      } catch (error) {
        if (error instanceof Error && error.message === TRIP_NOT_FOUND_MESSAGE)
          return { ok: false, reason: AccountDeletionFailure.Stale };
        throw error;
      }

      const members = await selectMembers(
        transaction,
        ownedTrips.map((trip) => trip.id)
      );

      // The dialog's choices were made against an earlier read; a trip gaining or losing members since
      // then must be shown again rather than resolved by a guess.
      if (!areDeletionChoicesValid(buildSharedOwnedTrips(ownedTrips, members, accountId), choices)) {
        return { ok: false, reason: AccountDeletionFailure.Stale };
      }

      const heirByTripId = new Map(
        choices.flatMap((choice) =>
          choice.action === TripDeletionAction.Transfer ? [[choice.tripId, choice.newOwnerUserId] as const] : []
        )
      );
      return {
        ok: true,
        summary: await removeAccount(transaction, {
          account: { id: accountId, username: account.username },
          avatarUrl: account.image,
          ownedTrips,
          members,
          heirByTripId,
          clearCreators: false,
        }),
      };
    })
  );
}

export interface OwnedTrip {
  id: string;
  name: string;
  coverImageUrl: string | null;
}

export interface TripMember {
  id: string;
  tripId: string;
  userId: string | null;
  name: string;
  role: string;
  addedAt: Date | null;
}

export function selectOwnedTrips(transaction: DbTransaction, ownerId: string): Promise<OwnedTrip[]> {
  return transaction
    .select({ id: trips.id, name: trips.name, coverImageUrl: trips.coverImageUrl })
    .from(trips)
    .where(eq(trips.ownerId, ownerId));
}

export async function selectMembers(transaction: DbTransaction, tripIds: string[]): Promise<TripMember[]> {
  if (tripIds.length === 0) return [];
  return transaction
    .select({
      id: collaborators.id,
      tripId: collaborators.tripId,
      userId: collaborators.userId,
      name: collaborators.name,
      role: collaborators.role,
      addedAt: collaborators.addedAt,
    })
    .from(collaborators)
    .where(inArray(collaborators.tripId, tripIds));
}

export interface AccountRemoval {
  account: { id: string; username: string };
  /** The account's profile photo; its file goes with the account. */
  avatarUrl: string | null;
  ownedTrips: OwnedTrip[];
  members: TripMember[];
  /** Trip ID to the member who takes it over; every other owned trip is deleted. */
  heirByTripId: Map<string, string>;
  /** Admin succession makes the heir the trip's only creator; self-service keeps existing creator flags. */
  clearCreators: boolean;
}

/**
 * The writes both deletion flows share, run under the caller's locks: cancel the account's sent invitations before any
 * ownership moves, delete the trips without an heir, promote each heir, then drop the memberships and the account.
 * Authorizations and invitations addressed to the account cascade with the user row.
 */
export async function removeAccount(
  transaction: DbTransaction,
  removal: AccountRemoval
): Promise<DeletedAccountSummary> {
  const { account, avatarUrl, ownedTrips, members, heirByTripId, clearCreators } = removal;
  const rescindedInvitations = await transaction
    .update(invitations)
    .set({ status: InvitationStatus.Rescinded })
    .where(and(eq(invitations.invitedBy, account.id), eq(invitations.status, InvitationStatus.Pending)))
    .returning({ inviteeId: invitations.inviteeId, tripId: invitations.tripId });

  const deletedTrips = ownedTrips.filter((trip) => !heirByTripId.has(trip.id));
  const deletedTripIds = deletedTrips.map((trip) => trip.id);

  // Found before the trips go (their rows cascade) and recorded after, so a create retried with a deleted row's client
  // id conflicts. The records go under the deleted account's id and survive it: see the keys delete below.
  const cascades: [string, TripCascade][] = [];
  for (const tripId of deletedTripIds) cascades.push([tripId, await selectTripCascade(transaction, tripId)]);
  if (deletedTripIds.length > 0) {
    await transaction.delete(trips).where(inArray(trips.id, deletedTripIds));
  }
  for (const [tripId, cascade] of cascades) await recordTripCascade(transaction, tripId, cascade, account.id);

  for (const [tripId, heirUserId] of heirByTripId) {
    if (clearCreators) {
      await transaction.update(collaborators).set({ isCreator: false }).where(eq(collaborators.tripId, tripId));
    }
    await transaction.update(trips).set({ ownerId: heirUserId }).where(eq(trips.id, tripId));
    await transaction
      .update(collaborators)
      .set({ role: CollaboratorRole.Manager, isCreator: true })
      .where(and(eq(collaborators.tripId, tripId), eq(collaborators.userId, heirUserId)));
  }

  const departedMemberships = await transaction
    .delete(collaborators)
    .where(eq(collaborators.userId, account.id))
    .returning({ tripId: collaborators.tripId });
  // Replay records hold the account's request results; `user_id` has no foreign key, so they go here rather than
  // waiting for the 24-hour sweep. Deletion records hold only a resource id, and a retried create must still hit them.
  await transaction
    .delete(idempotencyKeys)
    .where(and(eq(idempotencyKeys.userId, account.id), notLike(idempotencyKeys.key, `${DELETION_RECORD_NAMESPACE}%`)));
  await transaction.delete(users).where(eq(users.id, account.id));

  return {
    rescindedInvitations,
    transferredTrips: [...heirByTripId],
    deletedTripIds,
    deletedTripMembers: members.flatMap((member) =>
      member.userId && member.userId !== account.id && deletedTripIds.includes(member.tripId)
        ? [{ tripId: member.tripId, userId: member.userId }]
        : []
    ),
    remainingTripIds: departedMemberships.map((membership) => membership.tripId),
    storageUrls: [
      ...cascades.flatMap(([, cascade]) => cascade.files.map((file) => file.url)),
      ...deletedTrips.map((trip) => trip.coverImageUrl),
      avatarUrl,
    ].filter((url): url is string => !!url),
    account,
  };
}

const SUCCESSOR_TIER: Record<string, number> = { [CollaboratorRole.Manager]: 0, [CollaboratorRole.Editor]: 1 };

export function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * The account that inherits a trip when its owner is deleted by an admin: only remaining account-backed managers and
 * editors qualify, managers first, then earliest added, then lowest user ID. Null means nobody can, so the trip goes.
 */
export function pickSuccessor(
  members: readonly Pick<TripMember, "userId" | "role" | "addedAt">[],
  departingUserId: string
): string | null {
  const eligible = members.flatMap((member) =>
    member.userId && member.userId !== departingUserId && member.role in SUCCESSOR_TIER
      ? [{ userId: member.userId, tier: SUCCESSOR_TIER[member.role], addedAt: member.addedAt?.getTime() ?? Infinity }]
      : []
  );
  eligible.sort((left, right) =>
    left.tier !== right.tier
      ? left.tier - right.tier
      : left.addedAt !== right.addedAt
        ? left.addedAt - right.addedAt
        : compareText(left.userId, right.userId)
  );
  return eligible[0]?.userId ?? null;
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The admin half lives in its own module; this barrel keeps the path every importer and `vi.mock` uses.
export * from "@/lib/account-deletion-admin";
