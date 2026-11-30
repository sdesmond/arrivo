import { ApiClientError } from "./client";

/** Where a lost session sends the user; undefined for every other failure. */
export function authRedirectPath(error: unknown): string | undefined {
  if (!(error instanceof ApiClientError)) return undefined;
  if (error.code === "unauthenticated") return "/sign-in";
  if (error.code === "mfa_enrollment_required") return "/mfa-enrollment";
  return undefined;
}
