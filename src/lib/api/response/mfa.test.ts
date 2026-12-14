// @vitest-environment node
import { expect, it } from "vitest";
import { mfaStatusResponse } from "./mfa";

it.each([
  { enabled: false, recoveryCodesRemaining: 0 },
  { enabled: true, enabledAt: "2026-01-02T03:04:05.000Z", recoveryCodesRemaining: 7 },
])("matches %j", (body) => {
  expect(mfaStatusResponse.schema.safeParse(body).success).toBe(true);
});

it.each([
  { enabled: true },
  { enabled: false, recoveryCodesRemaining: -1 },
  { enabled: true, enabledAt: "yesterday", recoveryCodesRemaining: 1 },
  { enabled: false, recoveryCodesRemaining: 0, secret: "x" },
])("rejects %j", (body) => {
  expect(mfaStatusResponse.schema.safeParse(body).success).toBe(false);
});
