import { and, eq, inArray, notLike } from "drizzle-orm";
import type { db } from "@/db";
import { collaborators, idempotencyKeys, invitations, trips, users } from "@/db/schema";
import { CollaboratorRole, InvitationStatus } from "@/data/types";
import type { DeletedAccountSummary } from "@/data/types";
import { DELETION_RECORD_NAMESPACE } from "@/lib/services/deletion-records";
import { recordTripCascade, selectTripCascade, type TripCascade } from "@/lib/services/trip-cascade";
import type { DbTransaction } from "@/lib/row-locks";

// What own-account and admin deletion share, kept apart from both so neither module imports the other.

export type AccountDeletionDatabase = Pick<typeof db, "transaction">;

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

export function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
