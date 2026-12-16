import { z } from "zod";
import type { CollaboratorRole, PasswordPolicy } from "@/data/types";
import { TripForbiddenError, TripNotFoundError } from "@/lib/services/trip-access";
import { ConflictError } from "@/lib/services/conflict-error";
import { VersionMismatchError } from "@/lib/services/version-mismatch-error";
import { ConfirmationRequiredError } from "@/lib/services/confirmation-required-error";
import { ValidationFailedError } from "@/lib/services/validation-failed-error";
import { RateLimitError } from "@/lib/rate-limit";
import { RequestDeadlineError } from "@/lib/services/request-deadline-error";
import { UploadInvalidError, UploadTooLargeError } from "@/lib/upload-policy";
export interface ApiErrorOptions {
  status: number;
  code: string;
  message: string;
  fields?: Record<string, string[]>;
  requiredRole?: CollaboratorRole;
  confirmation?: unknown;
  /** The rules a refused password broke, so a client can redraw its checklist. */
  policy?: PasswordPolicy;
  stale?: true;
}
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string[]>;
  readonly requiredRole?: CollaboratorRole;
  readonly confirmation?: unknown;
  readonly policy?: PasswordPolicy;
  readonly stale?: true;
  constructor({ status, code, message, fields, requiredRole, confirmation, policy, stale }: ApiErrorOptions) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.requiredRole = requiredRole;
    this.confirmation = confirmation;
    this.policy = policy;
    this.stale = stale;
  }
}
/** A signed-in caller without the app admin role: 403 `forbidden`, with no `requiredRole` (that names a trip role). */
export class AdminForbiddenError extends Error {
  constructor(message = "Admin access is required.") {
    super(message);
    this.name = "AdminForbiddenError";
  }
}
/**
 * An admin operation the store could not start: the app is not set up yet (`app-unavailable`, 503 `app_unavailable`) or
 * it was busy (`retry`, 503 `retry_later`). Nothing was changed either way. Shared by every admin endpoint.
 */
export class AdminUnavailableError extends Error {
  constructor(readonly reason: "app-unavailable" | "retry") {
    super(
      reason === "app-unavailable"
        ? "Arrivo isn't set up yet. Nothing was changed."
        : "Arrivo was busy. Nothing was changed. Try again."
    );
    this.name = "AdminUnavailableError";
  }
}
/** No trusted link origin is configured, so no setup or recovery link can be built: 503 `origin_unavailable`. */
export class OriginUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OriginUnavailableError";
  }
}
/** An account lockout (too many failed attempts): 429 `locked_out`, unlike `rate_limited`, which is a request budget. */
export class LockedOutError extends Error {
  constructor(
    message: string,
    readonly retryAfterSeconds: number
  ) {
    super(message);
    this.name = "LockedOutError";
  }
}
export function errorResponse(error: unknown): Response {
  let failure: ApiError;
  let retryAfter: number | undefined;
  if (error instanceof ApiError) failure = error;
  else if (error instanceof TripNotFoundError)
    failure = new ApiError({ status: 404, code: "not_found", message: error.message });
  else if (error instanceof ConflictError)
    failure = new ApiError({ status: 409, code: "conflict", message: error.message });
  else if (error instanceof VersionMismatchError)
    failure = new ApiError({ status: 412, code: "version_mismatch", message: error.message });
  else if (error instanceof ConfirmationRequiredError)
    failure = new ApiError({
      status: 409,
      code: "confirmation_required",
      message: error.message,
      confirmation: error.confirmation,
    });
  else if (error instanceof ValidationFailedError)
    failure = new ApiError({ status: 422, code: "validation_failed", message: error.message, fields: error.fields });
  else if (error instanceof UploadTooLargeError)
    failure = new ApiError({ status: 413, code: "payload_too_large", message: error.message });
  else if (error instanceof UploadInvalidError)
    failure = new ApiError({
      status: 422,
      code: "validation_failed",
      message: error.message,
      fields: { file: [error.message] },
    });
  else if (error instanceof TripForbiddenError)
    failure = new ApiError({
      status: 403,
      code: "forbidden",
      message: error.message,
      requiredRole: error.requiredRole,
    });
  else if (error instanceof AdminForbiddenError)
    failure = new ApiError({ status: 403, code: "forbidden", message: error.message });
  else if (error instanceof AdminUnavailableError)
    failure = new ApiError({
      status: 503,
      code: error.reason === "app-unavailable" ? "app_unavailable" : "retry_later",
      message: error.message,
    });
  else if (error instanceof OriginUnavailableError)
    failure = new ApiError({ status: 503, code: "origin_unavailable", message: error.message });
  else if (error instanceof RequestDeadlineError)
    failure = new ApiError({ status: 503, code: "deadline_exceeded", message: error.message });
  else if (error instanceof RateLimitError) {
    failure = new ApiError({ status: 429, code: "rate_limited", message: error.message });
    retryAfter = error.retryAfterSeconds;
  } else if (error instanceof LockedOutError) {
    failure = new ApiError({ status: 429, code: "locked_out", message: error.message });
    retryAfter = error.retryAfterSeconds;
  } else if (error instanceof z.ZodError) {
    const fields: Record<string, string[]> = {};
    for (const issue of error.issues) {
      const field = issue.path.join(".") || "body";
      (fields[field] ??= []).push(issue.message);
    }
    failure = new ApiError({ status: 422, code: "validation_failed", message: "Check the submitted fields.", fields });
  } else {
    const knownNames = [
      "Error",
      "TypeError",
      "RangeError",
      "SyntaxError",
      "ReferenceError",
      "URIError",
      "EvalError",
      "AggregateError",
    ];
    const errorName =
      error instanceof Error ? (knownNames.includes(error.name) ? error.name : "Error") : "UnknownError";
    console.error("[api] Unexpected error:", errorName);
    failure = new ApiError({ status: 500, code: "server_error", message: "Something went wrong. Try again." });
  }
  return Response.json(
    {
      error: {
        code: failure.code,
        message: failure.message,
        ...(failure.fields ? { fields: failure.fields } : {}),
        ...(failure.requiredRole ? { requiredRole: failure.requiredRole } : {}),
        ...(failure.confirmation === undefined ? {} : { confirmation: failure.confirmation }),
        ...(failure.policy ? { policy: failure.policy } : {}),
        ...(failure.stale ? { stale: true } : {}),
      },
    },
    {
      status: failure.status,
      headers: { "Cache-Control": "no-store", ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}) },
    }
  );
}
