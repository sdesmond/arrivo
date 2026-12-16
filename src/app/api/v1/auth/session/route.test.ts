// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { service, signOut, requireApiUser } = vi.hoisted(() => ({
  service: vi.fn(),
  signOut: vi.fn(),
  requireApiUser: vi.fn(),
}));
vi.mock("@/lib/services/auth-session", () => ({ signInWithPassword: service, signOutCurrentSession: signOut }));
vi.mock("@/lib/api/auth", () => ({ requireApiUser, requireApiAdmin: vi.fn() }));

import { ApiError, LockedOutError } from "@/lib/api/errors";
import { DELETE, POST } from "./route";

const BODY = { client: "web", username: "alice", password: "pw", keepSignedIn: false };
const call = (headers: Record<string, string> = {}, body: unknown = BODY) =>
  POST(
    new Request("http://arrivo.test/api/v1/auth/session", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-arrivo-client": "web",
        "sec-fetch-site": "same-origin",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) }
  );

beforeEach(() => {
  vi.clearAllMocks();
  service.mockResolvedValue({ mfaRequired: false });
  requireApiUser.mockResolvedValue({ userId: "user-1" });
  signOut.mockResolvedValue({ signedOut: true, redirectTo: "/sign-in" });
});

it("signs in a caller who has no session, passing the body and request headers on", async () => {
  const response = await call({ "user-agent": "probe" });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ mfaRequired: false });
  expect(requireApiUser).not.toHaveBeenCalled();
  expect(service).toHaveBeenCalledWith(BODY, expect.any(Headers));
  expect(service.mock.calls[0][1].get("user-agent")).toBe("probe");
});

it.each([
  ["cross-site", { "sec-fetch-site": "cross-site" }],
  ["non-JSON", { "content-type": "text/plain" }],
])("refuses a %s post without signing in", async (_label, headers) => {
  const response = await call(headers);
  expect(response.status).toBe(403);
  expect(service).not.toHaveBeenCalled();
});

it("answers bad credentials 401 and a lockout 429 with Retry-After", async () => {
  service.mockRejectedValueOnce(
    new ApiError({ status: 401, code: "invalid_credentials", message: "Invalid username or password." })
  );
  const refused = await call();
  expect(refused.status).toBe(401);
  expect((await refused.json()).error.code).toBe("invalid_credentials");

  service.mockRejectedValueOnce(new LockedOutError("Too many attempts. Try again in 10 minutes.", 600));
  const locked = await call();
  expect(locked.status).toBe(429);
  expect(locked.headers.get("retry-after")).toBe("600");
  expect((await locked.json()).error.code).toBe("locked_out");
});

it("refuses an unknown client", async () => {
  expect((await call({}, { ...BODY, client: "ios" })).status).toBe(422);
  expect(service).not.toHaveBeenCalled();
});

const end = (headers: Record<string, string> = {}) =>
  DELETE(
    new Request("http://arrivo.test/api/v1/auth/session", {
      method: "DELETE",
      headers: {
        "content-type": "application/json",
        "x-arrivo-client": "web",
        "sec-fetch-site": "same-origin",
        ...headers,
      },
      body: "{}",
    }),
    { params: Promise.resolve({}) }
  );

it("signs out the caller, including a session that still owes enrollment, and answers where to go", async () => {
  const response = await end();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ signedOut: true, redirectTo: "/sign-in" });
  expect(requireApiUser).toHaveBeenCalledExactlyOnceWith({ allowEnrollment: true });
  expect(signOut).toHaveBeenCalledExactlyOnceWith({ userId: "user-1" });
});

it("answers 401 without a session and ends nothing", async () => {
  requireApiUser.mockRejectedValue(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  const response = await end();
  expect(response.status).toBe(401);
  expect((await response.json()).error.code).toBe("unauthenticated");
  expect(signOut).not.toHaveBeenCalled();
});

it.each([
  ["cross-site", { "sec-fetch-site": "cross-site" }],
  ["non-JSON", { "content-type": "text/plain" }],
])("refuses a %s sign-out", async (_label, headers) => {
  const response = await end(headers);
  expect(response.status).toBe(403);
  expect((await response.json()).error.code).toBe("forbidden");
  expect(signOut).not.toHaveBeenCalled();
});

it("refuses an Idempotency-Key", async () => {
  expect((await end({ "idempotency-key": "retry-1" })).status).toBe(400);
  expect(signOut).not.toHaveBeenCalled();
});

it("answers 500 when the session cannot be ended", async () => {
  signOut.mockRejectedValue(new Error("db down"));
  expect((await end()).status).toBe(500);
});

describe("an app", () => {
  const APP_BODY = { client: "app", username: "alice", password: "pw", label: "Pixel 9" };
  const tokens = { mfaRequired: false, sessionToken: "s", deviceToken: "d" };
  const appCall = (headers: Record<string, string> = {}, body: unknown = APP_BODY) =>
    call({ "x-arrivo-client": "app", "sec-fetch-site": "", ...headers }, body);

  it("signs in with no web headers or origin metadata, answered 200 with tokens and no cookie", async () => {
    service.mockResolvedValue(tokens);
    const response = await appCall();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(tokens);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(requireApiUser).not.toHaveBeenCalled();
    expect(service).toHaveBeenCalledWith(APP_BODY, expect.any(Headers));
  });

  it("needs a label", async () => {
    expect((await appCall({}, { client: "app", username: "alice", password: "pw" })).status).toBe(422);
    expect(service).not.toHaveBeenCalled();
  });

  it("still refuses a browser's cross-site post without the app header", async () => {
    const response = await call({ "sec-fetch-site": "cross-site", "x-arrivo-client": "" }, APP_BODY);
    expect(response.status).toBe(403);
    expect(service).not.toHaveBeenCalled();
  });

  it("signs out with only its bearer token, setting no cookie", async () => {
    const response = await end({ authorization: "Bearer app-token", "x-arrivo-client": "", "sec-fetch-site": "" });
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(signOut).toHaveBeenCalledExactlyOnceWith({ userId: "user-1" });
  });

  it("refuses a bearer token sent with a session cookie", async () => {
    const response = await end({ authorization: "Bearer app-token", cookie: "arrivo_session=cookie" });
    expect(response.status).toBe(400);
    expect(signOut).not.toHaveBeenCalled();
  });
});
