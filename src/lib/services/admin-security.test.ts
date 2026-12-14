// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PasswordPolicy } from "@/data/types";

const mocks = vi.hoisted(() => ({
  readPasswordPolicyForAdmin: vi.fn(),
  savePasswordPolicy: vi.fn(),
  saveMfaPolicy: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("@/db", () => ({ db: { id: "db" } }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/password-policy-store", () => ({
  readPasswordPolicyForAdmin: mocks.readPasswordPolicyForAdmin,
  savePasswordPolicy: mocks.savePasswordPolicy,
}));
vi.mock("@/lib/mfa-policy", () => ({ saveMfaPolicy: mocks.saveMfaPolicy }));

import { db } from "@/db";
import { AdminForbiddenError, ApiError } from "@/lib/api/errors";
import { ValidationFailedError } from "./validation-failed-error";
import { RequestDeadlineError } from "./request-deadline-error";
import { readPasswordPolicyAsAdmin, saveMfaPolicyAsAdmin, savePasswordPolicyAsAdmin } from "./admin-security";

const actor = { userId: "admin-1", sessionVersion: 3 };
const policy: PasswordPolicy = { minLength: 12, maxLength: 128, minUppercase: 1, minNumbers: 1, minSpecial: 0 };

afterEach(() => vi.restoreAllMocks());
beforeEach(() => {
  vi.clearAllMocks();
  mocks.revalidatePath.mockReset();
});

async function failureOf(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected a failure");
}

describe("readPasswordPolicyAsAdmin", () => {
  it("returns the saved rules", async () => {
    mocks.readPasswordPolicyForAdmin.mockResolvedValue({ status: "ok", policy });
    await expect(readPasswordPolicyAsAdmin(actor)).resolves.toEqual(policy);
    expect(mocks.readPasswordPolicyForAdmin).toHaveBeenCalledExactlyOnceWith(db, "admin-1");
  });

  it("maps a demoted admin to forbidden", async () => {
    mocks.readPasswordPolicyForAdmin.mockResolvedValue({ status: "forbidden" });
    expect(await failureOf(() => readPasswordPolicyAsAdmin(actor))).toBeInstanceOf(AdminForbiddenError);
  });

  it.each([
    ["an unavailable result", () => mocks.readPasswordPolicyForAdmin.mockResolvedValue({ status: "unavailable" })],
    ["a throwing store", () => mocks.readPasswordPolicyForAdmin.mockRejectedValue(new Error("db detail"))],
  ])("maps %s to 503 password_policy_unavailable", async (_name, arrange) => {
    arrange();
    const error = await failureOf(() => readPasswordPolicyAsAdmin(actor));
    expect(error).toMatchObject({ status: 503, code: "password_policy_unavailable" });
    expect((error as Error).message).not.toContain("db detail");
  });
});

describe("savePasswordPolicyAsAdmin", () => {
  it("saves, revalidates the Security tab and returns the saved rules", async () => {
    mocks.savePasswordPolicy.mockResolvedValue({ status: "ok", policy });
    await expect(savePasswordPolicyAsAdmin(actor, { policy, expected: policy })).resolves.toEqual(policy);
    expect(mocks.savePasswordPolicy).toHaveBeenCalledExactlyOnceWith(
      db,
      { id: "admin-1", sessionVersion: 3 },
      policy,
      policy
    );
    expect(mocks.revalidatePath).toHaveBeenCalledExactlyOnceWith("/admin/security");
  });

  it("keeps a committed save when revalidation fails, and warns", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.savePasswordPolicy.mockResolvedValue({ status: "ok", policy });
    mocks.revalidatePath.mockImplementation(() => {
      throw new Error("cache");
    });
    await expect(savePasswordPolicyAsAdmin(actor, { policy, expected: policy })).resolves.toEqual(policy);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("maps forbidden to the admin 403", async () => {
    mocks.savePasswordPolicy.mockResolvedValue({ status: "forbidden" });
    expect(await failureOf(() => savePasswordPolicyAsAdmin(actor, { policy, expected: policy }))).toBeInstanceOf(
      AdminForbiddenError
    );
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("maps an unready app to AdminUnavailableError", async () => {
    mocks.savePasswordPolicy.mockResolvedValue({ status: "app-unavailable" });
    expect(await failureOf(() => savePasswordPolicyAsAdmin(actor, { policy, expected: policy }))).toMatchObject({
      reason: "app-unavailable",
    });
  });

  it("maps stale to a 409 with stale: true", async () => {
    mocks.savePasswordPolicy.mockResolvedValue({ status: "stale" });
    const error = await failureOf(() => savePasswordPolicyAsAdmin(actor, { policy, expected: policy }));
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: "conflict", stale: true });
  });

  it("maps invalid to a validation error keyed by field", async () => {
    mocks.savePasswordPolicy.mockResolvedValue({ status: "invalid", error: "Too short.", field: "minLength" });
    const error = await failureOf(() => savePasswordPolicyAsAdmin(actor, { policy, expected: policy }));
    expect(error).toBeInstanceOf(ValidationFailedError);
    expect(error).toMatchObject({ message: "Too short.", fields: { minLength: ["Too short."] } });
  });

  it("maps invalid without a field to a validation error without fields", async () => {
    mocks.savePasswordPolicy.mockResolvedValue({ status: "invalid", error: "Malformed." });
    const error = await failureOf(() => savePasswordPolicyAsAdmin(actor, { policy, expected: policy }));
    expect(error).toBeInstanceOf(ValidationFailedError);
    expect((error as ValidationFailedError).fields).toBeUndefined();
  });

  it("maps a throwing store to 503 password_policy_unavailable", async () => {
    mocks.savePasswordPolicy.mockRejectedValue(new Error("db detail"));
    expect(await failureOf(() => savePasswordPolicyAsAdmin(actor, { policy, expected: policy }))).toMatchObject({
      status: 503,
      code: "password_policy_unavailable",
    });
  });
});

describe("saveMfaPolicyAsAdmin", () => {
  it("saves the instance policy and revalidates three paths", async () => {
    mocks.saveMfaPolicy.mockResolvedValue({ status: "ok", required: true });
    await expect(saveMfaPolicyAsAdmin(actor, { required: true, expected: false })).resolves.toEqual({
      required: true,
    });
    expect(mocks.saveMfaPolicy).toHaveBeenCalledExactlyOnceWith(
      db,
      { id: "admin-1", sessionVersion: 3 },
      true,
      false,
      undefined
    );
    expect(mocks.revalidatePath.mock.calls).toEqual([["/admin/security"], ["/admin/users"], ["/profile"]]);
  });

  it("passes targetUserId through for a per-user requirement", async () => {
    mocks.saveMfaPolicy.mockResolvedValue({ status: "ok", required: false });
    await saveMfaPolicyAsAdmin(actor, { required: false, expected: true, targetUserId: "user-2" });
    expect(mocks.saveMfaPolicy).toHaveBeenCalledExactlyOnceWith(
      db,
      { id: "admin-1", sessionVersion: 3 },
      false,
      true,
      "user-2"
    );
  });

  it("omits the session version when the actor has none", async () => {
    mocks.saveMfaPolicy.mockResolvedValue({ status: "ok", required: true });
    await saveMfaPolicyAsAdmin({ userId: "admin-1" }, { required: true, expected: false });
    expect(mocks.saveMfaPolicy).toHaveBeenCalledWith(
      db,
      { id: "admin-1", sessionVersion: undefined },
      true,
      false,
      undefined
    );
  });

  it("keeps a committed save when revalidation fails, and warns", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.saveMfaPolicy.mockResolvedValue({ status: "ok", required: true });
    mocks.revalidatePath.mockImplementation(() => {
      throw new Error("cache");
    });
    await expect(saveMfaPolicyAsAdmin(actor, { required: true, expected: false })).resolves.toEqual({
      required: true,
    });
    expect(warn).toHaveBeenCalledOnce();
  });

  it("maps forbidden to the admin 403", async () => {
    mocks.saveMfaPolicy.mockResolvedValue({ status: "forbidden" });
    expect(await failureOf(() => saveMfaPolicyAsAdmin(actor, { required: true, expected: false }))).toBeInstanceOf(
      AdminForbiddenError
    );
  });

  it("maps an unready app to AdminUnavailableError and a missing target to 404", async () => {
    mocks.saveMfaPolicy.mockResolvedValue({ status: "app-unavailable" });
    expect(await failureOf(() => saveMfaPolicyAsAdmin(actor, { required: true, expected: false }))).toMatchObject({
      reason: "app-unavailable",
    });
    mocks.saveMfaPolicy.mockResolvedValue({ status: "not-found" });
    expect(await failureOf(() => saveMfaPolicyAsAdmin(actor, { required: true, expected: false }))).toMatchObject({
      status: 404,
      code: "not_found",
    });
  });

  it("maps stale to a 409 with stale: true", async () => {
    mocks.saveMfaPolicy.mockResolvedValue({ status: "stale" });
    expect(await failureOf(() => saveMfaPolicyAsAdmin(actor, { required: true, expected: false }))).toMatchObject({
      status: 409,
      code: "conflict",
      stale: true,
    });
  });

  it("maps invalid to a validation error", async () => {
    mocks.saveMfaPolicy.mockResolvedValue({ status: "invalid" });
    expect(await failureOf(() => saveMfaPolicyAsAdmin(actor, { required: true, expected: false }))).toBeInstanceOf(
      ValidationFailedError
    );
  });

  it.each([
    ["an unavailable result", () => mocks.saveMfaPolicy.mockResolvedValue({ status: "unavailable" })],
    ["a throwing store", () => mocks.saveMfaPolicy.mockRejectedValue(new Error("db detail"))],
  ])("maps %s to 503 mfa_policy_unavailable", async (_name, arrange) => {
    arrange();
    expect(await failureOf(() => saveMfaPolicyAsAdmin(actor, { required: true, expected: false }))).toMatchObject({
      status: 503,
      code: "mfa_policy_unavailable",
    });
  });

  it("maps a missing encryption key to 503 key_unavailable", async () => {
    mocks.saveMfaPolicy.mockResolvedValue({ status: "key-unavailable" });
    expect(await failureOf(() => saveMfaPolicyAsAdmin(actor, { required: true, expected: false }))).toMatchObject({
      status: 503,
      code: "key_unavailable",
    });
  });
});

describe("a request deadline during a save", () => {
  it.each([
    [
      "the password rules",
      () => mocks.savePasswordPolicy,
      () => savePasswordPolicyAsAdmin(actor, { policy, expected: policy }),
    ],
    [
      "the two-factor policy",
      () => mocks.saveMfaPolicy,
      () => saveMfaPolicyAsAdmin(actor, { required: true, expected: false }),
    ],
  ])("reaches the caller for %s instead of reading as unavailable", async (_name, store, run) => {
    store().mockRejectedValue(new RequestDeadlineError());
    expect(await failureOf(run)).toBeInstanceOf(RequestDeadlineError);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
