// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
const { requireApiUser, requireApiAdmin, assertWithinRateLimit } = vi.hoisted(() => ({
  requireApiUser: vi.fn(),
  requireApiAdmin: vi.fn(),
  assertWithinRateLimit: vi.fn(),
}));
const { scheduleActivityMaintenance } = vi.hoisted(() => ({ scheduleActivityMaintenance: vi.fn() }));
vi.mock("@/lib/activity-maintenance", () => ({ scheduleActivityMaintenance }));
vi.mock("./auth", () => ({ requireApiUser, requireApiAdmin }));
vi.mock("@/lib/rate-limit", async (original) => ({
  ...(await original<typeof import("@/lib/rate-limit")>()),
  assertWithinRateLimit,
}));
import { apiRoute } from "./route";
import { defineResponse } from "./response/define-response";
import { defineEndpoint, MULTIPART_OVERHEAD_BYTES } from "./endpoint";
import nextConfig from "../../../next.config";
import { MAX_UPLOAD_BYTES } from "@/lib/utils";
import { AdminForbiddenError, ApiError } from "./errors";
import { RateLimitError } from "@/lib/rate-limit";
import { REQUEST_DEADLINE_MS, UPLOAD_DEADLINE_MS, remainingRequestMs } from "@/lib/request-deadline";
const endpoint = defineEndpoint<{ done: boolean }>()({
  method: "PATCH",
  path: "/api/v1/items/:id",
  params: z.object({ id: z.uuid() }),
  body: z.strictObject({ isChecked: z.boolean() }),
});
const handler = vi.fn<(input: unknown) => Promise<{ done: boolean }>>(async () => ({ done: true }));
const route = apiRoute(endpoint, handler);
const replayRoute = apiRoute(endpoint, handler, { idempotent: { expiryMs: 5000 } });
const context = { params: Promise.resolve({ id: "123e4567-e89b-12d3-a456-426614174000" }) };
it("returns declared 204 without content and forwards keyed replay context", async () => {
  const remove = vi.fn(async () => null);
  const empty = apiRoute({ ...endpoint, status: 204 }, remove, { idempotent: {} });
  const response = await empty(request(undefined, { "idempotency-key": "delete-retry" }), context);
  expect(response.status).toBe(204);
  expect(await response.text()).toBe("");
  expect(response.headers.get("content-type")).toBeNull();
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(remove).toHaveBeenCalledWith(
    expect.objectContaining({ replay: expect.objectContaining({ key: "delete-retry" }) })
  );
});
it("answers 204 for a null result only when the endpoint opts in, and 200 JSON otherwise", async () => {
  const optIn = defineEndpoint<{ done: boolean } | null>()({ ...endpoint, noContentWhenNull: true });
  const ended = { done: true };
  const empty = await apiRoute(
    optIn,
    vi.fn(async () => null)
  )(request(), context);
  expect(empty.status).toBe(204);
  expect(await empty.text()).toBe("");
  expect(empty.headers.get("cache-control")).toBe("no-store");
  const full = await apiRoute(
    optIn,
    vi.fn(async () => ended)
  )(request(), context);
  expect(full.status).toBe(200);
  expect(await full.json()).toEqual(ended);
  const plain = await apiRoute(
    defineEndpoint<{ done: boolean } | null>()({ ...endpoint }),
    vi.fn(async () => null)
  )(request(), context);
  expect(plain.status).toBe(200);
  expect(await plain.json()).toBeNull();
});
function request(body = '{"isChecked":true}', headers: Record<string, string> = {}) {
  return new Request("http://arrivo.test/api/v1/items/item", {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      "x-arrivo-client": "web",
      "sec-fetch-site": "same-origin",
      ...headers,
    },
    body,
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  requireApiUser.mockResolvedValue({ userId: "user" });
  requireApiAdmin.mockResolvedValue(undefined);
});
it("authenticates, validates, budgets, and returns no-store data", async () => {
  const response = await route(request(), context);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ done: true });
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(handler).toHaveBeenCalledWith({
    actor: { userId: "user" },
    params: await context.params,
    body: { isChecked: true },
  });
  expect(assertWithinRateLimit).toHaveBeenCalledWith("api", "user");
});
it("schedules maintenance once per authenticated request, never for public routes", async () => {
  await route(request(), context);
  expect(scheduleActivityMaintenance).toHaveBeenCalledOnce();
  scheduleActivityMaintenance.mockClear();
  const open = apiRoute(endpoint, handler, { public: true });
  await open(request(), context);
  expect(scheduleActivityMaintenance).not.toHaveBeenCalled();
});
it("answers normally when the maintenance scheduler throws", async () => {
  scheduleActivityMaintenance.mockImplementationOnce(() => {
    throw new Error("boom");
  });
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const response = await route(request(), context);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ done: true });
  expect(logged).toHaveBeenCalledWith(expect.stringContaining("maintenance schedule failed (Error)"));
  logged.mockRestore();
});
it.each(["oops", "null", "[]", "true"])("returns 400 for malformed/nonobject body %s", async (body) => {
  expect((await route(request(body), context)).status).toBe(400);
  expect(handler).not.toHaveBeenCalled();
});
it("returns 422 for field and param failures", async () => {
  expect((await route(request('{"isChecked":"true"}'), context)).status).toBe(422);
  expect((await route(request(), { params: Promise.resolve({ id: "bad" }) })).status).toBe(422);
  expect(handler).not.toHaveBeenCalled();
});
it("rejects CSRF before writes and sends no CORS", async () => {
  const response = await route(request(undefined, { "sec-fetch-site": "same-site" }), context);
  expect(response.status).toBe(403);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("access-control-allow-origin")).toBeNull();
  expect(handler).not.toHaveBeenCalled();
});
it("maps auth, limit and unexpected failures", async () => {
  requireApiUser.mockRejectedValueOnce(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  expect((await route(request(), context)).status).toBe(401);
  assertWithinRateLimit.mockImplementationOnce(() => {
    throw new RateLimitError(4);
  });
  const limited = await route(request(), context);
  expect(limited.status).toBe(429);
  expect(limited.headers.get("retry-after")).toBe("4");
  handler.mockRejectedValueOnce(new Error("secret"));
  expect((await route(request(), context)).status).toBe(500);
});

it.each([
  [401, "unauthenticated"],
  [403, "mfa_enrollment_required"],
] as const)("keeps auth %s %s JSON and no-store", async (status, code) => {
  requireApiUser.mockRejectedValueOnce(new ApiError({ status, code, message: "Authenticate." }));
  const response = await route(request(), context);
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect((await response.json()).error.code).toBe(code);
  expect(handler).not.toHaveBeenCalled();
});

it("forwards no replay context when the key header is absent", async () => {
  await replayRoute(request(), context);
  expect(handler.mock.calls[0][0]).not.toHaveProperty("replay");
});
it("forwards validated replay metadata when the key header is present", async () => {
  const response = await replayRoute(request(undefined, { "idempotency-key": " retry-1 " }), context);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(handler).toHaveBeenCalledWith({
    actor: { userId: "user" },
    params: await context.params,
    body: { isChecked: true },
    replay: {
      key: "retry-1",
      method: "PATCH",
      path: "/api/v1/items/123e4567-e89b-12d3-a456-426614174000",
      expiryMs: 5000,
    },
  });
});
it("omits expiry from replay metadata unless configured", async () => {
  await apiRoute(endpoint, handler, { idempotent: {} })(request(undefined, { "idempotency-key": "k" }), context);
  expect(handler.mock.calls[0][0]).toMatchObject({ replay: { key: "k" } });
  expect((handler.mock.calls[0][0] as { replay: object }).replay).not.toHaveProperty("expiryMs");
});
it.each(["", "   ", "a".repeat(256)])(
  "rejects invalid key %j with a 422 field error before the handler",
  async (key) => {
    const response = await replayRoute(request(undefined, { "idempotency-key": key }), context);
    expect(response.status).toBe(422);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()).error.fields["Idempotency-Key"]).toHaveLength(1);
    expect(handler).not.toHaveBeenCalled();
  }
);
it("explicitly rejects a key on a handler that does not support replay", async () => {
  const response = await route(request(undefined, { "idempotency-key": "retry-1" }), context);
  expect(response.status).toBe(400);
  expect((await response.json()).error.code).toBe("bad_request");
  expect(handler).not.toHaveBeenCalled();
});
describe("If-Match", () => {
  const matchRoute = apiRoute(endpoint, handler, { ifMatch: true });
  it("forwards the version of one strong entity-tag as expectedVersion", async () => {
    expect((await matchRoute(request(undefined, { "if-match": '"3"' }), context)).status).toBe(200);
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 3 }));
  });
  it("forwards no expectedVersion when the header is absent", async () => {
    await matchRoute(request(), context);
    expect(handler.mock.calls[0][0]).not.toHaveProperty("expectedVersion");
  });
  it.each([
    "1",
    'W/"1"',
    "*",
    '"0"',
    '"a"',
    '"1","2"',
    '"1", "2"',
    '"1.5"',
    '"-1"',
    '""',
    '"01"',
    '"9007199254740993"',
  ])("rejects malformed value %j with 400 bad_request", async (value) => {
    const response = await matchRoute(request(undefined, { "if-match": value }), context);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("bad_request");
    expect(handler).not.toHaveBeenCalled();
  });
  it("rejects the header before body or param validation", async () => {
    const stale = { "if-match": "1" };
    const invalidBody = await matchRoute(request('{"isChecked":"no"}'), context);
    expect(invalidBody.status).not.toBe(400);
    for (const response of [
      await matchRoute(request('{"isChecked":"no"}', stale), context),
      await matchRoute(request(undefined, stale), { params: Promise.resolve({ id: "bad" }) }),
    ]) {
      expect(response.status).toBe(400);
      expect((await response.json()).error.message).toContain("If-Match");
    }
    expect(handler).not.toHaveBeenCalled();
  });
  it("refuses the header on a route that has not opted in, replay routes included", async () => {
    for (const target of [route, replayRoute]) {
      const response = await target(request(undefined, { "if-match": '"1"' }), context);
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe("bad_request");
    }
    const read = apiRoute({ ...endpoint, method: "GET" }, handler);
    const readRequest = new Request("http://arrivo.test/api/v1/items/item?", {
      headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin", "if-match": '"1"' },
    });
    expect((await read(readRequest, context)).status).toBe(400);
    expect(handler).not.toHaveBeenCalled();
  });
  it("does not change the keyed replay metadata", async () => {
    const both = apiRoute(endpoint, handler, { ifMatch: true, idempotent: {} });
    await both(request(undefined, { "if-match": '"2"', "idempotency-key": "k" }), context);
    expect(handler.mock.calls[0][0]).toMatchObject({ expectedVersion: 2, replay: { key: "k" } });
  });
});
it("still enforces auth, CSRF and validation before honoring a key", async () => {
  const keyed = { "idempotency-key": "retry-1" };
  requireApiUser.mockRejectedValueOnce(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  expect((await replayRoute(request(undefined, keyed), context)).status).toBe(401);
  expect((await replayRoute(request(undefined, { ...keyed, "sec-fetch-site": "same-site" }), context)).status).toBe(
    403
  );
  expect((await replayRoute(request('{"isChecked":"no"}', keyed), context)).status).toBe(422);
  expect(handler).not.toHaveBeenCalled();
});
it("rejects an unsupported key before body or param validation", async () => {
  const keyed = { "idempotency-key": "retry-1" };
  for (const response of [
    await route(request('{"isChecked":"no"}', keyed), context),
    await route(request("oops", keyed), context),
    await route(request(undefined, keyed), { params: Promise.resolve({ id: "bad" }) }),
  ]) {
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("bad_request");
  }
  expect(handler).not.toHaveBeenCalled();
});

const uploadEndpoint = defineEndpoint<{ stored: boolean }>()({
  method: "POST",
  path: "/api/v1/items/:id/files",
  params: z.object({ id: z.uuid() }),
  body: z.strictObject({ id: z.uuid().optional() }),
  multipart: { maxFileBytes: 1024 },
});
const uploadHandler = vi.fn<(input: unknown) => Promise<{ stored: boolean }>>(async () => ({ stored: true }));
const uploadRoute = apiRoute(uploadEndpoint, uploadHandler);
const fileId = "123e4567-e89b-12d3-a456-426614174001";
function multipartRequest(
  build: (form: FormData) => void = (form) => form.append("file", new File(["%PDF-1.4"], "a.pdf")),
  headers: Record<string, string> = {}
) {
  const form = new FormData();
  build(form);
  return new Request("http://arrivo.test/api/v1/items/item/files", {
    method: "POST",
    headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin", ...headers },
    body: form,
  });
}
it.each([
  ["a JSON write", () => route(request(), context), handler, REQUEST_DEADLINE_MS],
  ["an upload", () => uploadRoute(multipartRequest(), context), uploadHandler, UPLOAD_DEADLINE_MS],
] as const)("gives %s a server deadline counted from arrival", async (_name, call, target, budget) => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(5_000);
  let remaining: number | undefined;
  (target as typeof handler).mockImplementationOnce(async () => {
    remaining = remainingRequestMs();
    return { done: true };
  });
  try {
    expect((await call()).status).toBe(200);
  } finally {
    clock.mockRestore();
  }
  expect(remaining).toBe(budget);
  expect(remainingRequestMs()).toBeUndefined();
});
it("parses one file part and named fields for a multipart endpoint", async () => {
  const response = await uploadRoute(
    multipartRequest((form) => {
      form.append("id", fileId);
      form.append("file", new File(["%PDF-1.4"], "a.pdf", { type: "application/pdf" }));
    }),
    context
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ stored: true });
  const input = uploadHandler.mock.calls[0][0] as { body: unknown; file: File };
  expect(input.body).toEqual({ id: fileId });
  expect(input.file.name).toBe("a.pdf");
  expect(input.file.type).toBe("application/pdf");
  expect(assertWithinRateLimit).toHaveBeenCalledWith("api", "user");
});
it("keeps CSRF, auth and the key rule ahead of the multipart body", async () => {
  expect((await uploadRoute(multipartRequest(undefined, { "sec-fetch-site": "same-site" }), context)).status).toBe(403);
  expect((await uploadRoute(multipartRequest(undefined, { "x-arrivo-client": "" }), context)).status).toBe(403);
  requireApiUser.mockRejectedValueOnce(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  expect((await uploadRoute(multipartRequest(), context)).status).toBe(401);
  const keyed = await uploadRoute(multipartRequest(undefined, { "idempotency-key": "k" }), context);
  expect(keyed.status).toBe(400);
  expect(uploadHandler).not.toHaveBeenCalled();
});
it("answers 413 from Content-Length before reading the body", async () => {
  const response = await uploadRoute(
    multipartRequest(undefined, { "content-length": String(1024 + MULTIPART_OVERHEAD_BYTES + 1) }),
    context
  );
  expect(response.status).toBe(413);
  expect((await response.json()).error.code).toBe("payload_too_large");
  expect(uploadHandler).not.toHaveBeenCalled();
});
it("passes a body whose Content-Length is within the limit to the handler", async () => {
  const response = await uploadRoute(multipartRequest(undefined, { "content-length": "100" }), context);
  expect(response.status).toBe(200);
});
it("rejects a body that is not valid multipart with 400", async () => {
  const request = new Request("http://arrivo.test/api/v1/items/item/files", {
    method: "POST",
    headers: {
      "x-arrivo-client": "web",
      "sec-fetch-site": "same-origin",
      "content-type": "multipart/form-data; boundary=x",
    },
    body: "not multipart",
  });
  const response = await uploadRoute(request, context);
  expect(response.status).toBe(400);
  expect((await response.json()).error.code).toBe("bad_request");
});
it.each([
  [
    "a second file part",
    (form: FormData) => {
      form.append("file", new File(["a"], "a"));
      form.append("file", new File(["b"], "b"));
    },
  ],
  [
    "a file under another name",
    (form: FormData) => {
      form.append("other", new File(["a"], "a"));
    },
  ],
  [
    "a repeated field",
    (form: FormData) => {
      form.append("file", new File(["a"], "a"));
      form.append("id", fileId);
      form.append("id", fileId);
    },
  ],
  [
    "text in the file field",
    (form: FormData) => {
      form.append("file", "text");
    },
  ],
])("rejects %s with 400", async (_label, build) => {
  const response = await uploadRoute(multipartRequest(build), context);
  expect(response.status).toBe(400);
  expect(uploadHandler).not.toHaveBeenCalled();
});
it("returns 422 for a missing file, an unknown field or a bad field value", async () => {
  const missing = await uploadRoute(
    multipartRequest((form) => form.append("id", fileId)),
    context
  );
  expect(missing.status).toBe(422);
  expect((await missing.json()).error.fields.file).toBeDefined();
  const unknown = await uploadRoute(
    multipartRequest((form) => {
      form.append("file", new File(["a"], "a"));
      form.append("extra", "1");
    }),
    context
  );
  expect(unknown.status).toBe(422);
  const badId = await uploadRoute(
    multipartRequest((form) => {
      form.append("file", new File(["a"], "a"));
      form.append("id", "nope");
    }),
    context
  );
  expect(badId.status).toBe(422);
  expect((await uploadRoute(multipartRequest(), { params: Promise.resolve({ id: "bad" }) })).status).toBe(422);
  expect(uploadHandler).not.toHaveBeenCalled();
});
it("rejects a JSON body sent to a multipart endpoint", async () => {
  const response = await uploadRoute(request("{}"), context);
  expect(response.status).toBe(400);
  expect(uploadHandler).not.toHaveBeenCalled();
});
it("does not accept a multipart body on a JSON endpoint", async () => {
  const response = await route(multipartRequest(), context);
  expect(response.status).toBe(403);
  expect(handler).not.toHaveBeenCalled();
});
it("refuses multipart on a JSON endpoint for a bearer request too", async () => {
  const response = await route(multipartRequest(undefined, { authorization: "Bearer app-token" }), context);
  expect(response.status).toBe(403);
  expect(handler).not.toHaveBeenCalled();
});
it("raises the proxy body buffer above the 25 MB document limit plus form overhead", () => {
  const raw = nextConfig.experimental?.proxyClientMaxBodySize;
  const bytes = typeof raw === "number" ? raw : Number.parseInt(String(raw), 10) * 1024 * 1024;
  expect(bytes).toBeGreaterThanOrEqual(MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES);
});

const getEndpoint = defineEndpoint<{ done: boolean }>()({
  method: "GET",
  path: "/search",
  params: z.object({}),
  body: z.strictObject({ query: z.string().min(1), page: z.coerce.number().int().min(1).optional() }),
});
const getRoute = apiRoute(getEndpoint, handler);
function getRequest(query = "query=Paris&page=2", headers: Record<string, string> = {}) {
  return new Request("http://arrivo.test/search?" + query, {
    headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin", ...headers },
  });
}
it("validates GET queries without reading JSON", async () => {
  expect((await getRoute(getRequest(), context)).status).toBe(200);
  expect(handler).toHaveBeenCalledWith({ actor: { userId: "user" }, params: {}, body: { query: "Paris", page: 2 } });
});
it("rejects repeated GET keys and invalid queries", async () => {
  expect((await getRoute(getRequest("query=Paris&query=Rome"), context)).status).toBe(400);
  expect((await getRoute(getRequest("query=Paris", { "idempotency-key": "key" }), context)).status).toBe(400);
  for (const query of ["query=", "query=Paris&page=0", "query=Paris&extra=x"])
    expect((await getRoute(getRequest(query), context)).status).toBe(422);
  expect(handler).not.toHaveBeenCalled();
});
it("authenticates and guards GET before spending budget", async () => {
  requireApiUser.mockRejectedValueOnce(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
  expect((await getRoute(getRequest(), context)).status).toBe(401);
  expect((await getRoute(getRequest(undefined, { "x-arrivo-client": "" }), context)).status).toBe(403);
  expect(assertWithinRateLimit).not.toHaveBeenCalled();
});

it("accepts static GET routes whose Next context has no params", async () => {
  const staticContext = {} as { params: Promise<Record<string, string>> };
  expect((await getRoute(getRequest(), staticContext)).status).toBe(200);
  expect(handler).toHaveBeenCalledWith({ actor: { userId: "user" }, params: {}, body: { query: "Paris", page: 2 } });
});

const etagRoute = apiRoute(getEndpoint, handler, { etag: true });
function etagRequest(headers: Record<string, string> = {}) {
  return getRequest("query=Paris", headers);
}
it("sends no ETag unless the route opts in", async () => {
  const response = await getRoute(getRequest(), context);
  expect(response.headers.get("etag")).toBeNull();
  expect(response.headers.get("cache-control")).toBe("no-store");
});
it("sends a stable strong ETag that changes with the payload", async () => {
  const first = await etagRoute(etagRequest(), context);
  const second = await etagRoute(etagRequest(), context);
  const tag = first.headers.get("etag");
  expect(tag).toMatch(/^"[0-9a-f]{64}"$/);
  expect(second.headers.get("etag")).toBe(tag);
  expect(first.headers.get("cache-control")).toBe("private, no-cache");
  handler.mockResolvedValueOnce({ done: false });
  expect((await etagRoute(etagRequest(), context)).headers.get("etag")).not.toBe(tag);
});
it("answers 304 without a body when If-None-Match matches", async () => {
  const tag = (await etagRoute(etagRequest(), context)).headers.get("etag")!;
  for (const header of [tag, `W/${tag}`, `"other", ${tag}`, "*"]) {
    const response = await etagRoute(etagRequest({ "if-none-match": header }), context);
    expect(response.status).toBe(304);
    expect(await response.text()).toBe("");
    expect(response.headers.get("etag")).toBe(tag);
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
  }
});
it("answers 200 with the payload when If-None-Match does not match", async () => {
  const response = await etagRoute(etagRequest({ "if-none-match": '"stale"' }), context);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ done: true });
});
it("keeps errors uncached and unconditional on an ETag route", async () => {
  handler.mockRejectedValueOnce(new ApiError({ status: 404, code: "not_found", message: "Not found." }));
  const response = await etagRoute(etagRequest({ "if-none-match": "*" }), context);
  expect(response.status).toBe(404);
  expect(response.headers.get("etag")).toBeNull();
});

