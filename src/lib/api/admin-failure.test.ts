// @vitest-environment node
import { describe, expect, it } from "vitest";
import { adminFailure } from "./admin-failure";
import { ApiClientError } from "./client";

function apiError(status: number, code: string, stale?: true): ApiClientError {
  return new ApiClientError(status, code, "Refused.", undefined, undefined, undefined, undefined, stale);
}

describe("adminFailure", () => {
  it.each([
    [401, "unauthenticated", "/sign-in"],
    [403, "mfa_enrollment_required", "/mfa-enrollment"],
  ])("answers signed-out for %i %s", (status, code, path) => {
    const error = apiError(status, code);
    expect(adminFailure(error)).toEqual({ kind: "signed-out", path, error });
  });

  it.each([
    ["forbidden", apiError(403, "forbidden")],
    ["stale", apiError(409, "conflict", true)],
    ["conflict", apiError(409, "conflict")],
    ["not-found", apiError(404, "not_found")],
    ["invalid", apiError(422, "validation_failed")],
    ["unavailable", apiError(503, "retry_later")],
    ["other", apiError(500, "server_error")],
    ["other", apiError(0, "network_error")],
    ["other", apiError(409, "confirmation_required")],
    ["other", apiError(403, "csrf_failed")],
    ["other", apiError(404, "server_error")],
    ["other", apiError(409, "confirmation_required", true)],
  ])("answers %s with the API error", (kind, error) => {
    expect(adminFailure(error)).toEqual({ kind, error });
  });

  it.each([new Error("boom"), "boom", undefined])("answers unexpected for %s", (thrown) => {
    expect(adminFailure(thrown)).toEqual({ kind: "unexpected" });
  });
});
