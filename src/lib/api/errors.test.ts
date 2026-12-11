import { afterEach, expect, it, vi } from "vitest";
import {
  AdminForbiddenError,
  AdminUnavailableError,
  ApiError,
  errorResponse,
  LockedOutError,
  OriginUnavailableError,
} from "./errors";
import { DEFAULT_PASSWORD_POLICY } from "@/data/types";
import { TripForbiddenError, TripNotFoundError } from "@/lib/services/trip-access";
import { ConflictError } from "@/lib/services/conflict-error";
import { VersionMismatchError } from "@/lib/services/version-mismatch-error";
import { ConfirmationRequiredError } from "@/lib/services/confirmation-required-error";
import { ValidationFailedError } from "@/lib/services/validation-failed-error";
import { RateLimitError } from "@/lib/rate-limit";
import { RequestDeadlineError } from "@/lib/services/request-deadline-error";
import { UploadInvalidError, UploadTooLargeError } from "@/lib/upload-policy";
import { z } from "zod";
it("reports an invalid upload against the file field", async () => {
  const body = await errorResponse(new UploadInvalidError("File contents mismatch.")).json();
  expect(body.error.fields).toEqual({ file: ["File contents mismatch."] });
  expect(body.error.message).toBe("File contents mismatch.");
});
it.each([
  [new TripNotFoundError(), 404, "not_found"],
  [new TripForbiddenError("editor"), 403, "forbidden"],
  [new ConflictError("Reused ID."), 409, "conflict"],
  [new VersionMismatchError("This event changed since it was loaded."), 412, "version_mismatch"],
  [new ConfirmationRequiredError("Confirm first."), 409, "confirmation_required"],
  [new ValidationFailedError("Max trip length is 45 days."), 422, "validation_failed"],
  [new UploadTooLargeError("File is too large. Max 25.0 MB."), 413, "payload_too_large"],
  [new UploadInvalidError("Unsupported file type."), 422, "validation_failed"],
  [new RateLimitError(12), 429, "rate_limited"],
  [new LockedOutError("Too many attempts. Try again in 1 minute.", 12), 429, "locked_out"],
  [new RequestDeadlineError(), 503, "deadline_exceeded"],
  [new AdminForbiddenError(), 403, "forbidden"],
  [new AdminUnavailableError("app-unavailable"), 503, "app_unavailable"],
  [new AdminUnavailableError("retry"), 503, "retry_later"],
  [new OriginUnavailableError("Set NEXTAUTH_URL."), 503, "origin_unavailable"],
  [new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }), 401, "unauthenticated"],
  [
    new ApiError({ status: 403, code: "mfa_enrollment_required", message: "Enroll MFA." }),
    403,
    "mfa_enrollment_required",
  ],
  [new ApiError({ status: 400, code: "bad_request", message: "Invalid JSON." }), 400, "bad_request"],
  [new Error("private SQL"), 500, "server_error"],
] as const)("maps %s to no-store status %s code %s without internals", async (error, status, code) => {
  const response = errorResponse(error);
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = await response.json();
  expect(body.error.code).toBe(code);
  expect(JSON.stringify(body)).not.toContain("private SQL");
  if (status === 429) expect(response.headers.get("retry-after")).toBe("12");
  if (code === "forbidden" && error instanceof TripForbiddenError) expect(body.error.requiredRole).toBe("editor");
});
it("returns validation fields", async () => {
  const parsed = z.object({ isChecked: z.boolean() }).safeParse({ isChecked: "no" });
  if (parsed.success) throw new Error("expected validation error");
  const response = errorResponse(parsed.error);
  expect(response.status).toBe(422);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect((await response.json()).error.fields.isChecked).toBeDefined();
});

it("keeps the message of the transport-neutral errors and the optional fields", async () => {
  const confirmation = await errorResponse(new ConfirmationRequiredError("Confirm first.")).json();
  expect(confirmation.error).toEqual({ code: "confirmation_required", message: "Confirm first." });
  const withPayload = await errorResponse(
    new ConfirmationRequiredError("Confirm first.", { removedDates: ["2026-08-02"] })
  ).json();
  expect(withPayload.error).toEqual({
    code: "confirmation_required",
    message: "Confirm first.",
    confirmation: { removedDates: ["2026-08-02"] },
  });
  const plain = await errorResponse(new ValidationFailedError("Max trip length is 45 days.")).json();
  expect(plain.error).toEqual({ code: "validation_failed", message: "Max trip length is 45 days." });
  const withFields = await errorResponse(new ValidationFailedError("Bad.", { days: ["Too many."] })).json();
  expect(withFields.error.fields).toEqual({ days: ["Too many."] });
});

it("sends the retry delay of a lockout and its message", async () => {
  const response = errorResponse(new LockedOutError("Too many attempts. Try again in 15 minutes.", 900));
  expect(response.headers.get("retry-after")).toBe("900");
  expect((await response.json()).error).toEqual({
    code: "locked_out",
    message: "Too many attempts. Try again in 15 minutes.",
  });
});

it("carries the password policy a refused password broke, and omits it otherwise", async () => {
  const refused = await errorResponse(
    new ApiError({
      status: 422,
      code: "validation_failed",
      message: "Too short.",
      fields: { newPassword: ["Too short."] },
      policy: DEFAULT_PASSWORD_POLICY,
    })
  ).json();
  expect(refused.error.policy).toEqual(DEFAULT_PASSWORD_POLICY);
  const plain = await errorResponse(new ApiError({ status: 422, code: "validation_failed", message: "Bad." })).json();
  expect(plain.error).not.toHaveProperty("policy");
});

afterEach(() => vi.restoreAllMocks());
it("logs only a sanitized unexpected error name", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  errorResponse(new TypeError("SELECT private identifiers"));
  expect(log).toHaveBeenLastCalledWith("[api] Unexpected error:", "TypeError");
  const error = new Error("SQL user secret");
  error.name = "DatabaseError private-id";
  errorResponse(error);
  expect(log).toHaveBeenLastCalledWith("[api] Unexpected error:", "Error");
  errorResponse("private primitive");
  expect(log).toHaveBeenLastCalledWith("[api] Unexpected error:", "UnknownError");
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/SELECT|identifiers|private|SQL|secret/);
});

it("serializes the stale deletion flag only when set", async () => {
  const stale = new ApiError({ status: 409, code: "conflict", message: "Trips changed.", stale: true });
  expect(await errorResponse(stale).json()).toEqual({
    error: { code: "conflict", message: "Trips changed.", stale: true },
  });
  expect(await errorResponse(new ConflictError("Other conflict.")).json()).toEqual({
    error: { code: "conflict", message: "Other conflict." },
  });
});

it("answers a non-admin with 403 forbidden and no required role", async () => {
  const response = errorResponse(new AdminForbiddenError());
  expect(response.status).toBe(403);
  const body = await response.json();
  expect(body.error.code).toBe("forbidden");
  expect(body.error).not.toHaveProperty("requiredRole");
});
