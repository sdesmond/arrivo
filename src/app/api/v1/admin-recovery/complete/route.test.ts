// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const { service, requireApiUser } = vi.hoisted(() => ({ service: vi.fn(), requireApiUser: vi.fn() }));
vi.mock("@/lib/services/admin-recovery", () => ({ finishAdminRecovery: service }));
vi.mock("@/lib/api/auth", () => ({ requireApiUser, requireApiAdmin: vi.fn() }));

import { ApiError } from "@/lib/api/errors";
import { POST } from "./route";

const BODY = { client: "web", password: "password123", confirmPassword: "password123", code: "123456" };
const call = (headers: Record<string, string> = {}, body: unknown = BODY) =>
  POST(
    new Request("http://arrivo.test/api/v1/admin-recovery/complete", {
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
  service.mockResolvedValue({ recoveryCodes: ["aaaaa-bbbbb"] });
});

it("completes recovery for a caller with no session, passing the body and request headers on", async () => {
  const response = await call({ "user-agent": "probe" });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ recoveryCodes: ["aaaaa-bbbbb"] });
  expect(requireApiUser).not.toHaveBeenCalled();
  expect(service).toHaveBeenCalledWith(BODY, expect.any(Headers));
  expect(service.mock.calls[0][1].get("user-agent")).toBe("probe");
});

it.each([
  ["cross-site", { "sec-fetch-site": "cross-site" }],
  ["non-JSON", { "content-type": "text/plain" }],
])("refuses a %s post without saving anything", async (_label, headers) => {
  expect((await call(headers)).status).toBe(403);
  expect(service).not.toHaveBeenCalled();
});

it("refuses an unknown client, a token or an extra field", async () => {
  expect((await call({}, { ...BODY, client: "ios" })).status).toBe(422);
  expect((await call({}, { ...BODY, token: "forged" })).status).toBe(422);
  expect(service).not.toHaveBeenCalled();
});

it.each([
  [404, "not_found", "This recovery link can't be used."],

  [503, "server_error", "Something went wrong. Try again."],
  [503, "password_policy_unavailable", "Password rules are unavailable."],
])("answers %i %s from the service", async (status, code, message) => {
  service.mockRejectedValue(new ApiError({ status, code, message }));
  const response = await call();
  expect(response.status).toBe(status);
  expect((await response.json()).error).toMatchObject({ code, message });
});

it("answers 422 with the field and the rules", async () => {
  service.mockRejectedValue(
    new ApiError({
      status: 422,
      code: "validation_failed",
      message: "Passwords do not match.",
      fields: { confirmPassword: ["Passwords do not match."] },
      policy: { minLength: 8 } as never,
    })
  );
  const { error } = await (await call()).json();
  expect(error.fields).toEqual({ confirmPassword: ["Passwords do not match."] });
  expect(error.policy).toEqual({ minLength: 8 });
});
