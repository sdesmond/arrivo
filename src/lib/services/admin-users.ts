import "server-only";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import {
  ActivityEventType,
  AddUserFailure,
  AdminDeletionFailure,
  RoleChangeFailure,
  type Actor,
  type AdminDeletionPreview,
  type RegenerateSetupLinkOutcome,
  type SessionEnded,
  type SetupLinkTargetState,
  type UserRole,
} from "@/data/types";
import { addUser } from "@/lib/account-creation";
import { recordActivity } from "@/lib/activity";
import { listAppUsers } from "@/lib/app-users";
import { requireLinkOrigin } from "@/lib/link-origin";
import { normalizeUsername } from "@/lib/username";
import { ValidationFailedError } from "@/lib/services/validation-failed-error";
import { deleteAccountAsAdmin, previewAccountDeletionAsAdmin, type AdminActor } from "@/lib/account-deletion-admin";
import { runAccountDeletionEffects } from "@/lib/account-deletion-effects";
import { AdminForbiddenError, AdminUnavailableError, ApiError } from "@/lib/api/errors";
import { endApiSession } from "@/lib/api/session";
import { issuePasswordReset } from "@/lib/password-reset-issuance";
import { regenerateSetupLink } from "@/lib/setup-link-regeneration";
import { changeUserRole } from "@/lib/account-role-changes";
import { saveMfaPolicyAsAdmin } from "@/lib/services/admin-security";
import { ConflictError } from "@/lib/services/conflict-error";

const USERS_PATH = "/admin/users";

/**
 * Refreshes the Users list after a commit. A cache failure is logged and swallowed: it must never turn a committed
 * write into a 500, or replace the answer a refusal maps to. The next request reads current rows anyway.
 */
function revalidateUsers(): void {
  try {
    revalidatePath(USERS_PATH);
  } catch (error) {
    console.warn("Could not refresh the Users list after an admin change", error);
  }
}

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
    revalidateUsers();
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
  revalidateUsers();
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
  const outcome = await addUser(db, adminActor(actor), { username });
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
  revalidateUsers();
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

/**
 * Sets a user's role. The store rechecks admin authority under locks. Only a committed change is history: a no-op to the
 * same role records nothing. `role` comes off the wire, so the store validates it.
 */
export async function changeAdminUserRole(
  actor: Actor,
  targetUserId: string,
  role: string
): Promise<{ userId: string; role: UserRole; changed: boolean }> {
  const outcome = await changeUserRole(db, adminActor(actor), { targetUserId, role: role as UserRole });
  if (!outcome.ok) {
    switch (outcome.reason) {
      case RoleChangeFailure.Forbidden:
        throw new AdminForbiddenError();
      case RoleChangeFailure.NotFound:
        throw new ApiError({ status: 404, code: "not_found", message: "That user no longer exists." });
      case RoleChangeFailure.LastAdmin:
        throw new ConflictError("Make another user an admin first.");
      case RoleChangeFailure.UnfinishedAccount:
        throw new ConflictError("That account hasn't finished setting up, so it can't be made an admin.");
      case RoleChangeFailure.InvalidRole: {
        const message = "Choose a valid role.";
        throw new ValidationFailedError(message, { role: [message] });
      }
      case RoleChangeFailure.AppUnavailable:
      case RoleChangeFailure.Retry:
        throw new AdminUnavailableError(outcome.reason);
    }
  }
  revalidateUsers();
  if (outcome.changed) {
    recordActivity({ type: ActivityEventType.RoleChanged, actor: outcome.actor, target: outcome.target });
  }
  return { userId: outcome.userId, role: outcome.role, changed: outcome.changed };
}

/** Sets one user's two-factor requirement; the policy service rechecks authority, handles stale saves and revalidates. */
export async function saveAdminUserMfaRequirement(
  actor: Actor,
  targetUserId: string,
  input: { required: boolean; expected: boolean }
): Promise<{ required: boolean }> {
  return saveMfaPolicyAsAdmin(actor, { ...input, targetUserId });
}

/** Maps the store's issuance refusals onto the shared admin failures. */
function issuanceFailure(reason: Extract<RegenerateSetupLinkOutcome, { ok: false }>["reason"]): Error {
  switch (reason) {
    case "forbidden":
      return adminFailure(AdminDeletionFailure.Forbidden);
    case "changed-state":
      return adminFailure(AdminDeletionFailure.Changed);
    case "app-unavailable":
      return adminFailure(AdminDeletionFailure.AppUnavailable);
    case "retry":
      return adminFailure(AdminDeletionFailure.Retry);
  }
}

/**
 * Replaces a completed account's password-reset authorization and returns the one-time link. The trusted origin is
 * required first, so nothing is written without it. Identities only reach Activity: the token and link never do.
 */
export async function issueAdminPasswordReset(
  actor: Actor,
  targetUserId: string
): Promise<{ userId: string; username: string; resetUrl: string; expiresAt: string }> {
  const origin = requireLinkOrigin();
  const outcome = await issuePasswordReset(db, adminActor(actor), targetUserId);
  if (!outcome.ok) throw issuanceFailure(outcome.reason);
  recordActivity({
    type: ActivityEventType.PasswordResetLinkGenerated,
    actor: outcome.actor,
    target: { id: outcome.userId, username: outcome.username },
  });
  return {
    userId: outcome.userId,
    username: outcome.username,
    resetUrl: `${origin}/account-reset/open?token=${encodeURIComponent(outcome.token)}`,
    expiresAt: outcome.expiresAt,
  };
}

/** Replaces a pending account's setup link and returns the new one once. Same origin and Activity rules as a reset. */
export async function regenerateAdminSetupLink(
  actor: Actor,
  targetUserId: string
): Promise<{ userId: string; username: string; setupUrl: string; expiresAt: string }> {
  const origin = requireLinkOrigin();
  const outcome = await regenerateSetupLink(db, adminActor(actor), targetUserId);
  if (!outcome.ok) throw issuanceFailure(outcome.reason);
  revalidateUsers();
  recordActivity({
    type: ActivityEventType.SetupLinkRegenerated,
    actor: outcome.actor,
    target: { id: outcome.userId, username: outcome.username },
  });
  return {
    userId: outcome.userId,
    username: outcome.username,
    setupUrl: `${origin}/account-setup/open?token=${encodeURIComponent(outcome.token)}`,
    expiresAt: outcome.expiresAt,
  };
}

/** Whether the target still needs setup, for a client that lost an issuance response. A missing target is a state. */
export async function checkAdminSetupLinkTarget(targetUserId: string): Promise<SetupLinkTargetState> {
  // The contract accepts an uppercase UUID; stored ids are lowercase.
  const targetId = targetUserId.toLowerCase();
  const target = (await listAppUsers()).find((user) => user.id === targetId);
  return {
    userId: targetId,
    state: !target ? "missing" : target.setupComplete ? "completed" : "unfinished",
    ...(!target?.setupComplete && target?.setupExpiresAt ? { setupExpiresAt: target.setupExpiresAt } : {}),
  };
}
