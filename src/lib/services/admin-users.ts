import "server-only";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import {
  ActivityEventType,
  AddUserFailure,
  AdminDeletionFailure,
  type Actor,
  type AdminDeletionPreview,
  type SessionEnded,
} from "@/data/types";
import { addUser } from "@/lib/account-creation";
import { recordActivity } from "@/lib/activity";
import { listAppUsers } from "@/lib/app-users";
import { requireLinkOrigin } from "@/lib/link-origin";
import { normalizeUsername } from "@/lib/username";
import { ValidationFailedError } from "@/lib/services/validation-failed-error";
import { deleteAccountAsAdmin, previewAccountDeletionAsAdmin, type AdminActor } from "@/lib/account-deletion";
import { runAccountDeletionEffects } from "@/lib/account-deletion-effects";
import { AdminForbiddenError, AdminUnavailableError, ApiError } from "@/lib/api/errors";
import { endApiSession } from "@/lib/api/session";
import { ConflictError } from "@/lib/services/conflict-error";

const USERS_PATH = "/admin/users";

function adminActor(actor: Actor): AdminActor {
  return actor.sessionVersion === undefined
    ? { id: actor.userId }
    : { id: actor.userId, sessionVersion: actor.sessionVersion };
}

/**
 * Maps an admin store refusal to the error every admin endpoint answers with: lost access is 403, anything that moved
 * is a stale 409, the last finished admin is a plain 409, and an unready or busy app is a distinct 503. Refusals that say
 * the Users list is out of date refresh it, unless the caller already holds a newer outcome (`holdsNewerPreview`).
 */
export function adminFailure(reason: AdminDeletionFailure, holdsNewerPreview = false): Error {
  if (!holdsNewerPreview && reason !== AdminDeletionFailure.AppUnavailable && reason !== AdminDeletionFailure.Retry) {
    revalidatePath(USERS_PATH);
  }
  switch (reason) {
    case AdminDeletionFailure.Forbidden:
      return new AdminForbiddenError();
    case AdminDeletionFailure.Changed:
      return new ApiError({
        status: 409,
        code: "conflict",
        message: "This account changed since you reviewed it. Review it again.",
        stale: true,
      });
    case AdminDeletionFailure.LastAdmin:
      return new ConflictError(
        "This is the only admin with a finished account. Make another account an admin before deleting it."
      );
    case AdminDeletionFailure.AppUnavailable:
    case AdminDeletionFailure.Retry:
      return new AdminUnavailableError(reason);
  }
}

/** What deleting the account would do, as counts and an opaque fingerprint only. Writes nothing. */
export async function previewAdminAccountDeletion(actor: Actor, targetUserId: string): Promise<AdminDeletionPreview> {
  const result = await previewAccountDeletionAsAdmin(db, adminActor(actor), targetUserId);
  if (!result.ok) throw adminFailure(result.reason);
  return result.preview;
}

/**
 * Deletes a pending or completed account the admin reviewed. `fingerprint` is recomputed under locks, so anything that
 * moved since review is a stale 409. Only a committed deletion produces Activity, notifications and file cleanup, and
 * none of their failures can undo it. An admin who deleted their own account has no session left, so it ends here.
 */
export async function deleteAdminAccount(
  actor: Actor,
  targetUserId: string,
  fingerprint: string
): Promise<{ userId: string; username: string } | SessionEnded> {
  const outcome = await deleteAccountAsAdmin(db, adminActor(actor), targetUserId, fingerprint);
  if (!outcome.ok) throw adminFailure(outcome.reason, Boolean(outcome.preview));
  revalidatePath(USERS_PATH);
  const { account } = outcome.summary;
  // Identities only: what happened to the account's trips stays out of Activity.
  try {
    await runAccountDeletionEffects(outcome.summary, {
      type: outcome.setupComplete ? ActivityEventType.AccountDeletedByAdmin : ActivityEventType.PendingAccountDeleted,
      actor: outcome.actor,
      target: account,
    });
  } catch (error) {
    // The deletion committed; a failed effect must neither report failure nor keep a deleted admin signed in.
    console.error("Account deletion effects failed after a committed deletion", error);
  }
  if (account.id === actor.userId) return endApiSession("/sign-in");
  return { userId: account.id, username: account.username };
}

/** Whether the normalized username is free. Reads only; the answer can be stale by the time the account is added. */
export async function checkUsernameAvailable(username: string): Promise<{ available: boolean }> {
  const normalized = normalizeUsername(username);
  const users = await listAppUsers();
  return { available: !users.some((user) => user.username === normalized) };
}

/**
 * Creates a pending account and returns its one-time setup link. The trusted origin is required first, so nothing is
 * written without it. Only a committed account produces Activity, with identities only: the token and link are never
 * stored, logged or recorded.
 */
export async function addAdminUser(
  actor: Actor,
  username: string
): Promise<{ userId: string; username: string; setupUrl: string; expiresAt: string }> {
  const origin = requireLinkOrigin();
  const outcome = await addUser(db, actor.userId, { username });
  if (!outcome.ok) {
    switch (outcome.reason) {
      case AddUserFailure.InvalidUsername: {
        const message = outcome.message ?? "Enter a valid username.";
        throw new ValidationFailedError(message, { username: [message] });
      }
      case AddUserFailure.UsernameTaken:
        throw new ConflictError("That username is already taken.");
      case AddUserFailure.Forbidden:
        throw new AdminForbiddenError();
      case AddUserFailure.AppUnavailable:
      case AddUserFailure.Retry:
        throw new AdminUnavailableError(outcome.reason);
    }
  }
  revalidatePath(USERS_PATH);
  const target = { id: outcome.userId, username: outcome.username };
  recordActivity({ type: ActivityEventType.AccountCreated, actor: outcome.actor, target });
  recordActivity({ type: ActivityEventType.SetupLinkGenerated, actor: outcome.actor, target });
  return {
    userId: outcome.userId,
    username: outcome.username,
    setupUrl: `${origin}/account-setup/open?token=${encodeURIComponent(outcome.token)}`,
    expiresAt: outcome.expiresAt,
  };
}
