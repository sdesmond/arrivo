// @vitest-environment node
import { cookies } from "next/headers";
import { beforeEach, expect, it, vi } from "vitest";
import { ActivityEventType, DEFAULT_PASSWORD_POLICY } from "@/data/types";
import { PASSWORD_POLICY_UNAVAILABLE_ERROR } from "@/lib/password-policy";

const mocks = vi.hoisted(() => ({
  resolve: vi.fn(),
  complete: vi.fn(),
  record: vi.fn(),
  hash: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  readPolicy: vi.fn(),
}));
vi.mock("@/lib/password-reset-session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/password-reset-session")>()),
  resolvePasswordResetContext: mocks.resolve,
}));
vi.mock("@/lib/password-reset", () => ({ completePasswordReset: mocks.complete }));
vi.mock("@/lib/activity", () => ({ recordActivity: mocks.record }));
vi.mock("bcryptjs", () => ({ default: { hash: mocks.hash } }));
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/password-policy-store", () => ({ readPasswordPolicy: mocks.readPolicy }));

import { finishPasswordReset, getPasswordResetStatus } from "./password-reset";

const headers = new Headers({ "x-forwarded-proto": "https" });
const validPassword = "longenoughpassword";

function finish(password = validPassword, confirmPassword = password) {
  return finishPasswordReset({ client: "web", password, confirmPassword }, headers);
}

function expectCleared() {
  expect(mocks.set).toHaveBeenCalledWith("arrivo_password_reset", "", {
    path: "/api/v1/password-reset",
    maxAge: 0,
    httpOnly: true,
    sameSite: "lax",
    secure: true,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(cookies).mockResolvedValue({ get: mocks.get, set: mocks.set } as never);
  mocks.get.mockReturnValue({ value: "token" });
  mocks.resolve.mockResolvedValue({ status: "ready" });
  mocks.hash.mockResolvedValue("hash");
  mocks.readPolicy.mockResolvedValue(DEFAULT_PASSWORD_POLICY);
  mocks.complete.mockResolvedValue({ ok: true, userId: "user", username: "alex" });
});

it("returns current policy without consuming a submission attempt", async () => {
  await expect(getPasswordResetStatus(headers)).resolves.toEqual({ state: "ready", policy: DEFAULT_PASSWORD_POLICY });
  expect(mocks.resolve).toHaveBeenCalledWith("token", { headers, attempt: undefined });
  expect(mocks.set).not.toHaveBeenCalled();
});

it("answers unavailable and clears the missing cookie without loading rules", async () => {
  mocks.get.mockReturnValue(undefined);
  await expect(getPasswordResetStatus(headers)).resolves.toEqual({ state: "unavailable" });
  expectCleared();
  expect(mocks.readPolicy).not.toHaveBeenCalled();
});

it("answers 503 for status or completion when policy cannot be read, keeping the cookie", async () => {
  mocks.readPolicy.mockRejectedValue(new Error("db down"));
  for (const operation of [() => getPasswordResetStatus(headers), finish]) {
    await expect(operation()).rejects.toMatchObject({
      status: 503,
      code: "password_policy_unavailable",
      message: PASSWORD_POLICY_UNAVAILABLE_ERROR,
    });
  }
  expect(mocks.set).not.toHaveBeenCalled();
  expect(mocks.hash).not.toHaveBeenCalled();
  expect(mocks.complete).not.toHaveBeenCalled();
  expect(mocks.record).not.toHaveBeenCalled();
});

it("answers 404 for unusable links before loading rules or writing", async () => {
  mocks.resolve.mockResolvedValue({ status: "unavailable" });
  await expect(finish()).rejects.toMatchObject({ status: 404, code: "not_found" });
  expect(mocks.resolve).toHaveBeenCalledWith("token", { headers, attempt: "submit" });
  expectCleared();
  expect(mocks.readPolicy).not.toHaveBeenCalled();
  expect(mocks.hash).not.toHaveBeenCalled();
  expect(mocks.complete).not.toHaveBeenCalled();
});

it("rejects confirmation and changed password policy before hashing and keeps the link", async () => {
  await expect(finish(validPassword, "different")).rejects.toMatchObject({
    status: 422,
    fields: { confirmPassword: ["Passwords do not match."] },
    policy: DEFAULT_PASSWORD_POLICY,
  });
  const policy = { ...DEFAULT_PASSWORD_POLICY, minSpecial: 2 };
  mocks.readPolicy.mockResolvedValue(policy);
  await expect(finish()).rejects.toMatchObject({
    status: 422,
    fields: { password: ["Password must be 8 to 20 characters, with at least 2 special characters."] },
    policy,
  });
  expect(mocks.set).not.toHaveBeenCalled();
  expect(mocks.hash).not.toHaveBeenCalled();
  expect(mocks.complete).not.toHaveBeenCalled();
});

it("keeps the link when a write can be retried", async () => {
  mocks.complete.mockResolvedValue({ ok: false, reason: "retry" });
  await expect(finish()).rejects.toMatchObject({ status: 503, message: "Something went wrong. Try again." });
  expect(mocks.set).not.toHaveBeenCalled();
  expect(mocks.record).not.toHaveBeenCalled();
});

it("clears the cookie when the guarded write finds the link no longer usable", async () => {
  mocks.complete.mockResolvedValue({ ok: false, reason: "unavailable" });
  await expect(finish()).rejects.toMatchObject({ status: 404, code: "not_found" });
  expectCleared();
  expect(mocks.record).not.toHaveBeenCalled();
});

it("commits the reset and audits only the account identity after the write", async () => {
  await expect(finish()).resolves.toEqual({ reset: true });
  expect(mocks.complete).toHaveBeenCalledWith(expect.anything(), { token: "token", passwordHash: "hash" });
  expectCleared();
  expect(mocks.record).toHaveBeenCalledWith({
    type: ActivityEventType.PasswordResetCompleted,
    actor: { id: "user", username: "alex" },
  });
  expect(mocks.record.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.complete.mock.invocationCallOrder[0]);
});
