// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { cookies } from "next/headers";

const mocks = vi.hoisted(() => ({ authorizeCredentials: vi.fn(), startSession: vi.fn() }));
vi.mock("@/lib/authorize-credentials", async () => {
  class LockedOutError extends Error {
    constructor(readonly retryAfterSeconds: number) {
      super();
    }
  }
  class MfaRequiredError extends Error {
    constructor(readonly ticket: string) {
      super();
    }
  }
  return { authorizeCredentials: mocks.authorizeCredentials, LockedOutError, MfaRequiredError };
});
vi.mock("@/lib/db-session", () => ({ startSession: mocks.startSession }));
vi.mock("@/db", () => ({ db: {} }));

import { LockedOutError as CredentialsLockedOutError, MfaRequiredError } from "@/lib/authorize-credentials";
import { LockedOutError } from "@/lib/api/errors";
import { signInWithPassword } from "./auth-session";

const BODY = { client: "web", username: "alice", password: "pw", keepSignedIn: true } as const;
const USER = { id: "user-1", name: "Alice", sessionVersion: 2, deviceId: "device-1", keepSignedIn: true };
const jarSet = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(cookies).mockResolvedValue({ set: jarSet } as never);
  mocks.authorizeCredentials.mockResolvedValue(USER);
});

it("checks the credentials against this request and starts a database session", async () => {
  const headers = new Headers({ "user-agent": "probe" });
  await expect(signInWithPassword(BODY, headers)).resolves.toEqual({ mfaRequired: false });
  expect(mocks.authorizeCredentials).toHaveBeenCalledWith(
    { username: "alice", password: "pw", keepSignedIn: true },
    { headers }
  );
  expect(mocks.startSession).toHaveBeenCalledWith(USER, "web", headers);
  expect(jarSet).not.toHaveBeenCalled();
});

it("treats an omitted Keep me signed in as unticked", async () => {
  await signInWithPassword({ client: "web", username: "alice", password: "pw" }, new Headers());
  expect(mocks.authorizeCredentials.mock.calls[0][0]).toMatchObject({ keepSignedIn: false });
});

it.each([
  [new Headers(), false],
  [new Headers({ "x-forwarded-proto": "https" }), true],
])("hands a second factor to the code step through the ticket cookie %#", async (headers, secure) => {
  mocks.authorizeCredentials.mockRejectedValue(new MfaRequiredError("signed-ticket"));
  await expect(signInWithPassword(BODY, headers)).resolves.toEqual({ mfaRequired: true });
  expect(jarSet).toHaveBeenCalledWith("arrivo_mfa", "signed-ticket", {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 300,
  });
  expect(mocks.startSession).not.toHaveBeenCalled();
});

it("answers 401 invalid_credentials for refused credentials", async () => {
  mocks.authorizeCredentials.mockResolvedValue(null);
  await expect(signInWithPassword(BODY, new Headers())).rejects.toMatchObject({
    status: 401,
    code: "invalid_credentials",
    message: "Invalid username or password.",
  });
  expect(mocks.startSession).not.toHaveBeenCalled();
});

it("answers a lockout with the existing message and the wait", async () => {
  mocks.authorizeCredentials.mockRejectedValue(new CredentialsLockedOutError(600));
  const attempt = signInWithPassword(BODY, new Headers());
  await expect(attempt).rejects.toBeInstanceOf(LockedOutError);
  await expect(attempt).rejects.toMatchObject({
    message: "Too many attempts. Try again in 10 minutes.",
    retryAfterSeconds: 600,
  });
});

it("passes other failures through", async () => {
  mocks.authorizeCredentials.mockRejectedValue(new Error("db down"));
  await expect(signInWithPassword(BODY, new Headers())).rejects.toThrow("db down");
});
