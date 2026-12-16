import { and, eq, ne, sql } from "drizzle-orm";
import type { db } from "@/db";
import { collaborators, days, invitations, trips, users } from "@/db/schema";
import { CollaboratorRole } from "@/data/types";
import type { ContributorChange, InviteContributorResult } from "@/data/types";
import { applyInvitationResend } from "@/lib/invitation-resend";
import { lockUsersThenTripForUpdate } from "@/lib/account-lifecycle-locks";
import { lockTripForUpdate, TRIP_NOT_FOUND_MESSAGE, type DbTransaction } from "@/lib/row-locks";

export type MembershipDatabase = Pick<typeof db, "transaction">;

type InvitationRow = typeof invitations.$inferSelect;
type TripInsert = typeof trips.$inferInsert;
type DayInsert = typeof days.$inferInsert;

/**
 * Thrown for expected, user-facing rejections inside the contributor writers' transactions. `stale` marks a
 * concurrent-edit guard failure (row gone, or its role changed since staging) so the caller knows to refetch;
 * unexpected errors stay plain `Error`s and propagate.
 */
export class ContributorChangeGuardError extends Error {
  readonly stale: boolean;

  constructor(message: string, options?: { stale?: boolean }) {
    super(message);
    this.stale = options?.stale ?? false;
  }
}

function assertNotCreator(
  collab: { isCreator: boolean | null },
  message: string,
  ErrorClass: new (message: string) => Error = Error
): void {
  if (collab.isCreator) {
    throw new ErrorClass(message);
  }
}

export interface CreateTripOwner {
  id: string;
  username: string;
  name: string | null;
  currency: string | null;
  transitMode: string | null;
}

export interface PreparedTrip {
  tripValues: Omit<TripInsert, "ownerId">;
  collaboratorName: string;
  buildDayRows: (tripId: string) => DayInsert | DayInsert[];
}

/**
 * Creates a trip owned by `ownerId` under the owner's account lock, so account deletion (which locks the same
 * user row before reading owned trips) either sees the new trip or makes creation fail. `prepare` runs inside
 * the transaction once the owner row is locked; its `tripValues` may carry a client-chosen `id`.
 */
export async function createTripWrite(
  database: MembershipDatabase,
  ownerId: string,
  prepare: (owner: CreateTripOwner) => PreparedTrip | Promise<PreparedTrip>
): Promise<{ tripId: string; ownerId: string; ownerUsername: string }> {
  return database.transaction((tx) => createTripInTransaction(tx, ownerId, prepare));
}

/** `createTripWrite` for a caller that already owns the transaction (for example one holding an idempotency lock). */
export async function createTripInTransaction(
  tx: Pick<DbTransaction, "select" | "insert">,
  ownerId: string,
  prepare: (owner: CreateTripOwner) => PreparedTrip | Promise<PreparedTrip>
): Promise<{ tripId: string; ownerId: string; ownerUsername: string }> {
  const [user] = await tx
    .select({
      id: users.id,
      username: users.username,
      name: users.name,
      currency: users.currency,
      transitMode: users.transitMode,
    })
    .from(users)
    .where(eq(users.id, ownerId))
    .for("update");

  if (!user?.id) {
    throw new Error("Signed-in user could not be resolved before trip creation.");
  }
  const prepared = await prepare(user);

  const [trip] = await tx
    .insert(trips)
    .values({ ...prepared.tripValues, ownerId: user.id })
    .returning();
  await tx.insert(collaborators).values({
    tripId: trip.id,
    userId: user.id,
    name: prepared.collaboratorName,
    initials: prepared.collaboratorName.slice(0, 2).toUpperCase(),
    role: "manager",
    isCreator: true,
  });
  const dayRows = prepared.buildDayRows(trip.id);
  // drizzle's insert accepts one row or many at runtime; the union only trips its overload typing.
  await tx.insert(days).values(dayRows as DayInsert[]);
  return { tripId: trip.id, ownerId: user.id, ownerUsername: user.username };
}

export type InviteContributorWriteResult = InviteContributorResult | { status: "gone" };

export async function inviteContributorWrite(
  database: MembershipDatabase,
  input: { tripId: string; inviterId: string; inviteeId: string; role: CollaboratorRole; expiresAt: Date }
): Promise<InviteContributorWriteResult> {
  const { tripId, inviterId, inviteeId } = input;
  return database.transaction(async (transaction): Promise<InviteContributorWriteResult> => {
    // Inviter and invitee are FK targets of the new invitation, so both stay locked until commit: a deletion
    // of either then fails this write cleanly instead of racing it into a key violation.
    const lock = await lockUsersThenTripForUpdate(transaction, [inviterId, inviteeId], tripId);
    if (!lock.locked) {
      if (lock.missing === "user" && lock.userId === inviteeId.toLowerCase()) {
        return { status: "error", message: "No account found for this username", errorCode: "no-account" };
      }
      return { status: "gone" };
    }

    const [manager] = await transaction
      .select({ role: collaborators.role })
      .from(collaborators)
      .where(and(eq(collaborators.tripId, tripId), eq(collaborators.userId, inviterId)));
    if (manager?.role !== CollaboratorRole.Manager) {
      throw new ContributorChangeGuardError("You no longer have permission to manage contributors.", { stale: true });
    }
    return inviteContributorInTransaction(transaction, input);
  });
}

