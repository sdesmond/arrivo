import { createHmac, timingSafeEqual } from "node:crypto";
import { inArray } from "drizzle-orm";
import { users } from "@/db/schema";
import { AdminDeletionFailure, CollaboratorRole, UserRole } from "@/data/types";
import type {
  ActivityIdentity,
  AdminDeletionOutcome,
  AdminDeletionPreview,
  AdminDeletionPreviewResult,
  DeletedAccountSummary,
} from "@/data/types";
import {
  assertAnotherCompletedAdmin,
  LastCompletedAdminError,
  lockAppAndUsersForUpdate,
} from "@/lib/account-lifecycle-locks";
import {
  compareText,
  removeAccount,
  selectMembers,
  selectOwnedTrips,
  type AccountDeletionDatabase,
  type AccountRemoval,
  type OwnedTrip,
  type TripMember,
} from "@/lib/account-deletion-core";
import { guardTransactionDeadline } from "@/lib/request-deadline";
import { lockTripForUpdate, TRIP_NOT_FOUND_MESSAGE } from "@/lib/row-locks";
import type { DbTransaction } from "@/lib/row-locks";
import { isRetryableTransactionError } from "@/lib/sql-state";
import { isUuid } from "@/lib/validation-limits";

const MAX_LOCK_ATTEMPTS = 3;
const SUCCESSOR_TIER: Record<string, number> = { [CollaboratorRole.Manager]: 0, [CollaboratorRole.Editor]: 1 };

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

interface TripOutcome {
  trip: OwnedTrip;
  successorUserId: string | null;
}

function fingerprintSecret(): string {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET env var is missing — required to fingerprint account deletion previews.");
  return secret;
}

// Keyed so a client holding a fingerprint cannot test guesses at trip IDs or successors against it.
function outcomeFingerprint(targetId: string, setupComplete: boolean, outcomes: TripOutcome[]): string {
  const canonical = JSON.stringify([
    "account-deletion/v1",
    targetId,
    setupComplete,
    outcomes.map((outcome) => [outcome.trip.id, outcome.successorUserId]),
  ]);
  return createHmac("sha256", fingerprintSecret()).update(canonical).digest("base64url");
}

function fingerprintMatches(expected: string, submitted: string): boolean {
  const expectedBytes = Buffer.from(expected);
  const submittedBytes = Buffer.from(submitted);
  return expectedBytes.length === submittedBytes.length && timingSafeEqual(expectedBytes, submittedBytes);
}

export interface AdminActor {
  id: string;
  sessionVersion?: number;
}

type AdminAttempt =
  | { kind: "widened" }
  | { kind: "refused"; reason: AdminDeletionFailure }
  | {
      kind: "resolved";
      preview: AdminDeletionPreview;
      actor: { id: string; username: string };
      removal: AccountRemoval;
    };

async function lockAndResolve(
  transaction: DbTransaction,
  actorId: string,
  actorSessionVersion: number,
  targetId: string
): Promise<AdminAttempt> {
  // Who can inherit is only known from the trips, but users must be locked before trips, in ID order (AD-2). So read
  // once unlocked to learn the likely set, lock it, and read again under the locks; a member who joined in between
  // sends the caller around again with the wider set.
  const likelyMembers = await selectMembers(
    transaction,
    (await selectOwnedTrips(transaction, targetId)).map((trip) => trip.id)
  );
  const scope = await lockAppAndUsersForUpdate(transaction, [
    actorId,
    targetId,
    ...likelyMembers.flatMap((member) => (member.userId ? [member.userId] : [])),
  ]);
  if (!scope.appLocked) return { kind: "refused", reason: AdminDeletionFailure.AppUnavailable };
  if (!scope.lockedUserIds.has(actorId)) return { kind: "refused", reason: AdminDeletionFailure.Forbidden };
  if (!scope.lockedUserIds.has(targetId)) return { kind: "refused", reason: AdminDeletionFailure.Changed };

  const accounts = await transaction
    .select({
      id: users.id,
      username: users.username,
      image: users.image,
      role: users.role,
      passwordHash: users.passwordHash,
      sessionVersion: users.sessionVersion,
    })
    .from(users)
    .where(inArray(users.id, [actorId, targetId]));
  const actor = accounts.find((account) => account.id === actorId);
  const target = accounts.find((account) => account.id === targetId);
  const actorAuthorized =
    actor?.role === UserRole.Admin && actor.passwordHash !== null && actor.sessionVersion === actorSessionVersion;
  if (!actor || !actorAuthorized) return { kind: "refused", reason: AdminDeletionFailure.Forbidden };
  if (!target) return { kind: "refused", reason: AdminDeletionFailure.Changed };

  const setupComplete = target.passwordHash !== null;
  // Only a completed admin counts toward the guard, so an unfinished admin leaving never strands the app.
  if (target.role === UserRole.Admin && setupComplete) {
    try {
      await assertAnotherCompletedAdmin(transaction, targetId);
    } catch (error) {
      if (error instanceof LastCompletedAdminError) return { kind: "refused", reason: AdminDeletionFailure.LastAdmin };
      throw error;
    }
  }

  const ownedTrips = (await selectOwnedTrips(transaction, targetId)).sort((left, right) =>
    compareText(left.id, right.id)
  );
  try {
    for (const trip of ownedTrips) await lockTripForUpdate(transaction, trip.id);
  } catch (error) {
    if (error instanceof Error && error.message === TRIP_NOT_FOUND_MESSAGE) return { kind: "widened" };
    throw error;
  }
  const members = await selectMembers(
    transaction,
    ownedTrips.map((trip) => trip.id)
  );
  if (members.some((member) => member.userId && !scope.lockedUserIds.has(member.userId))) return { kind: "widened" };

  const outcomes: TripOutcome[] = ownedTrips.map((trip) => ({
    trip,
    successorUserId: pickSuccessor(
      members.filter((member) => member.tripId === trip.id),
      targetId
    ),
  }));
  const heirs = outcomes.flatMap((outcome) =>
    outcome.successorUserId ? [[outcome.trip.id, outcome.successorUserId] as const] : []
  );
  return {
    kind: "resolved",
    actor: { id: actor.id, username: actor.username },
    preview: {
      userId: targetId,
      username: target.username,
      setupComplete,
      transferredTripCount: heirs.length,
      deletedTripCount: outcomes.length - heirs.length,
      fingerprint: outcomeFingerprint(targetId, setupComplete, outcomes),
    },
    removal: {
      account: { id: targetId, username: target.username },
      avatarUrl: target.image,
      ownedTrips,
      members,
      heirByTripId: new Map(heirs),
      clearCreators: true,
    },
  };
}

