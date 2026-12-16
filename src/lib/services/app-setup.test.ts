// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  bootstrapFirstAccount: vi.fn(),
  readPasswordPolicy: vi.fn(),
  recordActivity: vi.fn(),
  signInWithPassword: vi.fn(),
  hash: vi.fn(),
  isAppSetupOpen: vi.fn(),
}));
vi.mock("@/db", () => ({ db: { marker: "db" } }));
vi.mock("bcryptjs", () => ({ default: { hash: mocks.hash } }));
vi.mock("@/lib/app-bootstrap", () => ({ bootstrapFirstAccount: mocks.bootstrapFirstAccount }));
vi.mock("@/lib/password-policy-store", () => ({ readPasswordPolicy: mocks.readPasswordPolicy }));
vi.mock("@/lib/app-setup", () => ({ isAppSetupOpen: mocks.isAppSetupOpen }));
vi.mock("@/lib/activity", () => ({ recordActivity: mocks.recordActivity }));
vi.mock("./auth-session", () => ({ signInWithPassword: mocks.signInWithPassword }));

import { ApiError } from "@/lib/api/errors";
import { DEFAULT_PASSWORD_POLICY } from "@/data/types";
import { createFirstAdmin } from "./app-setup";

const BODY = {
  client: "web",
  username: " Test.User ",
  name: " Test User ",
  password: "password123",
  confirmPassword: "password123",
} as const;

async function refusal(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => undefined,
    (failure: unknown) => failure
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

function nothingWritten() {
  expect(mocks.bootstrapFirstAccount).not.toHaveBeenCalled();
  expect(mocks.recordActivity).not.toHaveBeenCalled();
  expect(mocks.signInWithPassword).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.readPasswordPolicy.mockResolvedValue(DEFAULT_PASSWORD_POLICY);
  mocks.hash.mockResolvedValue("hashed");
  mocks.isAppSetupOpen.mockResolvedValue(true);
  mocks.bootstrapFirstAccount.mockResolvedValue({ ok: true, userId: "user-1", username: "test.user" });
  mocks.signInWithPassword.mockResolvedValue({ mfaRequired: false });
});

