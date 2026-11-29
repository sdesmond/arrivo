import { describe, expect, it } from "vitest";
import { authRedirectPath } from "./auth-redirect";
import { ApiClientError } from "./client";

describe("authRedirectPath", () => {
  it.each([
    [401, "unauthenticated", "/sign-in"],
    [403, "mfa_enrollment_required", "/mfa-enrollment"],
  ])("sends a %i %s response to %s", (status, code, path) => {
    expect(authRedirectPath(new ApiClientError(status, code, "Denied"))).toBe(path);
  });

  it.each([
    ["another API error", new ApiClientError(403, "forbidden", "Denied")],
    ["a plain error carrying an auth code", Object.assign(new Error("Denied"), { code: "unauthenticated" })],
    ["nothing", undefined],
  ])("has no destination for %s", (_name, error) => {
    expect(authRedirectPath(error)).toBeUndefined();
  });
});
