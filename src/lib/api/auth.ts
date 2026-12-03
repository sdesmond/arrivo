import "server-only";
import { auth } from "@/auth";
import type { Actor } from "@/data/types";
import { ApiError } from "./errors";
/**
 * Resolves the signed-in caller. A session still owing MFA enrollment is refused unless the route opts in with
 * `allowEnrollment`, which only the two enrollment endpoints do.
 */
export async function requireApiUser({ allowEnrollment = false }: { allowEnrollment?: boolean } = {}): Promise<Actor> {
  const session = await auth();
  if (!session?.user?.id) throw new ApiError(401, "unauthenticated", "Sign in to continue.");
  if (session.user.mfaEnrollmentRequired && !allowEnrollment)
    throw new ApiError(403, "mfa_enrollment_required", "Complete MFA enrollment to continue.");
  const { sessionVersion } = session.user;
  return sessionVersion === undefined ? { userId: session.user.id } : { userId: session.user.id, sessionVersion };
}
