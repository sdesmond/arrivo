// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { cookies } from "next/headers";

const mocks = vi.hoisted(() => ({
  authorizeCredentials: vi.fn(),
  startSession: vi.fn(),
  endBrowserSession: vi.fn(),
  identityRows: vi.fn(),
  recordActivity: vi.fn(),
}));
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
vi.mock("@/lib/db-session", () => ({
  startSession: mocks.startSession,
  endBrowserSession: mocks.endBrowserSession,
}));
vi.mock("@/lib/activity", () => ({ recordActivity: mocks.recordActivity }));
vi.mock("@/db", () => ({ db: { select: () => ({ from: () => ({ where: mocks.identityRows }) }) } }));

import { LockedOutError as CredentialsLockedOutError, MfaRequiredError } from "@/lib/authorize-credentials";
import { LockedOutError } from "@/lib/api/errors";
import { signInWithMfaCode, signInWithPassword, signOutCurrentSession } from "./auth-session";

const BODY = { client: "web", username: "alice", password: "pw", keepSignedIn: true } as const;
const USER = { id: "user-1", name: "Alice", sessionVersion: 2, deviceId: "device-1", keepSignedIn: true };
const jarSet = vi.fn();
const jarGet = vi.fn();
const CODE_BODY = { client: "web", code: "123456" } as const;
const TICKET_PATH = "/api/v1/auth/session/mfa";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(cookies).mockResolvedValue({ get: jarGet, set: jarSet } as never);
  jarGet.mockReturnValue({ name: "arrivo_mfa", value: "signed-ticket" });
  mocks.authorizeCredentials.mockResolvedValue(USER);
  mocks.endBrowserSession.mockResolvedValue(undefined);
  mocks.identityRows.mockResolvedValue([{ id: "user-1", username: "alice" }]);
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
    path: TICKET_PATH,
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

it("checks the code against the ticket, starts a database session and expires the ticket", async () => {
  const headers = new Headers({ "x-forwarded-proto": "https" });
  await expect(signInWithMfaCode(CODE_BODY, headers)).resolves.toBeUndefined();
  expect(jarGet).toHaveBeenCalledWith("arrivo_mfa");
  expect(mocks.authorizeCredentials).toHaveBeenCalledWith(
    { mfaTicket: "signed-ticket", code: "123456", remember: false },
    { headers }
  );
  expect(mocks.startSession).toHaveBeenCalledWith(USER, "web", headers);
  expect(jarSet).toHaveBeenCalledExactlyOnceWith("arrivo_mfa", "", {
    httpOnly: true,
    sameSite: "lax",
    secure: true,
    path: TICKET_PATH,
    maxAge: 0,
  });
  expect(mocks.startSession.mock.invocationCallOrder[0]).toBeLessThan(jarSet.mock.invocationCallOrder[0]);
});

it("passes on Don't ask for a code on this browser", async () => {
  await signInWithMfaCode({ ...CODE_BODY, remember: true }, new Headers());
  expect(mocks.authorizeCredentials.mock.calls[0][0]).toMatchObject({ remember: true });
});

it.each([undefined, { name: "arrivo_mfa", value: "" }])(
  "answers 401 sign_in_expired without a ticket cookie %#",
  async (cookie) => {
    jarGet.mockReturnValue(cookie);
    await expect(signInWithMfaCode(CODE_BODY, new Headers())).rejects.toMatchObject({
      status: 401,
      code: "sign_in_expired",
      message: "Your sign-in timed out. Enter your username and password again.",
    });
    expect(mocks.authorizeCredentials).not.toHaveBeenCalled();
    expect(mocks.startSession).not.toHaveBeenCalled();
  }
);

it("answers 401 invalid_code for a refused code and keeps the ticket", async () => {
  mocks.authorizeCredentials.mockResolvedValue(null);
  await expect(signInWithMfaCode(CODE_BODY, new Headers())).rejects.toMatchObject({
    status: 401,
    code: "invalid_code",
    message: "That code didn't work. Try again.",
  });
  expect(mocks.startSession).not.toHaveBeenCalled();
  expect(jarSet).not.toHaveBeenCalled();
});

it("answers a code lockout with the existing message and the wait, keeping the ticket", async () => {
  mocks.authorizeCredentials.mockRejectedValue(new CredentialsLockedOutError(60));
  const attempt = signInWithMfaCode(CODE_BODY, new Headers());
  await expect(attempt).rejects.toBeInstanceOf(LockedOutError);
  await expect(attempt).rejects.toMatchObject({
    message: "Too many attempts. Try again in 1 minute.",
    retryAfterSeconds: 60,
  });
  expect(jarSet).not.toHaveBeenCalled();
});

it("passes other code step failures through", async () => {
  mocks.authorizeCredentials.mockRejectedValue(new Error("db down"));
  await expect(signInWithMfaCode(CODE_BODY, new Headers())).rejects.toThrow("db down");
});

const ENDED = { signedOut: true, redirectTo: "/sign-in" };

it("ends the browser session, then records the sign-out with the account's identity", async () => {
  await expect(signOutCurrentSession({ userId: "user-1" })).resolves.toEqual(ENDED);
  expect(mocks.recordActivity).toHaveBeenCalledExactlyOnceWith({
    type: "sign_out",
    actor: { id: "user-1", username: "alice" },
  });
  expect(mocks.endBrowserSession.mock.invocationCallOrder[0]).toBeLessThan(
    mocks.recordActivity.mock.invocationCallOrder[0]
  );
});

it("records nothing when the session cannot be ended", async () => {
  mocks.endBrowserSession.mockRejectedValue(new Error("db down"));
  await expect(signOutCurrentSession({ userId: "user-1" })).rejects.toThrow("db down");
  expect(mocks.recordActivity).not.toHaveBeenCalled();
});

it.each([
  ["the lookup fails", () => mocks.identityRows.mockRejectedValue(new Error("db down"))],
  ["the account row is gone", () => mocks.identityRows.mockResolvedValue([])],
])("still signs out, with an unavailable actor, when %s", async (_label, arrange) => {
  arrange();
  await expect(signOutCurrentSession({ userId: "user-1" })).resolves.toEqual(ENDED);
  expect(mocks.endBrowserSession).toHaveBeenCalledOnce();
  expect(mocks.recordActivity).toHaveBeenCalledExactlyOnceWith({ type: "sign_out", actor: null });
});
