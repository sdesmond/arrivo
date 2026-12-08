// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { headers } from "next/headers";

const { signIn, endDatabaseSession, db, bootstrapFirstAccount, recordActivity, readPolicy } = vi.hoisted(() => ({
  signIn: vi.fn(),
  endDatabaseSession: vi.fn(),
  db: {},
  bootstrapFirstAccount: vi.fn(),
  recordActivity: vi.fn(),
  readPolicy: vi.fn(),
}));

vi.mock("@/lib/password-policy-store", () => ({ readPasswordPolicy: readPolicy }));

vi.mock("@/lib/activity", () => ({ recordActivity }));

vi.mock("@/lib/app-bootstrap", () => ({ bootstrapFirstAccount }));

vi.mock("@/auth", () => ({ signIn }));

vi.mock("@/lib/db-session", () => ({ endDatabaseSession }));

vi.mock("@/db", () => ({
  db,
}));

import { setupAdminAction } from "./actions";
import { DEFAULT_PASSWORD_POLICY } from "@/data/types";

function signInForm(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) formData.set(name, value);
  return formData;
}

describe("auth actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.mocked(headers).mockResolvedValue(new Headers());
    readPolicy.mockReset();
    readPolicy.mockResolvedValue(DEFAULT_PASSWORD_POLICY);
  });

  function mockBootstrap(
    result: () => Promise<unknown> = async () => ({ ok: true, userId: "user-1", username: "test.user" })
  ) {
    bootstrapFirstAccount.mockImplementation(result);
    return bootstrapFirstAccount;
  }

  function signUpForm(fields: Record<string, string> = {}) {
    return signInForm({
      username: " Test.User ",
      password: "password123",
      name: "Test User",
      confirmPassword: "password123",
      ...fields,
    });
  }

  it("stores a normalized username and locale-derived currency when signing up", async () => {
    vi.mocked(headers).mockResolvedValueOnce(new Headers({ "accept-language": "en-GB,en;q=0.9" }));
    mockBootstrap();

    await expect(setupAdminAction(undefined, signUpForm())).resolves.toBeUndefined();

    expect(bootstrapFirstAccount).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        username: "test.user",
        name: "Test User",
        currency: "GBP",
      })
    );
    expect(signIn).toHaveBeenCalled();
    const signInFormData = signIn.mock.calls[0][1] as FormData;
    expect(signInFormData.get("username")).toBe("test.user");
    // A brand-new account stays signed in on the browser that created it.
    expect(signInFormData.get("keepSignedIn")).toBe("true");
    // The Auth.js session replaces any database session this browser held; it must go before signIn redirects.
    expect(endDatabaseSession.mock.invocationCallOrder[0]).toBeLessThan(signIn.mock.invocationCallOrder[0]);
  });

  it("records the committed creation with the new ID before the automatic sign-in", async () => {
    mockBootstrap();

    await setupAdminAction(undefined, signUpForm());

    expect(recordActivity).toHaveBeenCalledTimes(1);
    expect(recordActivity).toHaveBeenCalledWith({
      type: "account_created",
      actor: { id: "user-1", username: "test.user" },
    });
    expect(recordActivity.mock.invocationCallOrder[0]).toBeLessThan(signIn.mock.invocationCallOrder[0]);
  });

  it("records no creation when sign-up is closed, invalid, taken or fails", async () => {
    mockBootstrap(async () => ({ ok: false, reason: "closed" }));
    await setupAdminAction(undefined, signUpForm());
    mockBootstrap(async () => {
      throw new Error("Failed query", { cause: { code: "23505" } });
    });
    await setupAdminAction(undefined, signUpForm());
    mockBootstrap(async () => {
      throw new Error("db down");
    });
    await setupAdminAction(undefined, signUpForm()).catch(() => undefined);
    await setupAdminAction(undefined, signUpForm({ password: "short" }));
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it("rejects an invalid username without creating an account", async () => {
    mockBootstrap();

    await expect(setupAdminAction(undefined, signUpForm({ username: "a@b.com" }))).resolves.toEqual({
      error: "Use letters, numbers, dots, dashes or underscores, starting with a letter or number.",
    });
    expect(bootstrapFirstAccount).not.toHaveBeenCalled();
  });

  it("rejects a short password", async () => {
    mockBootstrap();

    await expect(setupAdminAction(undefined, signUpForm({ password: "short" }))).resolves.toEqual({
      error: "Password must be 8 to 20 characters.",
      policy: DEFAULT_PASSWORD_POLICY,
    });
    expect(bootstrapFirstAccount).not.toHaveBeenCalled();
  });

  it("enforces the stored rules and returns them with the failure", async () => {
    const strict = { ...DEFAULT_PASSWORD_POLICY, minUppercase: 1, minSpecial: 1 };
    readPolicy.mockResolvedValue(strict);
    mockBootstrap();

    await expect(setupAdminAction(undefined, signUpForm({ password: "alllowercase" }))).resolves.toEqual({
      error: "Password must be 8 to 20 characters, with at least 1 uppercase letter and at least 1 special character.",
      policy: strict,
    });
    expect(bootstrapFirstAccount).not.toHaveBeenCalled();
  });

  it("refuses without hashing or creating anything when the rules cannot be read", async () => {
    readPolicy.mockRejectedValue(new Error("db down"));
    mockBootstrap();

    await expect(setupAdminAction(undefined, signUpForm())).resolves.toEqual({
      error: "Password rules are unavailable right now. Try again in a moment.",
    });
    expect(bootstrapFirstAccount).not.toHaveBeenCalled();
    expect(signIn).not.toHaveBeenCalled();
  });

  it("reports a taken username", async () => {
    mockBootstrap(async () => {
      throw new Error("Failed query", { cause: { code: "23505" } });
    });

    await expect(setupAdminAction(undefined, signUpForm())).resolves.toEqual({ error: "That username is taken." });
    expect(signIn).not.toHaveBeenCalled();
  });

  it("rethrows other insert failures", async () => {
    mockBootstrap(async () => {
      throw new Error("db down");
    });

    await expect(setupAdminAction(undefined, signUpForm())).rejects.toThrow("db down");
  });

  it("refuses sign-up once the app is initialized", async () => {
    mockBootstrap(async () => ({ ok: false, reason: "closed" }));

    await expect(setupAdminAction(undefined, signUpForm())).resolves.toEqual({
      error: "Setup is already complete. Sign in to continue.",
    });
    expect(signIn).not.toHaveBeenCalled();
  });
});

describe("setup validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readPolicy.mockResolvedValue(DEFAULT_PASSWORD_POLICY);
  });
  it.each([
    [{ name: "   " }, "Name is required."],
    [{ confirmPassword: "" }, "Confirm your password."],
    [{ confirmPassword: "different" }, "Passwords do not match."],
    [{ password: "" }, "Password must be 8 to 20 characters."],
  ])("rejects invalid setup %j without side effects", async (overrides, error) => {
    const fields = signInForm({
      username: "admin",
      name: "Admin",
      password: "password123",
      confirmPassword: "password123",
      ...overrides,
    });
    await expect(setupAdminAction(undefined, fields)).resolves.toMatchObject({ error });
    expect(bootstrapFirstAccount).not.toHaveBeenCalled();
    expect(recordActivity).not.toHaveBeenCalled();
    expect(signIn).not.toHaveBeenCalled();
  });
});