/** Caller holds user-before-trip locks and rechecks manager access before invoking this writer. */
export async function inviteContributorInTransaction(
  transaction: DbTransaction,
  input: { tripId: string; inviterId: string; inviteeId: string; role: CollaboratorRole; expiresAt: Date; id?: string }
): Promise<InviteContributorResult> {
  const { tripId, inviterId, inviteeId, role, expiresAt } = input;
  const existingCollaborators = await transaction
    .select({ id: collaborators.id })
    .from(collaborators)
    .where(and(eq(collaborators.tripId, tripId), eq(collaborators.userId, inviteeId)));
  if (existingCollaborators.length > 0) {
    return {
      status: "error",
      message: "This person is already a collaborator on this trip",
      errorCode: "already-collaborator",
    };
  }

  const existingInvitations = await transaction
    .select({ id: invitations.id, status: invitations.status })
    .from(invitations)
    .where(and(eq(invitations.tripId, tripId), eq(invitations.inviteeId, inviteeId)));
  const pendingInvitation = existingInvitations.find((invitation) => invitation.status === "pending");
  if (pendingInvitation) {
    const resend = await applyInvitationResend(transaction, pendingInvitation.id, tripId, expiresAt, role);
    if (resend.status === "error") return { status: "error", message: resend.message, errorCode: "invite-conflict" };
    return { status: "resent" };
  }

  const declinedInvitation = existingInvitations.find((invitation) => invitation.status === "declined");
  if (declinedInvitation) {
    await transaction.delete(invitations).where(eq(invitations.id, declinedInvitation.id));
  }

  // A unique violation caught here would abort the whole transaction and lose this typed result, so a pending
  // invitation written since the read above is detected with ON CONFLICT DO NOTHING instead.
  const inserted = await transaction
    .insert(invitations)
    .values({
      ...(input.id ? { id: input.id } : {}),
      tripId,
      inviteeId,
      role,
      status: "pending",
      expiresAt,
      invitedBy: inviterId,
    })
    .onConflictDoNothing({
      target: [invitations.tripId, invitations.inviteeId],
      where: sql`${invitations.status} = 'pending'`,
    })
    .returning({ id: invitations.id });
  if (inserted.length === 0) {
    return {
      status: "error",
      message: "This person was just invited by someone else. Try again.",
      errorCode: "invite-conflict",
    };
  }
  return { status: "invited" };
}

/**
 * Accepts a pending, unexpired invitation and preserves any existing membership. The caller holds the user and trip
 * locks and has verified the row is addressed to `userId`; the guarded update still decides on the database clock.
 */
export async function acceptInvitationInTransaction(
  transaction: DbTransaction,
  input: { userId: string; fallbackName: string; invitationId: string }
): Promise<InvitationRow | null> {
  const { userId, fallbackName, invitationId } = input;
  const [updatedInvitation] = await transaction
    .update(invitations)
    .set({ status: "accepted" })
    .where(
      and(
        eq(invitations.id, invitationId),
        eq(invitations.inviteeId, userId),
        eq(invitations.status, "pending"),
        sql`${invitations.expiresAt} > now()`
      )
    )
    .returning();

  if (!updatedInvitation) {
    return null;
  }

  const [account] = await transaction
    .select({ name: users.name, username: users.username })
    .from(users)
    .where(eq(users.id, userId));
  const userName = account?.name ?? account?.username ?? fallbackName;
  const collaboratorValues = {
    tripId: updatedInvitation.tripId,
    userId,
    name: userName,
    initials: userName.slice(0, 2).toUpperCase(),
    role: updatedInvitation.role,
    isCreator: false,
  };

  await transaction
    .insert(collaborators)
    .values(collaboratorValues)
    .onConflictDoNothing({
      target: [collaborators.tripId, collaborators.userId],
    });

  return updatedInvitation;
}

/** Declines a pending, unexpired invitation. Same caller contract as `acceptInvitationInTransaction`. */
export async function declineInvitationInTransaction(
  transaction: DbTransaction,
  input: { userId: string; invitationId: string }
): Promise<InvitationRow | null> {
  const [updatedInvitation] = await transaction
    .update(invitations)
    .set({ status: "declined" })
    .where(
      and(
        eq(invitations.id, input.invitationId),
        eq(invitations.inviteeId, input.userId),
        eq(invitations.status, "pending"),
        sql`${invitations.expiresAt} > now()`
      )
    )
    .returning();
  return updatedInvitation ?? null;
}

