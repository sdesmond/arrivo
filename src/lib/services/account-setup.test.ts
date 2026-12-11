// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cookies } from "next/headers";

const mocks = vi.hoisted(() => ({
  resolveSessionUser: vi.fn(),
  resolveAccountSetupContext: vi.fn(),
  commitAccountSetup: vi.fn(),
  recordActivity: vi.fn(),
  hash: vi.fn(),
  readPolicy: vi.fn(),
  signInWithPassword: vi.fn(),
}));

vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/db-session", () => ({ resolveSessionUser: mocks.resolveSessionUser }));
vi.mock("@/lib/activity", () => ({ recordActivity: mocks.recordActivity }));
vi.mock("@/lib/account-setup-completion", () => ({ completeAccountSetup: mocks.commitAccountSetup }));
vi.mock("@/lib/account-setup-session", async () => ({
  ...(await vi.importActual<typeof import("@/lib/account-setup-session")>("@/lib/account-setup-session")),
  resolveAccountSetupContext: mocks.resolveAccountSetupContext,
}));
vi.mock("bcryptjs", () => ({ default: { hash: mocks.hash } }));
vi.mock("@/lib/password-policy-store", () => ({ readPasswordPolicy: mocks.readPolicy }));
vi.mock("./auth-session", () => ({ signInWithPassword: mocks.signInWithPassword }));

import { ApiError, LockedOutError } from "@/lib/api/errors";
import { DEFAULT_PASSWORD_POLICY } from "@/data/types";
import { finishAccountSetup, getAccountSetupStatus } from "./account-setup";

const TOKEN = "t".repeat(43);
const BODY = { client: "web", name: "  Alex  ", password: "long-enough", confirmPassword: "long-enough" } as const;
const jarSet = vi.fn();
const jarGet = vi.fn();
const headers = new Headers();

const COOKIE_CLEARED = [
  "arrivo_account_setup",
  "",
  { path: "/api/v1/account-setup", maxAge: 0, httpOnly: true, sameSite: "lax", secure: false },
];

async function refusal(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => undefined,
    (thrown: unknown) => thrown
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(cookies).mockResolvedValue({ get: jarGet, set: jarSet } as never);
  jarGet.mockReturnValue({ name: "arrivo_account_setup", value: TOKEN });
  mocks.resolveAccountSetupContext.mockResolvedValue({
    status: "ready",
    account: { userId: "user-1", username: "pending.one" },
  });
  mocks.resolveSessionUser.mockResolvedValue(null);
  mocks.readPolicy.mockResolvedValue(DEFAULT_PASSWORD_POLICY);
  mocks.hash.mockResolvedValue("hashed");
  mocks.commitAccountSetup.mockResolvedValue({ ok: true, userId: "user-1", username: "pending.one" });
  mocks.signInWithPassword.mockResolvedValue({ mfaRequired: false });
});