describe("createFirstAdmin", () => {
  it("creates the admin with a normalized username and a locale-derived currency, then keeps them signed in", async () => {
    const headers = new Headers({ "accept-language": "en-GB,en;q=0.9" });
    await expect(createFirstAdmin(BODY, headers)).resolves.toBeUndefined();

    expect(mocks.bootstrapFirstAccount).toHaveBeenCalledWith(
      { marker: "db" },
      { username: "test.user", name: "Test User", passwordHash: "hashed", currency: "GBP" }
    );
    // A brand-new account on the browser that created it stays signed in like a ticked "Keep me signed in".
    expect(mocks.signInWithPassword).toHaveBeenCalledExactlyOnceWith(
      { client: "web", username: "test.user", password: "password123", keepSignedIn: true },
      headers
    );
  });

  it("records the committed creation with the new ID before the sign-in", async () => {
    await createFirstAdmin(BODY, new Headers());
    expect(mocks.recordActivity).toHaveBeenCalledExactlyOnceWith({
      type: "account_created",
      actor: { id: "user-1", username: "test.user" },
    });
    expect(mocks.recordActivity.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.signInWithPassword.mock.invocationCallOrder[0]
    );
  });

  it.each([
    [
      { username: "a@b.com" },
      "username",
      "Use letters, numbers, dots, dashes or underscores, starting with a letter or number.",
    ],
    [{ name: "   " }, "name", "Name is required."],
    [{ confirmPassword: "" }, "password", "Confirm your password."],
    [{ confirmPassword: "different" }, "password", "Passwords do not match."],
    [{ password: "short", confirmPassword: "short" }, "password", "Password must be 8 to 20 characters."],
  ])("refuses %j with 422 under %s and writes nothing", async (overrides, field, message) => {
    const error = await refusal(createFirstAdmin({ ...BODY, ...overrides }, new Headers()));
    expect(error.status).toBe(422);
    expect(error.code).toBe("validation_failed");
    expect(error.fields).toEqual({ [field]: [message] });
    nothingWritten();
  });

  it("returns the stored rules with a refused password", async () => {
    const strict = { ...DEFAULT_PASSWORD_POLICY, minUppercase: 1, minSpecial: 1 };
    mocks.readPasswordPolicy.mockResolvedValue(strict);
    const error = await refusal(createFirstAdmin({ ...BODY, password: "alllowercase" }, new Headers()));
    expect(error.fields?.password?.[0]).toBe(
      "Password must be 8 to 20 characters, with at least 1 uppercase letter and at least 1 special character."
    );
    expect(error.policy).toEqual(strict);
    nothingWritten();
  });

  it("answers 503 without hashing or writing when the rules cannot be read", async () => {
    mocks.readPasswordPolicy.mockRejectedValue(new Error("db down"));
    const error = await refusal(createFirstAdmin(BODY, new Headers()));
    expect([error.status, error.code]).toEqual([503, "password_policy_unavailable"]);
    expect(error.message).toBe("Password rules are unavailable right now. Try again in a moment.");
    expect(mocks.hash).not.toHaveBeenCalled();
    nothingWritten();
  });

  it("answers 409 once setup is complete, with no record and no session", async () => {
    mocks.bootstrapFirstAccount.mockResolvedValue({ ok: false, reason: "closed" });
    const error = await refusal(createFirstAdmin(BODY, new Headers()));
    expect([error.status, error.code, error.message]).toEqual([
      409,
      "conflict",
      "Setup is already complete. Sign in to continue.",
    ]);
    expect(mocks.recordActivity).not.toHaveBeenCalled();
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
  });

  it("answers 409 before hashing when setup is already closed", async () => {
    mocks.isAppSetupOpen.mockResolvedValue(false);
    const error = await refusal(createFirstAdmin(BODY, new Headers()));
    expect([error.status, error.code]).toEqual([409, "conflict"]);
    expect(mocks.hash).not.toHaveBeenCalled();
    nothingWritten();
  });

  it("still refuses invalid input before consulting whether setup is closed", async () => {
    mocks.isAppSetupOpen.mockResolvedValue(false);
    const error = await refusal(createFirstAdmin({ ...BODY, name: " " }, new Headers()));
    expect(error.status).toBe(422);
  });

  it("does not report a failing activity record as a taken username", async () => {
    mocks.recordActivity.mockImplementationOnce(() => {
      throw new Error("Failed query", { cause: { code: "23505" } });
    });
    const error = await createFirstAdmin(BODY, new Headers()).catch((failure: unknown) => failure);
    expect(error).not.toBeInstanceOf(ApiError);
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
  });

  it("refuses a name over the profile limit and one with a null character, before any hashing", async () => {
    const tooLong = await refusal(createFirstAdmin({ ...BODY, name: "n".repeat(101) }, new Headers()));
    expect(tooLong.status).toBe(422);
    expect(tooLong.fields).toEqual({ name: ["Name must be 100 characters or fewer."] });
    const withNull = await refusal(createFirstAdmin({ ...BODY, name: "Ada\0Lovelace" }, new Headers()));
    expect(withNull.fields).toEqual({ name: ["Text must not contain a null character."] });
    expect(mocks.hash).not.toHaveBeenCalled();
    nothingWritten();
  });

  it("accepts a name of exactly the limit once trimmed", async () => {
    await createFirstAdmin({ ...BODY, name: ` ${"n".repeat(100)} ` }, new Headers());
    expect(mocks.bootstrapFirstAccount).toHaveBeenCalledWith(
      { marker: "db" },
      expect.objectContaining({ name: "n".repeat(100) })
    );
  });

  it("answers 422 under username when it is taken", async () => {
    mocks.bootstrapFirstAccount.mockRejectedValue(
      new Error("Failed query", { cause: { code: "23505", constraint_name: "users_username_lower_unique" } })
    );
    const error = await refusal(createFirstAdmin(BODY, new Headers()));
    expect(error.status).toBe(422);
    expect(error.fields).toEqual({ username: ["That username is taken."] });
    expect(mocks.recordActivity).not.toHaveBeenCalled();
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
  });

  it("does not call another unique violation a taken username", async () => {
    const other = new Error("Failed query", { cause: { code: "23505", constraint_name: "users_pkey" } });
    mocks.bootstrapFirstAccount.mockRejectedValue(other);
    await expect(createFirstAdmin(BODY, new Headers())).rejects.toBe(other);
    expect(mocks.recordActivity).not.toHaveBeenCalled();
  });

  it("rethrows other insert failures", async () => {
    mocks.bootstrapFirstAccount.mockRejectedValue(new Error("db down"));
    await expect(createFirstAdmin(BODY, new Headers())).rejects.toThrow("db down");
    expect(mocks.recordActivity).not.toHaveBeenCalled();
  });

  it("lets a sign-in failure propagate, leaving the committed admin in place", async () => {
    mocks.signInWithPassword.mockRejectedValue(new Error("db blip"));
    await expect(createFirstAdmin(BODY, new Headers())).rejects.toThrow("db blip");
    expect(mocks.recordActivity).toHaveBeenCalledTimes(1);
  });
});
