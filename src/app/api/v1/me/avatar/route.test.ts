// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ upload: vi.fn(), remove: vi.fn(), auth: vi.fn() }));
vi.mock("@/lib/services/profile-avatar", () => ({ uploadAvatar: mocks.upload, removeAvatar: mocks.remove }));
vi.mock("@/lib/api/auth", () => ({ requireApiUser: mocks.auth }));
vi.mock("@/lib/rate-limit", async (original) => ({
  ...(await original<typeof import("@/lib/rate-limit")>()),
  assertWithinRateLimit: vi.fn(),
}));
import { DELETE, PUT } from "./route";
import { RateLimitError } from "@/lib/rate-limit";
import { UploadInvalidError, UploadTooLargeError } from "@/lib/upload-policy";
import { MAX_AVATAR_UPLOAD_BYTES } from "@/lib/utils";
import { MULTIPART_OVERHEAD_BYTES } from "@/lib/api/endpoint";
import { ApiError } from "@/lib/api/errors";
const context = { params: Promise.resolve({}) };
const IMAGE = "/api/storage/user-avatars/user/new.webp";
function formWith(file?: File, extra: Record<string, string> = {}) {
  const form = new FormData();
  if (file) form.append("file", file);
  for (const [name, value] of Object.entries(extra)) form.append(name, value);
  return form;
}
function put(form: FormData, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/v1/me/avatar", {
    method: "PUT",
    headers: { "x-arrivo-client": "web", origin: "http://localhost", ...headers },
    body: form,
  });
}
function del(headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/v1/me/avatar", {
    method: "DELETE",
    headers: { "x-arrivo-client": "web", origin: "http://localhost", "content-type": "application/json", ...headers },
    body: "{}",
  });
}
const png = () => new File(["png-bytes"], "me.png", { type: "image/png" });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ userId: "user" });
  mocks.upload.mockResolvedValue({ image: IMAGE });
  mocks.remove.mockResolvedValue({ image: null });
});
it("PUT returns 200 {image} and forwards actor, empty body and the file", async () => {
  const response = await PUT(put(formWith(png())), context);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ image: IMAGE });
  expect(mocks.upload).toHaveBeenCalledWith({ userId: "user" }, {}, expect.any(File));
});
it("DELETE returns 200 {image:null}", async () => {
  const response = await DELETE(del(), context);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ image: null });
  expect(mocks.remove).toHaveBeenCalledWith({ userId: "user" }, {});
});
it("answers 413 for a body over the avatar policy without reading it", async () => {
  const response = await PUT(
    put(formWith(png()), { "content-length": String(MAX_AVATAR_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES + 1) }),
    context
  );
  expect(response.status).toBe(413);
  expect((await response.json()).error.code).toBe("payload_too_large");
  expect(mocks.upload).not.toHaveBeenCalled();
});
it.each([
  ["a missing file", () => formWith()],
  ["an unknown field", () => formWith(png(), { extra: "x" })],
])("answers 422 for %s", async (_label, build) => {
  const response = await PUT(put(build()), context);
  expect(response.status).toBe(422);
  expect(mocks.upload).not.toHaveBeenCalled();
});
it.each([
  [new UploadTooLargeError("too big"), 413, "payload_too_large"],
  [new UploadInvalidError("bad type"), 422, "validation_failed"],
  [new RateLimitError(12), 429, "rate_limited"],
] as const)("maps the service's %s", async (error, status, code) => {
  mocks.upload.mockRejectedValueOnce(error);
  const response = await PUT(put(formWith(png())), context);
  expect(response.status).toBe(status);
  const payload = await response.json();
  expect(payload.error.code).toBe(code);
  if (status === 429) expect(response.headers.get("Retry-After")).toBe("12");
  if (status === 422) expect(payload.error.fields.file).toEqual(["bad type"]);
});
it("answers 401 when unauthenticated", async () => {
  mocks.auth.mockRejectedValue(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  expect((await PUT(put(formWith(png())), context)).status).toBe(401);
  expect((await DELETE(del(), context)).status).toBe(401);
  expect(mocks.upload).not.toHaveBeenCalled();
});
it("rejects an Idempotency-Key with 400 on both methods", async () => {
  expect((await PUT(put(formWith(png()), { "idempotency-key": "retry" }), context)).status).toBe(400);
  expect((await DELETE(del({ "idempotency-key": "retry" }), context)).status).toBe(400);
  expect(mocks.upload).not.toHaveBeenCalled();
  expect(mocks.remove).not.toHaveBeenCalled();
});
it("answers 403 without the X-Arrivo-Client header", async () => {
  const bare = new Request("http://localhost/api/v1/me/avatar", {
    method: "PUT",
    headers: { origin: "http://localhost" },
    body: formWith(png()),
  });
  expect((await PUT(bare, context)).status).toBe(403);
});