it("passes allowEnrollment to the authenticator, and defaults it off", async () => {
  requireApiUser.mockResolvedValue({ userId: "user" });
  const body = JSON.stringify({ isChecked: true });
  const request = () =>
    new Request("http://localhost/api/v1/items/x", {
      method: "PATCH",
      headers: {
        origin: "http://localhost",
        host: "localhost",
        "content-type": "application/json",
        "x-arrivo-client": "web",
      },
      body,
    });
  await apiRoute(endpoint, handler, { allowEnrollment: true })(request(), context);
  expect(requireApiUser).toHaveBeenLastCalledWith({ allowEnrollment: true });
  await route(request(), context);
  expect(requireApiUser).toHaveBeenLastCalledWith({ allowEnrollment: undefined });
});

it("checks the admin guard only on routes that opt in, after the origin check and before the rate limit", async () => {
  await route(request(), context);
  expect(requireApiAdmin).not.toHaveBeenCalled();
  const adminRoute = apiRoute(endpoint, handler, { admin: true });
  expect((await adminRoute(request(), context)).status).toBe(200);
  expect(requireApiAdmin).toHaveBeenCalledWith({ userId: "user" });
  vi.clearAllMocks();
  requireApiUser.mockResolvedValue({ userId: "user" });
  requireApiAdmin.mockRejectedValueOnce(new AdminForbiddenError());
  const refused = await adminRoute(request(), context);
  expect(refused.status).toBe(403);
  expect((await refused.json()).error).toEqual({ code: "forbidden", message: "Admin access is required." });
  expect(assertWithinRateLimit).not.toHaveBeenCalled();
  expect(handler).not.toHaveBeenCalled();
  const crossSite = await adminRoute(request(undefined, { "sec-fetch-site": "same-site" }), context);
  expect(crossSite.status).toBe(403);
  expect(requireApiAdmin).toHaveBeenCalledTimes(1);
});

