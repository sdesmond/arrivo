import { expect, it } from "vitest";
import { SIGN_IN_PASSWORD_MAX_LENGTH } from "@/lib/validation-limits";
import {
  changePassword,
  confirmMfaEnrollment,
  deleteAccount,
  disableMfa,
  regenerateRecoveryCodes,
  removeTrustedDevice,
  signOutEverywhere,
  startMfaEnrollment,
} from "./account-security";

it("declares DELETE /api/v1/me/sessions with an empty strict body", () => {
  expect(signOutEverywhere.method).toBe("DELETE");
  expect(signOutEverywhere.path).toBe("/api/v1/me/sessions");
  expect(signOutEverywhere.body.safeParse({}).success).toBe(true);
  expect(signOutEverywhere.body.safeParse({ everything: true }).success).toBe(false);
  expect(signOutEverywhere.params.safeParse({}).success).toBe(true);
});

it("declares DELETE /api/v1/me/devices/:id, answering 200 or 204", () => {
  expect(removeTrustedDevice.method).toBe("DELETE");
  expect(removeTrustedDevice.path).toBe("/api/v1/me/devices/:id");
  expect(removeTrustedDevice.noContentWhenNull).toBe(true);
  expect(removeTrustedDevice.status).toBeUndefined();
  expect(removeTrustedDevice.params.parse({ id: "11111111-1111-4111-8111-11111111111A" })).toEqual({
    id: "11111111-1111-4111-8111-11111111111a",
  });
  expect(removeTrustedDevice.params.safeParse({ id: "device-1" }).success).toBe(false);
  expect(removeTrustedDevice.params.safeParse({}).success).toBe(false);
  expect(removeTrustedDevice.body.safeParse({}).success).toBe(true);
  expect(removeTrustedDevice.body.safeParse({ force: true }).success).toBe(false);
});

it("declares PUT /api/v1/me/password with a strict two-password body", () => {
  expect(changePassword.method).toBe("PUT");
  expect(changePassword.path).toBe("/api/v1/me/password");
  expect(changePassword.params.safeParse({}).success).toBe(true);
  const valid = { currentPassword: "old-password", newPassword: "new-password" };
  expect(changePassword.body.safeParse(valid).success).toBe(true);
  expect(changePassword.body.safeParse({ ...valid, extra: true }).success).toBe(false);
  expect(changePassword.body.safeParse({ currentPassword: "old-password" }).success).toBe(false);
  expect(changePassword.body.safeParse({ ...valid, newPassword: 12345678 }).success).toBe(false);
});

it("refuses an empty password naming its field, and one past the sign-in cap", () => {
  const empty = changePassword.body.safeParse({ currentPassword: "", newPassword: "" });
  expect(empty.success).toBe(false);
  expect(empty.error?.issues.map((issue) => [issue.path[0], issue.message])).toEqual([
    ["currentPassword", "Enter your current password."],
    ["newPassword", "Enter a new password."],
  ]);
  const atCap = "x".repeat(SIGN_IN_PASSWORD_MAX_LENGTH);
  expect(changePassword.body.safeParse({ currentPassword: atCap, newPassword: atCap }).success).toBe(true);
  expect(changePassword.body.safeParse({ currentPassword: atCap + "x", newPassword: "new-password" }).success).toBe(
    false
  );
  expect(changePassword.body.safeParse({ currentPassword: "old-password", newPassword: atCap + "x" }).success).toBe(
    false
  );
});

it("declares POST /api/v1/me/mfa with an empty strict body", () => {
  expect(startMfaEnrollment.method).toBe("POST");
  expect(startMfaEnrollment.path).toBe("/api/v1/me/mfa");
  expect(startMfaEnrollment.params.safeParse({}).success).toBe(true);
  expect(startMfaEnrollment.body.safeParse({}).success).toBe(true);
  expect(startMfaEnrollment.body.safeParse({ extra: 1 }).success).toBe(false);
});

it("declares POST /api/v1/me/mfa/confirm with a bounded strict code", () => {
  expect(confirmMfaEnrollment.method).toBe("POST");
  expect(confirmMfaEnrollment.path).toBe("/api/v1/me/mfa/confirm");
  expect(confirmMfaEnrollment.body.safeParse({ code: "123456" }).success).toBe(true);
  expect(confirmMfaEnrollment.body.safeParse({ code: "" }).success).toBe(false);
  expect(confirmMfaEnrollment.body.safeParse({ code: "1".repeat(33) }).success).toBe(false);
  expect(confirmMfaEnrollment.body.safeParse({ code: "123456", extra: true }).success).toBe(false);
  expect(confirmMfaEnrollment.body.safeParse({}).success).toBe(false);
  expect(confirmMfaEnrollment.body.safeParse({ code: 123456 }).success).toBe(false);
});

it.each([
  [regenerateRecoveryCodes, "/api/v1/me/mfa/recovery-codes"],
  [disableMfa, "/api/v1/me/mfa/disable"],
])("declares POST %# with a strict password and code body", (contract, path) => {
  expect(contract.method).toBe("POST");
  expect(contract.path).toBe(path);
  expect(contract.params.safeParse({}).success).toBe(true);
  const valid = { password: "pw", code: "123456" };
  expect(contract.body.safeParse(valid).success).toBe(true);
  expect(contract.body.safeParse({ ...valid, extra: true }).success).toBe(false);
  expect(contract.body.safeParse({ password: "pw" }).success).toBe(false);
  expect(contract.body.safeParse({ code: "123456" }).success).toBe(false);
  expect(contract.body.safeParse({ ...valid, code: 123456 }).success).toBe(false);
});

it.each([regenerateRecoveryCodes, disableMfa])("bounds the password and code of %# and names the field", (contract) => {
  const empty = contract.body.safeParse({ password: "", code: "" });
  expect(empty.error?.issues.map((issue) => [issue.path[0], issue.message])).toEqual([
    ["password", "Enter your password."],
    ["code", "Enter the code from your app."],
  ]);
  const atCap = "x".repeat(SIGN_IN_PASSWORD_MAX_LENGTH);
  expect(contract.body.safeParse({ password: atCap, code: "x".repeat(32) }).success).toBe(true);
  expect(contract.body.safeParse({ password: atCap + "x", code: "1" }).success).toBe(false);
  expect(contract.body.safeParse({ password: "pw", code: "x".repeat(33) }).success).toBe(false);
});

it("accepts bounded Unicode passwords and strict account deletion choices", () => {
  const tripId = "11111111-1111-4111-8111-111111111111";
  const newOwnerUserId = "22222222-2222-4222-8222-222222222222";
  const password = "🙂".repeat(SIGN_IN_PASSWORD_MAX_LENGTH);
  const choices = [
    { tripId, action: "delete" },
    { tripId, action: "transfer", newOwnerUserId },
  ];
  expect(deleteAccount).toMatchObject({ method: "POST", path: "/api/v1/me/delete" });
  expect(deleteAccount.body.parse({ password, choices })).toEqual({ password, choices });
  expect(deleteAccount.body.safeParse({ password, choices, extra: true }).success).toBe(false);
  expect(deleteAccount.body.safeParse({ password: password + "🙂", choices }).success).toBe(false);
  expect(
    deleteAccount.body.safeParse({ password, choices: [{ tripId, action: "delete", newOwnerUserId }] }).success
  ).toBe(false);
  expect(deleteAccount.body.safeParse({ password, choices: [{ tripId, action: "transfer" }] }).success).toBe(false);
  expect(deleteAccount.body.safeParse({ password, choices: [{ tripId: "bad", action: "delete" }] }).success).toBe(
    false
  );
});
