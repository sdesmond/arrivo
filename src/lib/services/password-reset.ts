import "server-only";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import type { z } from "zod";
import {
  ActivityEventType,
  type PasswordPolicy,
  type PasswordResetCompletion,
  type PasswordResetStatus,
} from "@/data/types";
import { db } from "@/db";
import { recordActivity } from "@/lib/activity";
import type { completePasswordReset as completePasswordResetEndpoint } from "@/lib/api/contract/password-reset";
import { ApiError } from "@/lib/api/errors";
import {
  PASSWORD_BCRYPT_COST,
  PASSWORD_POLICY_UNAVAILABLE_ERROR,
  failedPasswordField,
  validateNewPassword,
} from "@/lib/password-policy";
import { readPasswordPolicy } from "@/lib/password-policy-store";
import { completePasswordReset } from "@/lib/password-reset";
import { passwordResetLinkCookie, resolvePasswordResetContext } from "@/lib/password-reset-session";
import { isHttpsRequest } from "@/lib/request-origin";
import { fieldRefusal } from "./account-security-internal";

async function clearResetCookie(headers: Headers) {
  (await cookies()).set(
    passwordResetLinkCookie.name,
    "",
    passwordResetLinkCookie.clearOptions(isHttpsRequest(headers))
  );
}

async function readLink(headers: Headers, attempt?: "submit") {
  const token = (await cookies()).get(passwordResetLinkCookie.name)?.value;
  const context = await resolvePasswordResetContext(token, { headers, attempt });
  return context.status === "ready" ? token : undefined;
}

async function currentPolicy(): Promise<PasswordPolicy> {
  try {
    return await readPasswordPolicy(db);
  } catch {
    throw new ApiError({
      status: 503,
      code: "password_policy_unavailable",
      message: PASSWORD_POLICY_UNAVAILABLE_ERROR,
    });
  }
}

export async function getPasswordResetStatus(headers: Headers): Promise<PasswordResetStatus> {
  if (await readLink(headers)) return { state: "ready", policy: await currentPolicy() };
  await clearResetCookie(headers);
  return { state: "unavailable" };
}

async function rejectUnavailableLink(headers: Headers): Promise<never> {
  await clearResetCookie(headers);
  throw new ApiError({ status: 404, code: "not_found", message: "This reset link can't be used." });
}

export async function finishPasswordReset(
  { password, confirmPassword }: z.output<typeof completePasswordResetEndpoint.body>,
  headers: Headers
): Promise<PasswordResetCompletion> {
  const token = await readLink(headers, "submit");
  if (!token) return rejectUnavailableLink(headers);

  const policy = await currentPolicy();
  const error = validateNewPassword(password, confirmPassword, policy);
  if (error) throw fieldRefusal(failedPasswordField(password, policy), error, policy);

  const passwordHash = await bcrypt.hash(password, PASSWORD_BCRYPT_COST);
  const outcome = await completePasswordReset(db, { token, passwordHash });
  if (!outcome.ok) {
    if (outcome.reason === "retry")
      throw new ApiError({ status: 503, code: "server_error", message: "Something went wrong. Try again." });
    return rejectUnavailableLink(headers);
  }

  await clearResetCookie(headers);
  recordActivity({
    type: ActivityEventType.PasswordResetCompleted,
    actor: { id: outcome.userId, username: outcome.username },
  });
  return { reset: true };
}