describe("public routes", () => {
  const signIn = vi.fn(async () => ({ done: true }));
  const publicRoute = apiRoute({ ...endpoint, method: "POST" }, signIn, { public: true });
  const post = (headers: Record<string, string> = {}) =>
    new Request("http://arrivo.test/api/v1/items/item", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-arrivo-client": "web",
        "sec-fetch-site": "same-origin",
        ...headers,
      },
      body: '{"isChecked":true}',
    });

  it("runs without a session or a per-user budget and hands the handler the request headers", async () => {
    const response = await publicRoute(post({ "user-agent": "probe" }), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(requireApiUser).not.toHaveBeenCalled();
    expect(assertWithinRateLimit).not.toHaveBeenCalled();
    expect(signIn).toHaveBeenCalledWith({
      headers: expect.any(Headers),
      params: await context.params,
      body: { isChecked: true },
    });
    expect((signIn.mock.calls[0] as unknown as [{ headers: Headers }])[0].headers.get("user-agent")).toBe("probe");
  });

  it.each([
    ["a cross-site request", { "sec-fetch-site": "cross-site" }],
    ["a same-site request", { "sec-fetch-site": "same-site" }],
    ["a request without the client header", { "x-arrivo-client": "" }],
    ["a form post", { "content-type": "application/x-www-form-urlencoded" }],
    ["a multipart post", { "content-type": "multipart/form-data; boundary=x" }],
    ["a text post", { "content-type": "text/plain" }],
  ])("refuses %s before the handler", async (_label, headers) => {
    const response = await publicRoute(post(headers), context);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden");
    expect(signIn).not.toHaveBeenCalled();
  });

  it("refuses an Idempotency-Key", async () => {
    expect((await publicRoute(post({ "idempotency-key": "retry" }), context)).status).toBe(400);
    expect(signIn).not.toHaveBeenCalled();
  });

  describe("webOnly", () => {
    const webOnlyRoute = apiRoute({ ...endpoint, method: "POST" }, signIn, { public: true, webOnly: true });

    it("runs a same-origin web request", async () => {
      expect((await webOnlyRoute(post(), context)).status).toBe(200);
      expect(signIn).toHaveBeenCalledOnce();
    });

    it("refuses the app client header with the client mismatch error before the handler", async () => {
      const response = await webOnlyRoute(post({ "x-arrivo-client": "app", "sec-fetch-site": "" }), context);
      expect(response.status).toBe(422);
      expect((await response.json()).error).toMatchObject({
        code: "validation_failed",
        fields: { client: ["The client must match the X-Arrivo-Client header."] },
      });
      expect(signIn).not.toHaveBeenCalled();
    });

    it("keeps the origin check for a cross-site web request", async () => {
      expect((await webOnlyRoute(post({ "sec-fetch-site": "cross-site" }), context)).status).toBe(403);
      expect(signIn).not.toHaveBeenCalled();
    });

    it("leaves a public route without the policy accepting the app header", async () => {
      const response = await publicRoute(post({ "x-arrivo-client": "app", "sec-fetch-site": "" }), context);
      expect(response.status).toBe(200);
    });
  });
});

