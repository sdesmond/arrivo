// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const { service, requireApiUser } = vi.hoisted(() => ({ service: vi.fn(), requireApiUser: vi.fn() }));
vi.mock("@/lib/services/auth-session", () => ({ signInWithPassword: service }));
vi.mock("@/lib/api/auth", () => ({ requireApiUser, requireApiAdmin: vi.fn() }));

import { ApiError, LockedOutError } from "@/lib/api/errors";
import { POST } from "./route";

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
