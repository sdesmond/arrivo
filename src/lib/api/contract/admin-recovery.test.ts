// @vitest-environment node
import { expect, it } from "vitest";
import { completeAdminRecovery, getAdminRecovery } from "./admin-recovery";

it("defines the cookie-only status endpoint", () => {
  expect(getAdminRecovery).toMatchObject({ method: "GET", path: "/api/v1/admin-recovery" });
  expect(getAdminRecovery.body.safeParse({}).success).toBe(true);
  expect(getAdminRecovery.body.safeParse({ token: "forged" }).success).toBe(false);
});

it("only accepts web password, confirmation, and code fields, leaving their validation to the service", () => {
  expect(completeAdminRecovery).toMatchObject({ method: "POST", path: "/api/v1/admin-recovery/complete" });
  const body = { client: "web", password: "", confirmPassword: "", code: "" };
  expect(completeAdminRecovery.body.safeParse(body).success).toBe(true);
  expect(completeAdminRecovery.body.safeParse({ ...body, client: "ios" }).success).toBe(false);
  expect(completeAdminRecovery.body.safeParse({ ...body, token: "forged" }).success).toBe(false);
  expect(completeAdminRecovery.body.safeParse({ ...body, code: undefined }).success).toBe(false);
});