describe("getAccountSetupStatus", () => {
  it.each([null, { id: "user-1" }])(
    "is ready with the username and rules for anonymous or same account %j",
    async (user) => {
      mocks.resolveSessionUser.mockResolvedValue(user);
      await expect(getAccountSetupStatus(headers)).resolves.toEqual({
        state: "ready",
        username: "pending.one",
        policy: DEFAULT_PASSWORD_POLICY,
      });
      expect(mocks.resolveAccountSetupContext).toHaveBeenCalledWith(TOKEN, { headers });
      expect(jarSet).not.toHaveBeenCalled();
    }
  );

  it("asks another account to sign out, keeping the cookie and not reading the rules", async () => {
    mocks.resolveSessionUser.mockResolvedValue({ id: "other" });
    await expect(getAccountSetupStatus(headers)).resolves.toEqual({ state: "sign_out_required" });
    expect(mocks.readPolicy).not.toHaveBeenCalled();
    expect(jarSet).not.toHaveBeenCalled();
  });

  it.each([
    ["no cookie", undefined, { status: "unavailable" }],
    ["an unusable link", { value: TOKEN }, { status: "unavailable" }],
  ])("is unavailable and clears the cookie for %s", async (_label, cookie, context) => {
    jarGet.mockReturnValue(cookie);
    mocks.resolveAccountSetupContext.mockResolvedValue(context);
    await expect(getAccountSetupStatus(headers)).resolves.toEqual({ state: "unavailable" });
    expect(jarSet).toHaveBeenCalledWith(...COOKIE_CLEARED);
    expect(mocks.readPolicy).not.toHaveBeenCalled();
  });

  it("marks the clearing cookie Secure over HTTPS", async () => {
    jarGet.mockReturnValue(undefined);
    mocks.resolveAccountSetupContext.mockResolvedValue({ status: "unavailable" });
    await getAccountSetupStatus(new Headers({ "x-forwarded-proto": "https" }));
    expect(jarSet.mock.calls[0][2]).toMatchObject({ secure: true });
  });

  it("answers 503 and keeps the cookie when the rules cannot be read", async () => {
    mocks.readPolicy.mockRejectedValue(new Error("down"));
    expect(await refusal(getAccountSetupStatus(headers))).toMatchObject({
      status: 503,
      code: "password_policy_unavailable",
    });
    expect(jarSet).not.toHaveBeenCalled();
  });
});