/**
 * Diagnoses why a guarded accept/decline matched zero rows. Read-only: never gates the mutation, which stays a single
 * atomic UPDATE ... WHERE ... RETURNING.
 */
export async function describeUnmatchedInvitationInTransaction(
  transaction: DbTransaction,
  invitationId: string,
  userId: string
): Promise<string> {
  const [invitationRow] = await transaction.select().from(invitations).where(eq(invitations.id, invitationId));

  if (!invitationRow) {
    return "Invitation not found.";
  }

  if (invitationRow.inviteeId !== userId) {
    return "This invitation is not addressed to your account.";
  }

  if (invitationRow.status === "rescinded") {
    return "This invitation was rescinded by the trip owner.";
  }

  if (invitationRow.status !== "pending") {
    return "This invitation is no longer pending.";
  }

  if (invitationRow.expiresAt.getTime() <= Date.now()) {
    return "This invitation has expired.";
  }

  return "This invitation is no longer pending.";
}

export async function acceptInvitationWrite(
  database: MembershipDatabase,
  input: { userId: string; fallbackName: string; invitationId: string }
): Promise<InvitationRow | null> {
  const { userId, invitationId } = input;
  return database.transaction(async (transaction) => {
    // Lock the invitee and the trip before touching the invitation row: deletion holds them and then needs the
    // invitation row (cascade), so taking the row first would let the two wait on each other.
    const [candidate] = await transaction
      .select({ tripId: invitations.tripId })
      .from(invitations)
      .where(and(eq(invitations.id, invitationId), eq(invitations.inviteeId, userId)));
    if (!candidate) return null;
    const lock = await lockUsersThenTripForUpdate(transaction, [userId], candidate.tripId);
    if (!lock.locked) return null;
    return acceptInvitationInTransaction(transaction, input);
  });
}

export interface ContributorChangeOutcome {
  removedUserIds: string[];
  roleChangedUserIds: string[];
  tripName: string;
  /** Remover's display name, falling back to their username; empty when nobody was removed. */
  removedByName: string;
  removedByUsername: string;
}

export const NO_LONGER_ON_TRIP_MESSAGE = "One or more contributors are no longer on this trip.";

/** Applies a validated batch of role/removal changes all-or-nothing under the trip lock. */
export async function saveContributorChangesWrite(
  database: MembershipDatabase,
  input: { tripId: string; actorId: string; changes: ContributorChange[] }
): Promise<ContributorChangeOutcome> {
  return database.transaction(async (transaction) => {
    try {
      await lockTripForUpdate(transaction, input.tripId);
    } catch (error) {
      // Trip deleted (for example with its owner's account) after the caller's access check.
      if (error instanceof Error && error.message === TRIP_NOT_FOUND_MESSAGE) {
        throw new ContributorChangeGuardError(NO_LONGER_ON_TRIP_MESSAGE, { stale: true });
      }
      throw error;
    }
    return saveContributorChangesInTransaction(transaction, input);
  });
}

/**
 * Caller holds the trip lock and has rechecked manager access. Throws `ContributorChangeGuardError` on the first
 * refused change, so the caller's transaction discards any earlier writes in the batch.
 */
export async function saveContributorChangesInTransaction(
  transaction: DbTransaction,
  input: { tripId: string; actorId: string; changes: ContributorChange[] }
): Promise<ContributorChangeOutcome> {
  const { tripId, actorId, changes } = input;
  const outcome: ContributorChangeOutcome = {
    removedUserIds: [],
    roleChangedUserIds: [],
    tripName: "",
    removedByName: "",
    removedByUsername: "",
  };
  // The API contract refuses duplicates first; this keeps direct callers from double-applying a seat.
  if (new Set(changes.map((change) => change.collaboratorId)).size !== changes.length) {
    throw new ContributorChangeGuardError("Duplicate change for the same contributor");
  }

  const collaboratorsOnTrip = await transaction.select().from(collaborators).where(eq(collaborators.tripId, tripId));
  const collaboratorById = new Map(collaboratorsOnTrip.map((collaborator) => [collaborator.id, collaborator]));

  const myRow = collaboratorsOnTrip.find((collaborator) => collaborator.userId === actorId);
  if (myRow?.role !== CollaboratorRole.Manager) {
    throw new ContributorChangeGuardError("You no longer have permission to manage contributors.", { stale: true });
  }
  const myRowId = myRow.id;

  for (const change of changes) {
    const target = collaboratorById.get(change.collaboratorId);
    if (!target || target.tripId !== tripId) {
      throw new ContributorChangeGuardError(NO_LONGER_ON_TRIP_MESSAGE, { stale: true });
    }
    assertNotCreator(target, "The trip creator's seat cannot be changed.", ContributorChangeGuardError);
    if (target.id === myRowId) {
      throw new ContributorChangeGuardError("You cannot change your own access.");
    }

    if (change.type === "role") {
      if (target.role !== change.fromRole) {
        throw new ContributorChangeGuardError("A contributor's role changed since you started editing.", {
          stale: true,
        });
      }
      await transaction
        .update(collaborators)
        .set({ role: change.toRole })
        .where(eq(collaborators.id, change.collaboratorId));
      if (target.userId) {
        outcome.roleChangedUserIds.push(target.userId);
      }
    } else {
      await transaction.delete(collaborators).where(eq(collaborators.id, change.collaboratorId));
      if (target.userId) {
        outcome.removedUserIds.push(target.userId);
      }
    }
  }

  if (outcome.removedUserIds.length > 0) {
    const [tripRow] = await transaction.select({ name: trips.name }).from(trips).where(eq(trips.id, tripId));
    outcome.tripName = tripRow?.name ?? "";
    const [remover] = await transaction
      .select({ username: users.username, name: users.name })
      .from(users)
      .where(eq(users.id, actorId));
    outcome.removedByUsername = remover?.username ?? "";
    outcome.removedByName = remover?.name ?? outcome.removedByUsername;
  }
  return outcome;
}

