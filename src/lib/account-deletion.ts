import { eq } from "drizzle-orm";
import { users } from "@/db/schema";
import { AccountDeletionFailure, TripDeletionAction, UserRole } from "@/data/types";
import type { DeleteOwnAccountResult, TripDeletionChoice } from "@/data/types";
import {
  assertAnotherCompletedAdmin,
  LastCompletedAdminError,
  lockAppAndUsersForUpdate,
} from "@/lib/account-lifecycle-locks";
import { guardTransactionDeadline } from "@/lib/request-deadline";
import { lockTripForUpdate, TRIP_NOT_FOUND_MESSAGE } from "@/lib/row-locks";
import { areDeletionChoicesValid, buildSharedOwnedTrips } from "@/lib/trip-ownership";
import {
  compareText,
  removeAccount,
  selectMembers,
  selectOwnedTrips,
  type AccountDeletionDatabase,
} from "@/lib/account-deletion-core";
import { isRetryableTransactionError } from "@/lib/sql-state";
import { isUuid } from "@/lib/validation-limits";

/**
 * Deletes one account in a single transaction. `trips.ownerId` cascades, so every trip the user owns is dealt with
 * first: shared trips go to the collaborator the user picked (promoted to manager and creator) or are deleted because
 * the user chose to; trips nobody else is on are deleted. Lock order (AD-2): app singleton, sorted account/successors, sorted owned trips.
 * `guardSession`, when given, runs once the app and account locks are held and refuses (as Unauthorized) a session whose
 * own row was revoked; the signed-in caller always passes it. Refusals (stale choices, last completed admin) write nothing. Events, file cleanup and sign-out belong to the caller.
 */
export async function deleteOwnAccount(
  database: AccountDeletionDatabase,
  userId: string,
  choices: TripDeletionChoice[],
  sessionVersion: number | undefined,
  guardSession?: (transaction: Parameters<Parameters<AccountDeletionDatabase["transaction"]>[0]>[0]) => Promise<boolean>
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
          (typeof choice.newOwnerUserId !== "string" || !isUuid(choice.newOwnerUserId)))
    )
  )
    return { ok: false, reason: AccountDeletionFailure.Stale };
  const accountId = userId.toLowerCase();
  const heirIds = choices.flatMap((choice) =>
    choice.action === TripDeletionAction.Transfer ? [choice.newOwnerUserId] : []
  );

  try {
    return await runDeletion();
  } catch (error) {
    // A deadlock rolled everything back, so a retry is safe; admin deletion answers the same way.
    if (isRetryableTransactionError(error)) return { ok: false, reason: AccountDeletionFailure.Retry };
    throw error;
  }

  function runDeletion(): Promise<DeleteOwnAccountResult> {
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
        if (guardSession && !(await guardSession(transaction)))
          return { ok: false, reason: AccountDeletionFailure.Unauthorized };
        if (heirIds.some((heirId) => !scope.lockedUserIds.has(heirId.toLowerCase())))
          return { ok: false, reason: AccountDeletionFailure.Stale };
        // Only a completed admin counts toward the guard, so an unfinished admin leaving never strands the app.
        if (account.role === UserRole.Admin && account.passwordHash !== null) {
          try {
            await assertAnotherCompletedAdmin(transaction, accountId);
          } catch (error) {
            if (error instanceof LastCompletedAdminError)
              return { ok: false, reason: AccountDeletionFailure.LastAdmin };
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
}
