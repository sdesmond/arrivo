// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireApiUser } = vi.hoisted(() => ({ requireApiUser: vi.fn() }));
vi.mock("./auth", () => ({ requireApiUser }));

import { ApiError } from "./errors";
import { streamRoute } from "./stream-route";
import { TripForbiddenError, TripNotFoundError } from "@/lib/services/trip-access";

const unauthenticated = new ApiError({ status: 401, code: "unauthenticated", message: "Sign in to continue." });

function context(params: Record<string, string> = {}) {
  return { params: Promise.resolve(params) };
}

function request(headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/stream", { headers });
}

async function errorCode(response: Response) {
  return ((await response.json()) as { error: { code: string } }).error.code;
}

describe("streamRoute", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireApiUser.mockResolvedValue({ userId: "user-1" });
  });

  it("hands the actor, request and awaited params to the handler and returns its response untouched", async () => {
    const answer = new Response("body", { headers: { "Content-Type": "text/event-stream" } });
    const handler = vi.fn().mockResolvedValue(answer);
    const incoming = request({ cookie: "arrivo_session=token" });

    const response = await streamRoute<{ tripId: string }>(handler)(incoming, {
      params: Promise.resolve({ tripId: "trip-1" }),
    });

    expect(response).toBe(answer);
    expect(handler).toHaveBeenCalledWith({
      request: incoming,
      actor: { userId: "user-1" },
      params: { tripId: "trip-1" },
    });
    expect(requireApiUser).toHaveBeenCalledWith();
  });

  it("accepts a bearer token alone", async () => {
    const handler = vi.fn().mockResolvedValue(new Response("ok"));

    const response = await streamRoute(handler)(request({ authorization: "Bearer app-token" }), context());

    expect(response.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });

  it("passes empty params when the route has no context", async () => {
    const handler = vi.fn().mockResolvedValue(new Response("ok"));

    await streamRoute(handler)(request());

    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ params: {} }));
  });

  it("answers 400 bad_request for a bearer token and a session cookie together, before resolving a session", async () => {
    const handler = vi.fn();

    const response = await streamRoute(handler)(
      request({ authorization: "Bearer app-token", cookie: "arrivo_session=token" }),
      context()
    );

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("bad_request");
    expect(requireApiUser).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  it("answers 401 unauthenticated in the error envelope, not a redirect", async () => {
    requireApiUser.mockRejectedValue(unauthenticated);
    const handler = vi.fn();

    const response = await streamRoute(handler)(request(), context());

    expect(response.status).toBe(401);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await errorCode(response)).toBe("unauthenticated");
    expect(handler).not.toHaveBeenCalled();
  });

  it("answers 403 mfa_enrollment_required for a session still owing enrollment", async () => {
    requireApiUser.mockRejectedValue(
      new ApiError({ status: 403, code: "mfa_enrollment_required", message: "Complete MFA enrollment to continue." })
    );

    const response = await streamRoute(vi.fn())(request(), context());

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("mfa_enrollment_required");
  });

  it("maps a handler's TripNotFoundError to 404 not_found", async () => {
    const response = await streamRoute(vi.fn().mockRejectedValue(new TripNotFoundError()))(request(), context());

    expect(response.status).toBe(404);
    expect(await errorCode(response)).toBe("not_found");
  });

  it("maps a handler's TripForbiddenError to 403 forbidden", async () => {
    const response = await streamRoute(vi.fn().mockRejectedValue(new TripForbiddenError("editor")))(
      request(),
      context()
    );

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("forbidden");
  });

  it("maps an ApiError thrown by the handler to its own status and code", async () => {
    const handler = vi.fn().mockRejectedValue(new ApiError({ status: 400, code: "bad_request", message: "Bad key." }));

    const response = await streamRoute(handler)(request(), context());

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("bad_request");
  });

  it("answers an unexpected handler error 500 server_error without leaking its message", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await streamRoute(vi.fn().mockRejectedValue(new Error("disk failure")))(request(), context());

    expect(response.status).toBe(500);
    expect(await errorCode(response)).toBe("server_error");
  });
});
