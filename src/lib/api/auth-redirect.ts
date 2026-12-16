import { ApiClientError } from "./client";

/** Where a lost session sends the user; undefined for every other failure. */
export function authRedirectPath(error: unknown): string | undefined {
  if (!(error instanceof ApiClientError)) return undefined;
  if (error.code === "unauthenticated") return "/sign-in";
  if (error.code === "mfa_enrollment_required") return "/mfa-enrollment";
  return undefined;
}

/** Where an ended session sends the user: the `redirectTo` of a `{ signedOut: true }` result, if it stays on this site. */
export function sessionEndedPath(result: unknown): string | undefined {
  if (result === null || typeof result !== "object") return undefined;
  const { signedOut, redirectTo } = result as { signedOut?: unknown; redirectTo?: unknown };
  if (signedOut !== true || typeof redirectTo !== "string") return undefined;
  return redirectTo.startsWith("/") && !redirectTo.startsWith("//") ? redirectTo : undefined;
}
