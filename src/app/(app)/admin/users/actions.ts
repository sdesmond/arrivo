"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import {
  ActivityEventType,
  type RegenerateSetupLinkResult,
  type SetupLinkTargetState,
  type PasswordResetLinkResult,
} from "@/data/types";
import { recordActivity } from "@/lib/activity";
import { requireAdmin } from "@/lib/auth-helpers";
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
