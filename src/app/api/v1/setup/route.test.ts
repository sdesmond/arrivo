// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const { service, requireApiUser } = vi.hoisted(() => ({ service: vi.fn(), requireApiUser: vi.fn() }));
vi.mock("@/lib/services/app-setup", () => ({ createFirstAdmin: service }));
vi.mock("@/lib/api/auth", () => ({ requireApiUser, requireApiAdmin: vi.fn() }));

import { ApiError } from "@/lib/api/errors";
import { POST } from "./route";

const BODY = {
  client: "web",
  username: "admin",
  name: "Admin",
  password: "password123",
  confirmPassword: "password123",
};
const call = (headers: Record<string, string> = {}, body: unknown = BODY) =>
  POST(
    new Request("http://arrivo.test/api/v1/setup", {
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
  service.mockResolvedValue(undefined);
});

it("creates the admin for a caller with no session, passing the body and request headers on", async () => {
  const response = await call({ "accept-language": "en-GB" });
  expect(response.status).toBe(204);
  expect(requireApiUser).not.toHaveBeenCalled();
  expect(service).toHaveBeenCalledWith(BODY, expect.any(Headers));
  expect(service.mock.calls[0][1].get("accept-language")).toBe("en-GB");
});

it.each([
  ["cross-site", { "sec-fetch-site": "cross-site" }],
  ["non-JSON", { "content-type": "text/plain" }],
])("refuses a %s post without creating anyone", async (_label, headers) => {
  const response = await call(headers);
  expect(response.status).toBe(403);
  expect(service).not.toHaveBeenCalled();
});

it("refuses the app client header with 422 on client before the service runs", async () => {
  const response = await call({ "x-arrivo-client": "app", "sec-fetch-site": "" });
  expect(response.status).toBe(422);
  expect((await response.json()).error).toMatchObject({
    code: "validation_failed",
    fields: { client: ["The client must match the X-Arrivo-Client header."] },
  });
  expect(service).not.toHaveBeenCalled();
});

it("refuses an unknown client or an extra field", async () => {
  expect((await call({}, { ...BODY, client: "ios" })).status).toBe(422);
  expect((await call({}, { ...BODY, keepSignedIn: false })).status).toBe(422);
  expect(service).not.toHaveBeenCalled();
});

it("answers 409 when setup is already complete", async () => {
  service.mockRejectedValue(
    new ApiError({ status: 409, code: "conflict", message: "Setup is already complete. Sign in to continue." })
  );
  const response = await call();
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatchObject({
    code: "conflict",
    message: "Setup is already complete. Sign in to continue.",
  });
});

it("answers 422 with the field and the rules, and 503 when the rules are unreadable", async () => {
  service.mockRejectedValueOnce(
    new ApiError({
      status: 422,
      code: "validation_failed",
      message: "Password must be 8 to 20 characters.",
      fields: { password: ["Password must be 8 to 20 characters."] },
      policy: { minLength: 8 } as never,
    })
  );
  const refused = await call();
  expect(refused.status).toBe(422);
  const { error } = await refused.json();
  expect(error.fields).toEqual({ password: ["Password must be 8 to 20 characters."] });
  expect(error.policy).toEqual({ minLength: 8 });

  service.mockRejectedValueOnce(
    new ApiError({ status: 503, code: "password_policy_unavailable", message: "Password rules are unavailable." })
  );
  expect((await call()).status).toBe(503);
});