describe("bearer and app clients", () => {
  const bearer = (headers: Record<string, string> = {}) =>
    request(undefined, {
      authorization: "Bearer app-token",
      "x-arrivo-client": "",
      "sec-fetch-site": "",
      ...headers,
    });

  it("runs a bearer request with no web headers or origin metadata", async () => {
    const response = await route(bearer(), context);
    expect(response.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });

  it("runs a bearer GET and an admin route the same way, still checking the admin guard", async () => {
    const read = apiRoute({ ...endpoint, method: "GET", body: z.object({}) }, handler);
    const get = new Request("http://arrivo.test/api/v1/items/item", { headers: { authorization: "Bearer app-token" } });
    expect((await read(get, context)).status).toBe(200);
    const admin = apiRoute(endpoint, handler, { admin: true });
    requireApiAdmin.mockRejectedValueOnce(new AdminForbiddenError());
    expect((await admin(bearer(), context)).status).toBe(403);
    expect((await admin(bearer(), context)).status).toBe(200);
  });

  it("still requires a JSON body type on a bearer write", async () => {
    const response = await route(bearer({ "content-type": "text/plain" }), context);
    expect(response.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it("answers 401 for an invalid bearer token, with no cookie fallback", async () => {
    requireApiUser.mockRejectedValueOnce(new ApiError({ status: 401, code: "unauthenticated", message: "Sign in." }));
    const response = await route(bearer(), context);
    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(handler).not.toHaveBeenCalled();
  });

  it.each(["arrivo_session=cookie"])(
    "refuses a bearer token sent with a session cookie (%s) before anything runs",
    async (cookie) => {
      const response = await route(bearer({ cookie }), context);
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe("bad_request");
      expect(requireApiUser).not.toHaveBeenCalled();
      expect(handler).not.toHaveBeenCalled();
    }
  );

  it.each([
    "arrivo_device=token",
    "authjs.session-token=cookie",
    "__Secure-authjs.session-token.0=c",
    "arrivo_session=",
  ])("lets a bearer request carry a non-session cookie (%s)", async (cookie) => {
    expect((await route(bearer({ cookie }), context)).status).toBe(200);
  });

  it("does not let the app header skip the checks of a signed-in cookie request", async () => {
    const response = await route(request(undefined, { "x-arrivo-client": "app", "sec-fetch-site": "" }), context);
    expect(response.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it("does not let a bearer header skip the checks of sign-in", async () => {
    const signIn = vi.fn(async () => ({ done: true }));
    const publicRoute = apiRoute({ ...endpoint, method: "POST" }, signIn, { public: true });
    const response = await publicRoute(
      request(undefined, { authorization: "Bearer app-token", "sec-fetch-site": "cross-site" }),
      context
    );
    expect(response.status).toBe(403);
    expect(signIn).not.toHaveBeenCalled();
  });

  describe("public sign-in with X-Arrivo-Client: app", () => {
    const signIn = vi.fn(async () => ({ done: true }));
    const publicRoute = apiRoute({ ...endpoint, method: "POST" }, signIn, { public: true });
    const app = (headers: Record<string, string> = {}) =>
      request(undefined, { "x-arrivo-client": "app", "sec-fetch-site": "", ...headers });

    it("skips the origin and web client checks", async () => {
      expect((await publicRoute(app(), context)).status).toBe(200);
      expect(signIn).toHaveBeenCalledOnce();
    });

    it("still requires a JSON body type", async () => {
      expect((await publicRoute(app({ "content-type": "multipart/form-data; boundary=x" }), context)).status).toBe(403);
      expect(signIn).not.toHaveBeenCalled();
    });
  });
});

describe("response checks", () => {
  const responseSchema = defineResponse<{ done: boolean }>()("Done", { done: z.boolean() });
  const checked = (result: unknown, status: 200 | 204 | undefined = undefined, extra = {}) =>
    apiRoute(
      { ...endpoint, ...(status ? { status } : {}) },
      vi.fn(async () => result as { done: boolean }),
      { response: responseSchema, ...extra }
    );

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sends a matching body unchanged", async () => {
    const response = await checked({ done: true })(request(), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ done: true });
  });

  it.each([
    ["wrong", { done: "yes" }, "done"],
    ["missing", {}, "done"],
    ["extra", { done: true, secret: "value" }, "secret"],
  ])("answers 500 server_error, not 422, for a %s field and logs paths only", async (_label, result, path) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await checked(result)(request(), context);
    expect(response.status).toBe(500);
    expect((await response.json()).error.code).toBe("server_error");
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain(`PATCH /api/v1/items/:id`);
    expect(logged).toContain(path);
    expect(logged).not.toContain("value");
    log.mockRestore();
  });

  it("checks nothing in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const response = await checked({ done: "yes" })(request(), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ done: "yes" });
  });

  it("checks nothing for a 204 or an opted-in null", async () => {
    expect((await checked(null, 204)(request(), context)).status).toBe(204);
    const optIn = defineEndpoint<{ done: boolean } | null>()({ ...endpoint, noContentWhenNull: true });
    const empty = apiRoute(
      optIn,
      vi.fn(async () => null),
      { response: responseSchema }
    );
    expect((await empty(request(), context)).status).toBe(204);
  });

  it("checks the body before the ETag is hashed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const getEndpoint = defineEndpoint<{ done: boolean }>()({
      method: "GET",
      path: "/api/v1/items/:id",
      params: z.object({ id: z.uuid() }),
      body: z.object({}),
    });
    const route = apiRoute(
      getEndpoint,
      vi.fn(async () => ({ done: 1 }) as unknown as { done: boolean }),
      { etag: true, response: responseSchema }
    );
    const response = await route(
      new Request("http://arrivo.test/api/v1/items/x", {
        headers: { "x-arrivo-client": "web", "sec-fetch-site": "same-origin" },
      }),
      context
    );
    expect(response.status).toBe(500);
    expect(response.headers.get("etag")).toBeNull();
  });
});
