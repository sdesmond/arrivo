import "server-only";
import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import { cookies } from "next/headers";
import type { z } from "zod";
import {
  ActivityEventType,
  type AdminRecoveryCompletion,
  type AdminRecoveryStatus,
  type PasswordPolicy,
} from "@/data/types";
import { db } from "@/db";
import { recordActivity } from "@/lib/activity";
import { completeAdminRecovery, startAdminRecoveryEnrollment } from "@/lib/admin-recovery-completion";
import { adminRecoveryLinkCookie, resolveAdminRecoveryContext } from "@/lib/admin-recovery-session";
import type { completeAdminRecovery as completeEndpoint } from "@/lib/api/contract/admin-recovery";
import { ApiError } from "@/lib/api/errors";
import { totpUri } from "@/lib/mfa";
import {
  PASSWORD_BCRYPT_COST,
  PASSWORD_POLICY_UNAVAILABLE_ERROR,
  failedPasswordField,
  validateNewPassword,
} from "@/lib/password-policy";
import { readPasswordPolicy } from "@/lib/password-policy-store";
import { isHttpsRequest } from "@/lib/request-origin";
import { fieldRefusal } from "./account-security-internal";

const CODE_ERROR = "That code didn't work. Check your authenticator app and try again.";
const RETRY_MESSAGE = "Something went wrong. Try again.";

async function clearRecoveryCookie(headers: Headers) {
  (await cookies()).set(
    adminRecoveryLinkCookie.name,
    "",
    adminRecoveryLinkCookie.clearOptions(isHttpsRequest(headers))
  );
}

async function readLink(headers: Headers, attempt?: "submit") {
  const token = (await cookies()).get(adminRecoveryLinkCookie.name)?.value;
  const context = await resolveAdminRecoveryContext(token, { headers, attempt });
  if (context.status === "retry") throw new ApiError({ status: 503, code: "server_error", message: RETRY_MESSAGE });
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

export async function getAdminRecoveryStatus(headers: Headers): Promise<AdminRecoveryStatus> {
  const token = await readLink(headers);
  if (token) {
    const enrollment = await startAdminRecoveryEnrollment(db, token);
    if (enrollment.ok) {
      const policy = await currentPolicy();
      const { secret, username } = enrollment;
      const qrDataUrl = await QRCode.toDataURL(totpUri(username, secret), { margin: 1, width: 200 });
      return { state: "ready", policy, secret, qrDataUrl };
    }
    if (enrollment.reason === "needs-key") {
      throw new ApiError({
        status: 503,
        code: "server_error",
        message:
          "Two-factor authentication needs DATA_ENCRYPTION_KEY set on the server. Ask whoever runs this Arrivo install.",
      });
    }
    if (enrollment.reason === "retry")
      throw new ApiError({ status: 503, code: "server_error", message: RETRY_MESSAGE });
  }
  await clearRecoveryCookie(headers);
  return { state: "unavailable" };
}

async function rejectUnavailableLink(headers: Headers): Promise<never> {
  await clearRecoveryCookie(headers);
  throw new ApiError({ status: 404, code: "not_found", message: "This recovery link can't be used." });
}

export async function finishAdminRecovery(
  { password, confirmPassword, code }: z.output<typeof completeEndpoint.body>,
  headers: Headers
): Promise<AdminRecoveryCompletion> {
  const normalizedCode = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(normalizedCode)) throw fieldRefusal("code", CODE_ERROR);

  const token = await readLink(headers, "submit");
  if (!token) return rejectUnavailableLink(headers);

  const policy = await currentPolicy();
  const error = validateNewPassword(password, confirmPassword, policy);
  if (error) throw fieldRefusal(failedPasswordField(password, policy), error, policy);

  const passwordHash = await bcrypt.hash(password, PASSWORD_BCRYPT_COST);
  const outcome = await completeAdminRecovery(db, { token, passwordHash, code: normalizedCode });
  if (!outcome.ok) {
    if (outcome.reason === "retry") throw new ApiError({ status: 503, code: "server_error", message: RETRY_MESSAGE });
    if (outcome.reason === "invalid-code") throw fieldRefusal("code", CODE_ERROR);
    return rejectUnavailableLink(headers);
  }

  await clearRecoveryCookie(headers);
  recordActivity({
    type: ActivityEventType.AdminRecoveryCompleted,
    actor: { id: outcome.userId, username: outcome.username },
  });
  return { recoveryCodes: outcome.recoveryCodes };
}
