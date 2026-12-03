import { expect, it } from "vitest";
import { signOutEverywhere } from "./account-security";

it("declares DELETE /api/v1/me/sessions with an empty strict body", () => {
  expect(signOutEverywhere.method).toBe("DELETE");
  expect(signOutEverywhere.path).toBe("/api/v1/me/sessions");
  expect(signOutEverywhere.body.safeParse({}).success).toBe(true);
  expect(signOutEverywhere.body.safeParse({ everything: true }).success).toBe(false);
  expect(signOutEverywhere.params.safeParse({}).success).toBe(true);
});
