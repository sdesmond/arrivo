// @vitest-environment node
import { cookies } from "next/headers";
import { beforeEach, expect, it, vi } from "vitest";
import { ActivityEventType, DEFAULT_PASSWORD_POLICY } from "@/data/types";
import { PASSWORD_POLICY_UNAVAILABLE_ERROR } from "@/lib/password-policy";

const mocks = vi.hoisted(() => ({
  resolve: vi.fn(),
  complete: vi.fn(),
  enroll: vi.fn(),
  qr: vi.fn(),
  record: vi.fn(),
  hash: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  readPolicy: vi.fn(),
}));
vi.mock("@/lib/admin-recovery-session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin-recovery-session")>()),
  resolveAdminRecoveryContext: mocks.resolve,
}));
vi.mock("@/lib/admin-recovery-completion", () => ({
  completeAdminRecovery: mocks.complete,
  startAdminRecoveryEnrollment: mocks.enroll,
}));
vi.mock("qrcode", () => ({ default: { toDataURL: mocks.qr } }));
vi.mock("@/lib/activity", () => ({ recordActivity: mocks.record }));
vi.mock("bcryptjs", () => ({ default: { hash: mocks.hash } }));
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/password-policy-store", () => ({ readPasswordPolicy: mocks.readPolicy }));

import { finishAdminRecovery, getAdminRecoveryStatus } from "./admin-recovery";

const headers = new Headers({ "x-forwarded-proto": "https" });
const validPassword = "longenoughpassword";

function finish(password = validPassword, confirmPassword = password, code = "123456") {
  return finishAdminRecovery({ client: "web", password, confirmPassword, code }, headers);
}

function expectCleared() {
  expect(mocks.set).toHaveBeenCalledWith("arrivo_admin_recovery", "", {
    path: "/api/v1/admin-recovery",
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
  mocks.enroll.mockResolvedValue({ ok: true, username: "alex", secret: "PENDING" });
  mocks.qr.mockResolvedValue("data:image/png;base64,abc");
  mocks.resolve.mockResolvedValue({ status: "ready" });
  mocks.hash.mockResolvedValue("hash");
  mocks.readPolicy.mockResolvedValue(DEFAULT_PASSWORD_POLICY);
  mocks.complete.mockResolvedValue({ ok: true, userId: "user", username: "alex", recoveryCodes: ["aaaaa-bbbbb"] });
});

it("returns current policy without consuming a submission attempt", async () => {
  await expect(getAdminRecoveryStatus(headers)).resolves.toEqual({
    state: "ready",
    policy: DEFAULT_PASSWORD_POLICY,
    secret: "PENDING",
    qrDataUrl: "data:image/png;base64,abc",
  });
  expect(mocks.resolve).toHaveBeenCalledWith("token", { headers, attempt: undefined });
  expect(mocks.set).not.toHaveBeenCalled();
});

it("answers unavailable and clears the missing cookie without loading rules", async () => {
  mocks.get.mockReturnValue(undefined);
  mocks.resolve.mockResolvedValue({ status: "unavailable" });
  await expect(getAdminRecoveryStatus(headers)).resolves.toEqual({ state: "unavailable" });
  expectCleared();
  expect(mocks.readPolicy).not.toHaveBeenCalled();
});

it("answers 503 for status or completion when policy cannot be read, keeping the cookie", async () => {
  mocks.readPolicy.mockRejectedValue(new Error("db down"));
  for (const operation of [() => getAdminRecoveryStatus(headers), finish]) {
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

it("completes recovery and audits only the account identity after the write", async () => {
  await expect(finish()).resolves.toEqual({ recoveryCodes: ["aaaaa-bbbbb"] });
  expect(mocks.complete).toHaveBeenCalledWith(expect.anything(), {
    token: "token",
    passwordHash: "hash",
    code: "123456",
  });
  expectCleared();
  expect(mocks.record).toHaveBeenCalledWith({
    type: ActivityEventType.AdminRecoveryCompleted,
    actor: { id: "user", username: "alex" },
  });
  expect(mocks.record.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.complete.mock.invocationCallOrder[0]);
});

it.each(["needs-key", "retry"])("keeps the cookie when enrollment reports %s", async (reason) => {
  mocks.enroll.mockResolvedValue({ ok: false, reason });
  await expect(getAdminRecoveryStatus(headers)).rejects.toMatchObject({ status: 503 });
  expect(mocks.set).not.toHaveBeenCalled();
  expect(mocks.qr).not.toHaveBeenCalled();
});

it("keeps the cookie for both status and completion when link validation is retryable", async () => {
  mocks.resolve.mockResolvedValue({ status: "retry" });
  await expect(getAdminRecoveryStatus(headers)).rejects.toMatchObject({ status: 503 });
  await expect(finish()).rejects.toMatchObject({ status: 503 });
  expect(mocks.set).not.toHaveBeenCalled();
  expect(mocks.enroll).not.toHaveBeenCalled();
  expect(mocks.complete).not.toHaveBeenCalled();
});

it("clears the cookie when enrollment finds the link unusable", async () => {
  mocks.enroll.mockResolvedValue({ ok: false, reason: "unavailable" });
  await expect(getAdminRecoveryStatus(headers)).resolves.toEqual({ state: "unavailable" });
  expectCleared();
});

it("refuses malformed and wrong codes on the code field without clearing the cookie", async () => {
  await expect(finish(validPassword, validPassword, "abc")).rejects.toMatchObject({
    status: 422,
    fields: { code: [expect.any(String)] },
  });
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.resolve).not.toHaveBeenCalled();
  expect(mocks.hash).not.toHaveBeenCalled();
  mocks.complete.mockResolvedValue({ ok: false, reason: "invalid-code" });
  await expect(finish(validPassword, validPassword, "123 456")).rejects.toMatchObject({
    status: 422,
    fields: { code: [expect.any(String)] },
  });
  expect(mocks.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ code: "123456" }));
  expect(mocks.set).not.toHaveBeenCalled();
  expect(mocks.record).not.toHaveBeenCalled();
});
