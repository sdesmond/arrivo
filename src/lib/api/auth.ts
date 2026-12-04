import "server-only";
import { auth } from "@/auth";
import type { Actor } from "@/data/types";
import { isAppAdmin } from "@/lib/app-roles";
import { AdminForbiddenError, ApiError } from "./errors";
/**
 * Resolves the signed-in caller. A session still owing MFA enrollment is refused unless the route opts in with
 * `allowEnrollment`, which only the two enrollment endpoints do.
 */
export async function requireApiUser({ allowEnrollment = false }: { allowEnrollment?: boolean } = {}): Promise<Actor> {
  const session = await auth();
  if (!session?.user?.id) throw new ApiError({ status: 401, code: "unauthenticated", message: "Sign in to continue." });
  if (session.user.mfaEnrollmentRequired && !allowEnrollment)
    throw new ApiError({
      status: 403,
      code: "mfa_enrollment_required",
      message: "Complete MFA enrollment to continue.",
    });
  const { sessionVersion } = session.user;
  return sessionVersion === undefined ? { userId: session.user.id } : { userId: session.user.id, sessionVersion };
}

/** Refuses a signed-in caller who is not an app admin; authority is read from the current database row. */
export async function requireApiAdmin(actor: Actor): Promise<void> {
  if (!(await isAppAdmin(actor.userId))) throw new AdminForbiddenError();
}
