import "server-only";
import type { Actor } from "@/data/types";
import { isAppAdmin } from "@/lib/app-roles";
import { resolveSessionUser } from "@/lib/db-session";
import { AdminForbiddenError, ApiError } from "./errors";
/**
 * Resolves the signed-in caller. A session still owing MFA enrollment is refused unless the route opts in with
 * `allowEnrollment`, which only the two enrollment endpoints and sign-out do.
 */
export async function requireApiUser({ allowEnrollment = false }: { allowEnrollment?: boolean } = {}): Promise<Actor> {
  const user = await resolveSessionUser();
  if (!user?.id) throw new ApiError({ status: 401, code: "unauthenticated", message: "Sign in to continue." });
  if (user.mfaEnrollmentRequired && !allowEnrollment)
    throw new ApiError({
      status: 403,
      code: "mfa_enrollment_required",
      message: "Complete MFA enrollment to continue.",
    });
  const { id: userId, sessionVersion, sessionId } = user;
  return {
    userId,
    ...(sessionVersion === undefined ? {} : { sessionVersion }),
    ...(sessionId === undefined ? {} : { sessionId }),
  };
}

/** Refuses a signed-in caller who is not an app admin; authority is read from the current database row. */
export async function requireApiAdmin(actor: Actor): Promise<void> {
  if (!(await isAppAdmin(actor.userId))) throw new AdminForbiddenError();
}