export const NOT_ON_TRIP_MESSAGE = "You're no longer on this trip.";

/**
 * Caller holds the trip lock. Returns the user's own editor/viewer membership; throws `ContributorChangeGuardError`
 * when it is gone (stale) or protected (creator, manager).
 */
export async function readLeavableMembership(
  transaction: DbTransaction,
  input: { tripId: string; userId: string }
): Promise<{ id: string }> {
  const [membership] = await transaction
    .select({ id: collaborators.id, role: collaborators.role, isCreator: collaborators.isCreator })
    .from(collaborators)
    .where(and(eq(collaborators.tripId, input.tripId), eq(collaborators.userId, input.userId)));
  if (!membership) {
    throw new ContributorChangeGuardError(NOT_ON_TRIP_MESSAGE, { stale: true });
  }
  assertNotCreator(membership, "The trip creator can't leave this trip.", ContributorChangeGuardError);
  if (membership.role !== CollaboratorRole.Editor && membership.role !== CollaboratorRole.Viewer) {
    throw new ContributorChangeGuardError("Managers can't leave a trip.");
  }
  return { id: membership.id };
}

/** Caller holds the trip lock and has read the membership with `readLeavableMembership`. */
export async function deleteOwnMembership(
  transaction: DbTransaction,
  input: { membershipId: string; userId: string }
): Promise<void> {
  await transaction
    .delete(collaborators)
    .where(and(eq(collaborators.id, input.membershipId), eq(collaborators.userId, input.userId)));
}

/** Removes `userId`'s own editor/viewer membership under the trip lock; throws `ContributorChangeGuardError` on refusal. */
export async function leaveTripWrite(
  database: MembershipDatabase,
  input: { tripId: string; userId: string }
): Promise<void> {
  const { tripId, userId } = input;

  await database.transaction(async (transaction) => {
    try {
      await lockTripForUpdate(transaction, tripId);
    } catch (error) {
      // Trip deleted between the pre-check and the lock: the caller is no longer on it — stale, not a failure.
      if (error instanceof Error && error.message === TRIP_NOT_FOUND_MESSAGE) {
        throw new ContributorChangeGuardError(NOT_ON_TRIP_MESSAGE, { stale: true });
      }
      throw error;
    }
    const membership = await readLeavableMembership(transaction, { tripId, userId });
    await deleteOwnMembership(transaction, { membershipId: membership.id, userId });
  });
}

/** Caller holds the trip lock and has verified manager access. */
export async function rescindInvitationInTransaction(
  transaction: DbTransaction,
  input: { tripId: string; invitationId: string }
): Promise<InvitationRow | null> {
  const [row] = await transaction
    .update(invitations)
    .set({ status: "rescinded" })
    .where(
      and(
        eq(invitations.id, input.invitationId),
        eq(invitations.tripId, input.tripId),
        eq(invitations.status, "pending")
      )
    )
    .returning();
  return row ?? null;
}
/** Caller holds the trip lock and has verified manager access. */
export async function dismissInvitationInTransaction(
  transaction: DbTransaction,
  input: { tripId: string; invitationId: string }
): Promise<InvitationRow | null> {
  const [row] = await transaction
    .delete(invitations)
    .where(
      and(
        eq(invitations.id, input.invitationId),
        eq(invitations.tripId, input.tripId),
        ne(invitations.status, "pending")
      )
    )
    .returning();
  return row ?? null;
}