describe("finishAccountSetup", () => {
  it("saves the trimmed name and hash, consumes the link, signs in and records the activity", async () => {
    await expect(finishAccountSetup(BODY, headers)).resolves.toEqual({ signedIn: true });
    expect(mocks.hash).toHaveBeenCalledWith("long-enough", expect.any(Number));
    expect(mocks.commitAccountSetup).toHaveBeenCalledWith({}, { token: TOKEN, name: "Alex", passwordHash: "hashed" });
    expect(jarSet).toHaveBeenCalledWith(...COOKIE_CLEARED);
    expect(mocks.recordActivity).toHaveBeenCalledWith({
      type: "setup_completed",
      actor: { id: "user-1", username: "pending.one" },
    });
    expect(mocks.signInWithPassword).toHaveBeenCalledWith(
      { client: "web", username: "pending.one", password: "long-enough", keepSignedIn: true },
      headers
    );
  });

  it("records the activity only after the commit", async () => {
    const order: string[] = [];
    mocks.commitAccountSetup.mockImplementation(async () => {
      order.push("commit");
      return { ok: true, userId: "user-1", username: "pending.one" };
    });
    mocks.recordActivity.mockImplementation(() => order.push("activity"));
    mocks.signInWithPassword.mockImplementation(async () => {
      order.push("sign-in");
      return { mfaRequired: false };
    });
    await finishAccountSetup(BODY, headers);
    expect(order).toEqual(["commit", "activity", "sign-in"]);
  });

  it("refuses an empty name before touching the link", async () => {
    const error = await refusal(finishAccountSetup({ ...BODY, name: "   " }, headers));
    expect(error).toMatchObject({ status: 422, fields: { name: ["Name is required."] } });
    expect(mocks.resolveAccountSetupContext).not.toHaveBeenCalled();
  });

  it.each([
    [{ password: "short", confirmPassword: "short" }, "password", "Password must be 8 to 20 characters."],
    [{ confirmPassword: "" }, "confirmPassword", "Confirm your password."],
    [{ confirmPassword: "different-one" }, "confirmPassword", "Passwords do not match."],
  ])("refuses %j under %s with the rules, saving nothing", async (fields, field, message) => {
    const error = await refusal(finishAccountSetup({ ...BODY, ...fields }, headers));
    expect(error).toMatchObject({ status: 422, fields: { [field]: [message] }, policy: DEFAULT_PASSWORD_POLICY });
    expect(mocks.hash).not.toHaveBeenCalled();
    expect(mocks.commitAccountSetup).not.toHaveBeenCalled();
    expect(jarSet).not.toHaveBeenCalled();
  });

  it("answers 503 when the rules are unreadable, saving nothing", async () => {
    mocks.readPolicy.mockRejectedValue(new Error("down"));
    expect(await refusal(finishAccountSetup(BODY, headers))).toMatchObject({
      status: 503,
      code: "password_policy_unavailable",
    });
    expect(mocks.hash).not.toHaveBeenCalled();
    expect(mocks.commitAccountSetup).not.toHaveBeenCalled();
    expect(jarSet).not.toHaveBeenCalled();
  });

  it("answers 404 and clears the cookie when the link is unusable", async () => {
    mocks.resolveAccountSetupContext.mockResolvedValue({ status: "unavailable" });
    expect(await refusal(finishAccountSetup(BODY, headers))).toMatchObject({ status: 404, code: "not_found" });
    expect(jarSet).toHaveBeenCalledWith(...COOKIE_CLEARED);
    expect(mocks.hash).not.toHaveBeenCalled();
  });

  it("answers 404 without a cookie", async () => {
    jarGet.mockReturnValue(undefined);
    expect(await refusal(finishAccountSetup(BODY, headers))).toMatchObject({ status: 404 });
  });

  it("answers 409 for another signed-in account, keeping the link and cookie", async () => {
    mocks.resolveSessionUser.mockResolvedValue({ id: "other" });
    expect(await refusal(finishAccountSetup(BODY, headers))).toMatchObject({ status: 409, code: "conflict" });
    expect(mocks.commitAccountSetup).not.toHaveBeenCalled();
    expect(jarSet).not.toHaveBeenCalled();
  });

  it("lets the same signed-in account finish", async () => {
    mocks.resolveSessionUser.mockResolvedValue({ id: "user-1" });
    await expect(finishAccountSetup(BODY, headers)).resolves.toEqual({ signedIn: true });
  });

  it("answers 404 and clears the cookie when the completion loses the race", async () => {
    mocks.commitAccountSetup.mockResolvedValue({ ok: false, reason: "unavailable" });
    expect(await refusal(finishAccountSetup(BODY, headers))).toMatchObject({ status: 404, code: "not_found" });
    expect(jarSet).toHaveBeenCalledWith(...COOKIE_CLEARED);
    expect(mocks.recordActivity).not.toHaveBeenCalled();
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
  });

  it("answers 503 and keeps the link on a transient conflict", async () => {
    mocks.commitAccountSetup.mockResolvedValue({ ok: false, reason: "retry" });
    expect(await refusal(finishAccountSetup(BODY, headers))).toMatchObject({
      status: 503,
      code: "server_error",
      message: "Something went wrong. Try again.",
    });
    expect(jarSet).not.toHaveBeenCalled();
    expect(mocks.recordActivity).not.toHaveBeenCalled();
  });

  it.each([
    ["an API refusal", new ApiError({ status: 401, code: "invalid_credentials", message: "no" })],
    ["a lockout", new LockedOutError("Too many attempts", 60)],
  ])("reports signedIn false when the sign-in after the commit gives %s", async (_label, error) => {
    mocks.signInWithPassword.mockRejectedValue(error);
    await expect(finishAccountSetup(BODY, headers)).resolves.toEqual({ signedIn: false });
    expect(mocks.recordActivity).toHaveBeenCalledOnce();
  });

  it("reports signedIn false when a second factor is somehow owed", async () => {
    mocks.signInWithPassword.mockResolvedValue({ mfaRequired: true });
    await expect(finishAccountSetup(BODY, headers)).resolves.toEqual({ signedIn: false });
  });

  it("lets an unexpected sign-in failure propagate", async () => {
    mocks.signInWithPassword.mockRejectedValue(new Error("boom"));
    await expect(finishAccountSetup(BODY, headers)).rejects.toThrow("boom");
  });
});
