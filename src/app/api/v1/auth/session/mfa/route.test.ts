// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { service, requireApiUser } = vi.hoisted(() => ({ service: vi.fn(), requireApiUser: vi.fn() }));
vi.mock("@/lib/services/auth-session", () => ({ signInWithMfaCode: service }));
vi.mock("@/lib/api/auth", () => ({ requireApiUser, requireApiAdmin: vi.fn() }));

import { ApiError, LockedOutError } from "@/lib/api/errors";
import { POST } from "./route";

const BODY = { client: "web", code: "123456", remember: true };
const call = (headers: Record<string, string> = {}, body: unknown = BODY) =>
  POST(
    new Request("http://arrivo.test/api/v1/auth/session/mfa", {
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
  service.mockResolvedValue(null);
});

it("finishes a sign-in for a caller who has no session, answering 204", async () => {
  const response = await call({ "user-agent": "probe" });
  expect(response.status).toBe(204);
  expect(response.headers.get("cache-control")).toBe("no-store");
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

it.each([
  ["sign_in_expired", "Your sign-in timed out. Enter your username and password again."],
  ["invalid_code", "That code didn't work. Try again."],
])("answers 401 %s", async (code, message) => {
  service.mockRejectedValueOnce(new ApiError({ status: 401, code, message }));
  const response = await call();
  expect(response.status).toBe(401);
  expect((await response.json()).error).toEqual({ code, message });
});

it("answers a lockout 429 with Retry-After", async () => {
  service.mockRejectedValueOnce(new LockedOutError("Too many attempts. Try again in 1 minute.", 60));
  const response = await call();
  expect(response.status).toBe(429);
  expect(response.headers.get("retry-after")).toBe("60");
  expect((await response.json()).error.code).toBe("locked_out");
});

it("refuses a ticket sent in the body", async () => {
  expect((await call({}, { ...BODY, mfaTicket: "forged" })).status).toBe(422);
  expect(service).not.toHaveBeenCalled();
});

describe("an app", () => {
  const APP_BODY = { client: "app", code: "123456", mfaTicket: "ticket", label: "Pixel 9" };
  // No web headers or origin metadata, and no cookie.
  const appCall = (body: unknown = APP_BODY) => call({ "x-arrivo-client": "app", "sec-fetch-site": "" }, body);

  it("is answered 200 with its tokens and no cookie", async () => {
    const tokens = { mfaRequired: false, sessionToken: "s", deviceToken: "d" };
    service.mockResolvedValue(tokens);
    const response = await appCall();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(tokens);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(service).toHaveBeenCalledWith(APP_BODY, expect.any(Headers));
  });

  it("needs the ticket and a label in the body", async () => {
    expect((await appCall({ client: "app", code: "123456", label: "Pixel 9" })).status).toBe(422);
    expect((await appCall({ client: "app", code: "123456", mfaTicket: "ticket" })).status).toBe(422);
    expect(service).not.toHaveBeenCalled();
  });

  it("still refuses a non-JSON post", async () => {
    expect((await call({ "x-arrivo-client": "app", "content-type": "text/plain" }, APP_BODY)).status).toBe(403);
    expect(service).not.toHaveBeenCalled();
  });
});
