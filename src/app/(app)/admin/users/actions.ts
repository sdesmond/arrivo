"use server";

import { revalidatePath } from "next/cache";
import { saveMfaPolicyAsAdmin } from "@/lib/services/admin-security";
import { AdminForbiddenError, ApiError } from "@/lib/api/errors";
import { ValidationFailedError } from "@/lib/services/validation-failed-error";
import type { MfaPolicySaveResult } from "@/data/types";
import { db } from "@/db";
import {
  ActivityEventType,
  type ChangeUserRoleResult,
  type UserRole,
  type RegenerateSetupLinkResult,
  type SetupLinkTargetState,
  type PasswordResetLinkResult,
} from "@/data/types";
import { recordActivity } from "@/lib/activity";
import { requireAdmin } from "@/lib/auth-helpers";
import { changeUserRole } from "@/lib/account-role-changes";
import { trustedLinkOrigin } from "@/lib/request-origin";
import { ORIGIN_UNAVAILABLE_MESSAGE } from "@/lib/link-origin";
import { listAppUsers } from "@/lib/app-users";
import { regenerateSetupLink } from "@/lib/setup-link-regeneration";
import { issuePasswordReset } from "@/lib/password-reset-issuance";

export async function issuePasswordResetAction(targetUserId: string): Promise<PasswordResetLinkResult> {
  const user = await requireAdmin();
  const origin = trustedLinkOrigin();
  if (!origin) return { ok: false, reason: "origin-unavailable", message: ORIGIN_UNAVAILABLE_MESSAGE };
  const outcome = await issuePasswordReset(db, user.id!, targetUserId, user.sessionVersion);
  if (!outcome.ok) return outcome;
  recordActivity({
    type: ActivityEventType.PasswordResetLinkGenerated,
    actor: outcome.actor,
    target: { id: outcome.userId, username: outcome.username },
  });
  return {
    ok: true,
    userId: outcome.userId,
    username: outcome.username,
    expiresAt: outcome.expiresAt,
    resetUrl: `${origin}/account-reset/open?token=${encodeURIComponent(outcome.token)}`,
  };
}

function setupUrlFor(origin: string, token: string): string {
  return `${origin}/account-setup/open?token=${encodeURIComponent(token)}`;
}

export async function checkSetupLinkTargetAction(targetUserId: string): Promise<SetupLinkTargetState> {
  await requireAdmin();
  const target = (await listAppUsers()).find((user) => user.id === targetUserId);
  return {
    userId: targetUserId,
    state: !target ? "missing" : target.setupComplete ? "completed" : "unfinished",
    ...(!target?.setupComplete && target?.setupExpiresAt ? { setupExpiresAt: target.setupExpiresAt } : {}),
  };
}

export async function regenerateSetupLinkAction(targetUserId: string): Promise<RegenerateSetupLinkResult> {
  const user = await requireAdmin();
  const origin = trustedLinkOrigin();
  if (!origin) return { ok: false, reason: "origin-unavailable", message: ORIGIN_UNAVAILABLE_MESSAGE };
  const outcome = await regenerateSetupLink(db, user.id!, targetUserId);
  if (!outcome.ok) return outcome;
  revalidatePath("/admin/users");
  recordActivity({
    type: ActivityEventType.SetupLinkRegenerated,
    actor: outcome.actor,
    target: { id: outcome.userId, username: outcome.username },
  });
  return {
    ok: true,
    userId: outcome.userId,
    username: outcome.username,
    expiresAt: outcome.expiresAt,
    setupUrl: setupUrlFor(origin, outcome.token),
  };
}

export async function changeUserRoleAction(targetUserId: string, role: UserRole): Promise<ChangeUserRoleResult> {
  const user = await requireAdmin();
  const outcome = await changeUserRole(db, user.id!, { targetUserId, role });
  if (!outcome.ok) return outcome;

  revalidatePath("/admin/users");
  // Only a committed change is history: a no-op to the same role records nothing.
  if (outcome.changed) {
    recordActivity({ type: ActivityEventType.RoleChanged, actor: outcome.actor, target: outcome.target });
  }
  // The usernames are for the event only; the client gets the original result shape.
  return { ok: true, userId: outcome.userId, role: outcome.role, changed: outcome.changed };
}

/** Keeps the action's result shape until the Users tab moves to the API; the service owns the save itself. */
export async function saveUserMfaRequirement(
  targetUserId: string,
  required: unknown,
  expected: unknown
): Promise<MfaPolicySaveResult> {
  const actor = await requireAdmin();
  if (typeof targetUserId !== "string" || !targetUserId.trim()) return { status: "invalid" };
  try {
    const result = await saveMfaPolicyAsAdmin(
      { userId: actor.id!, sessionVersion: actor.sessionVersion },
      { required, expected, targetUserId }
    );
    return { status: "ok", required: result.required };
  } catch (error) {
    if (error instanceof AdminForbiddenError) return { status: "forbidden" };
    if (error instanceof ValidationFailedError) return { status: "invalid" };
    if (error instanceof ApiError && error.stale) return { status: "stale" };
    if (error instanceof ApiError && error.code === "key_unavailable") return { status: "key-unavailable" };
    return { status: "unavailable" };
  }
}
