import "server-only";
import { db } from "@/db";
import type { Actor, PasswordPolicy } from "@/data/types";
import { AdminForbiddenError, AdminUnavailableError, ApiError } from "@/lib/api/errors";
import { saveMfaPolicy } from "@/lib/mfa-policy";
import { readPasswordPolicyForAdmin, savePasswordPolicy } from "@/lib/password-policy-store";
import { RequestDeadlineError } from "./request-deadline-error";
import { ValidationFailedError } from "./validation-failed-error";
import { revalidateSafely } from "@/lib/services/revalidate-safely";

const SECURITY_PATH = "/admin/security";

function passwordPolicyUnavailable(): ApiError {
  return new ApiError({
    status: 503,
    code: "password_policy_unavailable",
    message: "Password rules are unavailable. Nothing was changed. Try again.",
  });
}

function mfaPolicyUnavailable(): ApiError {
  return new ApiError({
    status: 503,
    code: "mfa_policy_unavailable",
    message: "Two-factor policy is unavailable. Nothing was changed. Try again.",
  });
}

function staleFailure(message: string): ApiError {
  return new ApiError({ status: 409, code: "conflict", message, stale: true });
}

/** The saved password rules as the store sees them now. Only a finished admin may read them. */
export async function readPasswordPolicyAsAdmin(actor: Actor): Promise<PasswordPolicy> {
  let result;
  try {
    result = await readPasswordPolicyForAdmin(db, actor.userId);
  } catch {
    throw passwordPolicyUnavailable();
  }
  if (result.status === "forbidden") throw new AdminForbiddenError();
  if (result.status !== "ok") throw passwordPolicyUnavailable();
  return result.policy;
}

/**
 * Saves the password rules. `policy` and `expected` come off the wire, so the store validates them and rechecks admin
 * authority under the app lock. A stale `expected` is a 409 the client answers by reading the rules again.
 */
export async function savePasswordPolicyAsAdmin(
  actor: Actor,
  input: { policy: unknown; expected: unknown }
): Promise<PasswordPolicy> {
  let result;
  try {
    result = await savePasswordPolicy(
      db,
      { id: actor.userId, sessionVersion: actor.sessionVersion },
      input.policy,
      input.expected
    );
  } catch (error) {
    if (error instanceof RequestDeadlineError) throw error;
    throw passwordPolicyUnavailable();
  }
  switch (result.status) {
    case "forbidden":
      throw new AdminForbiddenError();
    case "app-unavailable":
      throw new AdminUnavailableError("app-unavailable");
    case "stale":
      throw staleFailure("Password rules changed since you loaded them. Review them and save again.");
    case "invalid":
      throw new ValidationFailedError(result.error, result.field ? { [result.field]: [result.error] } : undefined);
    case "ok":
      revalidateSafely([SECURITY_PATH]);
      return result.policy;
  }
}

/**
 * Saves the instance-wide two-factor requirement, or one user's when `targetUserId` is given. The store rechecks admin
 * authority under lock; `expected` is the value the caller last saw, so a stale save is a 409.
 */
export async function saveMfaPolicyAsAdmin(
  actor: Actor,
  input: { required: unknown; expected: unknown; targetUserId?: string }
): Promise<{ required: boolean }> {
  let result;
  try {
    result = await saveMfaPolicy(
      db,
      { id: actor.userId, sessionVersion: actor.sessionVersion },
      input.required,
      input.expected,
      input.targetUserId
    );
  } catch (error) {
    if (error instanceof RequestDeadlineError) throw error;
    throw mfaPolicyUnavailable();
  }
  switch (result.status) {
    case "forbidden":
      throw new AdminForbiddenError();
    case "app-unavailable":
      throw new AdminUnavailableError("app-unavailable");
    case "not-found":
      throw new ApiError({ status: 404, code: "not_found", message: "That user no longer exists." });
    case "stale":
      throw staleFailure("The two-factor policy changed since you loaded it. Reload and try again.");
    case "invalid":
      throw new ValidationFailedError("Invalid two-factor policy change.");
    case "unavailable":
      throw mfaPolicyUnavailable();
    case "key-unavailable":
      throw new ApiError({
        status: 503,
        code: "key_unavailable",
        message: "Set DATA_ENCRYPTION_KEY on the server before requiring two-factor authentication.",
      });
    case "ok":
      revalidateSafely([SECURITY_PATH, "/admin/users", "/profile"]);
      return { required: result.required };
  }
}
