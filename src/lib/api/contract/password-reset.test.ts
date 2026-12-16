// @vitest-environment node
import { expect, it } from "vitest";
import { completePasswordReset, getPasswordReset } from "./password-reset";

it("defines the cookie-only status endpoint", () => {
  expect(getPasswordReset).toMatchObject({ method: "GET", path: "/api/v1/password-reset" });
  expect(getPasswordReset.body.safeParse({}).success).toBe(true);
  expect(getPasswordReset.body.safeParse({ token: "forged" }).success).toBe(false);
});

it("only accepts web password and confirmation fields, leaving their validation to the service", () => {
  expect(completePasswordReset).toMatchObject({ method: "POST", path: "/api/v1/password-reset/complete" });
  const body = { client: "web", password: "", confirmPassword: "" };
  expect(completePasswordReset.body.safeParse(body).success).toBe(true);
  expect(completePasswordReset.body.safeParse({ ...body, client: "ios" }).success).toBe(false);
  expect(completePasswordReset.body.safeParse({ ...body, token: "forged" }).success).toBe(false);
  expect(completePasswordReset.body.safeParse({ ...body, confirmPassword: undefined }).success).toBe(false);
});
