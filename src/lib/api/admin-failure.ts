import { authRedirectPath } from "./auth-redirect";
import { ApiClientError } from "./client";

type RefusalKind = "forbidden" | "stale" | "conflict" | "not-found" | "invalid" | "unavailable" | "other";

export type AdminFailure =
  | { kind: "signed-out"; path: string; error: ApiClientError }
  | { kind: RefusalKind; error: ApiClientError }
  | { kind: "unexpected" };

function refusalKind(error: ApiClientError): RefusalKind {
  if (error.status === 403 && error.code === "forbidden") return "forbidden";
  if (error.status === 409 && error.code === "conflict") return error.stale ? "stale" : "conflict";
  if (error.status === 404 && error.code === "not_found") return "not-found";
  if (error.status === 422) return "invalid";
  if (error.status === 503) return "unavailable";
  return "other";
}

/** Classifies what an admin request threw. Each caller keeps its own copy and effects. */
export function adminFailure(error: unknown): AdminFailure {
  if (!(error instanceof ApiClientError)) return { kind: "unexpected" };
  const path = authRedirectPath(error);
  return path ? { kind: "signed-out", path, error } : { kind: refusalKind(error), error };
}
