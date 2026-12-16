// @vitest-environment node
import { expect, it } from "vitest";
import {
  accountSetupResultResponse,
  accountSetupStatusResponse,
  adminRecoveryCompletionResponse,
  adminRecoveryStatusResponse,
  passwordPolicyResponse,
  passwordResetCompletionResponse,
  passwordResetStatusResponse,
  sessionEndedResponse,
  signInResultResponse,
} from "./auth";

const policy = { minLength: 12, maxLength: 30, minUppercase: 1, minNumbers: 1, minSpecial: 0 };
const accepts = (response: { schema: { safeParse: (value: unknown) => { success: boolean } } }, body: unknown) =>
  response.schema.safeParse(body).success;

it("matches each sign-in result and rejects mixed fields", () => {
  const good = [
    { mfaRequired: false },
    { mfaRequired: false, sessionToken: "token", deviceToken: "device" },
    { mfaRequired: true },
    { mfaRequired: true, mfaTicket: "ticket" },
  ];
  for (const body of good) expect(accepts(signInResultResponse, body)).toBe(true);
  const bad = [
    { mfaRequired: false, mfaTicket: "ticket" },
    { mfaRequired: true, sessionToken: "token", deviceToken: "device" },
    { mfaRequired: false, sessionToken: "token" },
    { mfaRequired: "no" },
  ];
  for (const body of bad) expect(accepts(signInResultResponse, body)).toBe(false);
});

it("matches the session-ended body", () => {
  expect(accepts(sessionEndedResponse, { signedOut: true, redirectTo: "/sign-in" })).toBe(true);
  expect(accepts(sessionEndedResponse, { signedOut: false, redirectTo: "/sign-in" })).toBe(false);
  expect(accepts(sessionEndedResponse, { signedOut: true, redirectTo: "/sign-in", extra: 1 })).toBe(false);
});

it("matches the password policy", () => {
  expect(accepts(passwordPolicyResponse, policy)).toBe(true);
  expect(accepts(passwordPolicyResponse, { ...policy, minLength: 1.5 })).toBe(false);
  expect(accepts(passwordPolicyResponse, { ...policy, extra: 1 })).toBe(false);
});

it("matches each setup, recovery and reset state", () => {
  expect(accepts(accountSetupStatusResponse, { state: "ready", username: "ada", policy })).toBe(true);
  expect(accepts(accountSetupStatusResponse, { state: "sign_out_required" })).toBe(true);
  expect(accepts(accountSetupStatusResponse, { state: "unavailable" })).toBe(true);
  expect(accepts(accountSetupStatusResponse, { state: "unavailable", username: "ada" })).toBe(false);
  expect(accepts(accountSetupStatusResponse, { state: "ready", username: "ada" })).toBe(false);
  expect(accepts(accountSetupResultResponse, { signedIn: false })).toBe(true);

  expect(accepts(adminRecoveryStatusResponse, { state: "ready", policy, secret: "s", qrDataUrl: "data:" })).toBe(true);
  expect(accepts(adminRecoveryStatusResponse, { state: "unavailable" })).toBe(true);
  expect(accepts(adminRecoveryStatusResponse, { state: "ready", policy })).toBe(false);
  expect(accepts(adminRecoveryCompletionResponse, { recoveryCodes: ["a", "b"] })).toBe(true);
  expect(accepts(adminRecoveryCompletionResponse, { recoveryCodes: [1] })).toBe(false);

  expect(accepts(passwordResetStatusResponse, { state: "ready", policy })).toBe(true);
  expect(accepts(passwordResetStatusResponse, { state: "unavailable" })).toBe(true);
  expect(accepts(passwordResetStatusResponse, { state: "ready" })).toBe(false);
  expect(accepts(passwordResetCompletionResponse, { reset: true })).toBe(true);
  expect(accepts(passwordResetCompletionResponse, { reset: false })).toBe(false);
});
