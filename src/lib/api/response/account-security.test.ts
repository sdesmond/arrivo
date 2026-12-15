// @vitest-environment node
import { expect, it } from "vitest";
import {
  mfaEnrollmentConfirmedResponse,
  mfaEnrollmentStartResponse,
  recoveryCodesIssuedResponse,
  sessionListResponse,
} from "./account-security";

const accepts = (response: { schema: { safeParse: (value: unknown) => { success: boolean } } }, body: unknown) =>
  response.schema.safeParse(body).success;

const session = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  label: "Chrome on Windows",
  client: "web",
  lastUsedAt: "2026-08-02T10:00:00.000Z",
  isCurrent: true,
};

it("matches the session list, empty and full", () => {
  expect(accepts(sessionListResponse, [])).toBe(true);
  expect(accepts(sessionListResponse, [session, { ...session, client: "app", isCurrent: false }])).toBe(true);
});

it.each([
  [[{ ...session, client: "tv" }]],
  [[{ ...session, tokenHash: "x" }]],
  [[{ ...session, lastUsedAt: "soon" }]],
  [{ sessions: [] }],
])("rejects session list %j", (body) => {
  expect(accepts(sessionListResponse, body)).toBe(false);
});

it("matches the MFA enrollment and recovery code bodies", () => {
  expect(accepts(mfaEnrollmentStartResponse, { secret: "ABC", qrDataUrl: "data:image/png;base64,AA" })).toBe(true);
  expect(accepts(mfaEnrollmentStartResponse, { secret: "ABC" })).toBe(false);
  const confirmed = { signedOut: true, redirectTo: "/sign-in", recoveryCodes: ["a", "b"] };
  expect(accepts(mfaEnrollmentConfirmedResponse, confirmed)).toBe(true);
  expect(accepts(mfaEnrollmentConfirmedResponse, { signedOut: true, redirectTo: "/sign-in" })).toBe(false);
  expect(accepts(recoveryCodesIssuedResponse, { recoveryCodes: ["a"] })).toBe(true);
  expect(accepts(recoveryCodesIssuedResponse, { recoveryCodes: ["a"], extra: 1 })).toBe(false);
});