type AdminDeletionRun =
  | { ok: false; reason: AdminDeletionFailure }
  | { ok: true; preview: AdminDeletionPreview; deleted?: { summary: DeletedAccountSummary; actor: ActivityIdentity } };

/**
 * Preview and commit share this resolver. It locks (singleton, users by ID, trips by ID), rechecks that the actor is
 * still a completed admin on the current session, and recomputes the outcomes. `fingerprint` set means commit: the
 * writes happen only when it matches what was just recomputed, otherwise the fresh preview comes back unwritten.
 * Never persists preview state.
 */
async function runAdminDeletion(
  database: AccountDeletionDatabase,
  actor: AdminActor,
  targetUserId: string,
  fingerprint: string | undefined
): Promise<AdminDeletionRun> {
  if (!isUuid(actor.id) || actor.sessionVersion === undefined) {
    return { ok: false, reason: AdminDeletionFailure.Forbidden };
  }
  if (!isUuid(targetUserId)) return { ok: false, reason: AdminDeletionFailure.Changed };
  const actorId = actor.id.toLowerCase();
  const actorSessionVersion = actor.sessionVersion;
  const targetId = targetUserId.toLowerCase();

  try {
    for (let attempt = 0; attempt < MAX_LOCK_ATTEMPTS; attempt++) {
      // Each attempt is its own transaction, so each caps its statements at the time left; a spent budget ends the loop.
      const run = await database.transaction((transaction) =>
        guardTransactionDeadline(transaction, async (): Promise<AdminDeletionRun | undefined> => {
          const resolved = await lockAndResolve(transaction, actorId, actorSessionVersion, targetId);
          if (resolved.kind === "widened") return undefined;
          if (resolved.kind === "refused") return { ok: false, reason: resolved.reason };
          if (fingerprint === undefined || !fingerprintMatches(resolved.preview.fingerprint, fingerprint)) {
            return { ok: true, preview: resolved.preview };
          }
          const summary = await removeAccount(transaction, resolved.removal);
          return { ok: true, preview: resolved.preview, deleted: { summary, actor: resolved.actor } };
        })
      );
      if (run) return run;
    }
    return { ok: false, reason: AdminDeletionFailure.Retry };
  } catch (error) {
    if (isRetryableTransactionError(error)) return { ok: false, reason: AdminDeletionFailure.Retry };
    throw error;
  }
}

/** What deleting the account would do, as counts and an opaque fingerprint only. Writes nothing. */
export async function previewAccountDeletionAsAdmin(
  database: AccountDeletionDatabase,
  actor: AdminActor,
  targetUserId: string
): Promise<AdminDeletionPreviewResult> {
  const run = await runAdminDeletion(database, actor, targetUserId, undefined);
  return run.ok ? { ok: true, preview: run.preview } : run;
}

/**
 * Deletes a pending or completed account for an admin, transferring each trip it owns to its earliest eligible
 * manager or editor (or deleting the trip), but only if `fingerprint` still matches the outcomes under the locks.
 * Events, file cleanup and sign-out belong to the caller.
 */
export async function deleteAccountAsAdmin(
  database: AccountDeletionDatabase,
  actor: AdminActor,
  targetUserId: string,
  fingerprint: string
): Promise<AdminDeletionOutcome> {
  const run = await runAdminDeletion(database, actor, targetUserId, fingerprint);
  if (!run.ok) return run;
  if (!run.deleted) return { ok: false, reason: AdminDeletionFailure.Changed, preview: run.preview };
  return { ok: true, ...run.deleted, setupComplete: run.preview.setupComplete };
}
