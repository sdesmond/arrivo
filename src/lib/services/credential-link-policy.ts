import "server-only";
import type { PasswordPolicy } from "@/data/types";
import { db } from "@/db";
import { ApiError } from "@/lib/api/errors";
import { PASSWORD_POLICY_UNAVAILABLE_ERROR } from "@/lib/password-policy";
import { readPasswordPolicy } from "@/lib/password-policy-store";

export async function loadCredentialLinkPolicy(): Promise<PasswordPolicy> {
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
