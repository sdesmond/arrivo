import "server-only";
import { createHash } from "node:crypto";
import type { z } from "zod";
import type { Actor, IdempotentRequest } from "@/data/types";
import { MULTIPART_OVERHEAD_BYTES, type Endpoint } from "./endpoint";
import { requireApiAdmin, requireApiUser } from "./auth";
import { assertJsonContentType, assertWebMutation, assertWebRead } from "./csrf";
import { ApiError, errorResponse } from "./errors";
import { concretePath, parseIdempotencyKey } from "./idempotency";
import { checkResponse, type ResponseSchema } from "./response/define-response";
import { scheduleActivityMaintenance } from "@/lib/activity-maintenance";
import { assertWithinRateLimit } from "@/lib/rate-limit";
import { carriesSessionCookie, isAppClientRequest, readBearerToken } from "@/lib/session-policy";
import { REQUEST_DEADLINE_MS, UPLOAD_DEADLINE_MS, runWithRequestDeadline } from "@/lib/request-deadline";
interface ApiRouteOptions<Result> {
  /** Checked against the body in unit tests and the E2E build; see `checkResponse`. */
  response?: ResponseSchema<Result>;
  /** Opt in to `Idempotency-Key` replay; a keyed request to any other handler is rejected. */
  idempotent?: { expiryMs?: number };
  /** Opt in to `If-Match: "<version>"`; the handler gets `expectedVersion`. The header on any other route is rejected. */
  ifMatch?: true;
  /** GET only: send a strong `ETag` hashed from the serialized result and answer 304 on a matching `If-None-Match`. */
  etag?: boolean;
  /** Let a session that still owes MFA enrollment through; every other route answers it 403 `mfa_enrollment_required`. */
  allowEnrollment?: boolean;
  /** Require JSON and report malformed JSON and non-object bodies as body field errors. */
  requireJsonBody?: true;
  /** Admin-only: a signed-in caller who is not an app admin is refused 403 `forbidden` before anything is read. */
  admin?: true;
}
/**
 * For sign-in, which has no session yet. The origin check still runs (it is the login CSRF guard) and only JSON is
 * accepted; there is no actor and no per-user rate limit, so the handler must throttle guessing itself.
 */
interface PublicRouteOptions<Result> {
  public: true;
  response?: ResponseSchema<Result>;
  requireJsonBody?: true;
  /** Browser-only: `X-Arrivo-Client: app` is refused 422 on `client`, as a body and header that disagree are. */
  webOnly?: true;
}
interface RouteInput<Params extends z.ZodType, Body extends z.ZodType> {
  params: z.output<Params>;
  body: z.output<Body>;
}
interface SessionRouteInput<Params extends z.ZodType, Body extends z.ZodType> extends RouteInput<Params, Body> {
  actor: Actor;
  /** The `file` part of a multipart endpoint; absent for JSON endpoints. */
  file?: File;
  replay?: IdempotentRequest;
  /** The row version from `If-Match`; absent when the client sent no header. */
  expectedVersion?: number;
}
interface PublicRouteInput<Params extends z.ZodType, Body extends z.ZodType> extends RouteInput<Params, Body> {
  headers: Headers;
}
type RouteHandler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
function matchesEtag(header: string | null, etag: string): boolean {
  if (header === null) return false;
  return header.split(",").some((candidate) => {
    const value = candidate.trim();
    return value === "*" || value.replace(/^W\//, "") === etag;
  });
}
/** One strong entity-tag holding a positive integer, e.g. `"3"`; anything else is a 400. */
function parseIfMatch(header: string): number {
  const match = /^"([1-9]\d*)"$/.exec(header.trim());
  const version = match ? Number(match[1]) : NaN;
  if (!Number.isSafeInteger(version))
    throw new ApiError({
      status: 400,
      code: "bad_request",
      message: 'If-Match must be one strong entity-tag holding a row version, such as "3".',
    });
  return version;
}
/**
 * Reads one `file` part and the named string fields. Next buffers a proxied body only up to its limit and truncates
 * silently, so an oversize body is refused from Content-Length before it is read.
 */
async function readMultipart(
  request: Request,
  maxFileBytes: number
): Promise<{ fields: Record<string, string>; file: File }> {
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > maxFileBytes + MULTIPART_OVERHEAD_BYTES)
    throw new ApiError({ status: 413, code: "payload_too_large", message: "The upload is too large." });
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiError({ status: 400, code: "bad_request", message: "Malformed multipart body." });
  }
  const fields: Record<string, string> = {};
  let file: File | undefined;
  for (const [name, value] of form.entries()) {
    if (typeof value === "string") {
      if (name === "file" || name in fields)
        throw new ApiError({ status: 400, code: "bad_request", message: "Repeated or misplaced field." });
      fields[name] = value;
    } else {
      if (name !== "file" || file)
        throw new ApiError({ status: 400, code: "bad_request", message: "Expected one file part named file." });
      file = value;
    }
  }
  if (!file)
    throw new ApiError({
      status: 422,
      code: "validation_failed",
      message: "Check the submitted fields.",
      fields: { file: ["A file is required."] },
    });
  return { fields, file };
}
export function apiRoute<Result, Params extends z.ZodType, Body extends z.ZodType>(
  endpoint: Endpoint<Result, Params, Body>,
  handler: (input: PublicRouteInput<Params, Body>) => Promise<Result>,
  options: PublicRouteOptions<Result>
): RouteHandler;
export function apiRoute<Result, Params extends z.ZodType, Body extends z.ZodType>(
  endpoint: Endpoint<Result, Params, Body>,
  handler: (input: SessionRouteInput<Params, Body>) => Promise<Result>,
  options?: ApiRouteOptions<Result>
): RouteHandler;
export function apiRoute<Result, Params extends z.ZodType, Body extends z.ZodType>(
  endpoint: Endpoint<Result, Params, Body>,
  handler:
    | ((input: PublicRouteInput<Params, Body>) => Promise<Result>)
    | ((input: SessionRouteInput<Params, Body>) => Promise<Result>),
  options: ApiRouteOptions<Result> & { public?: true; webOnly?: true } = {}
): RouteHandler {
  function invalidJson(message: string): ApiError {
    return options.requireJsonBody
      ? new ApiError({
          status: 422,
          code: "validation_failed",
          message: "Check the submitted fields.",
          fields: { body: [message] },
        })
      : new ApiError({ status: 400, code: "bad_request", message });
  }

  const budgetMs = endpoint.multipart ? UPLOAD_DEADLINE_MS : REQUEST_DEADLINE_MS;
  return (request: Request, context: { params: Promise<Record<string, string>> }): Promise<Response> =>
    runWithRequestDeadline(budgetMs, () => handle(request, context));
  async function handle(request: Request, context: { params: Promise<Record<string, string>> }): Promise<Response> {
    try {
      const bearer = readBearerToken(request.headers) !== undefined;
      // Two credentials leave no way to say which one is meant, and the cookie one would need the checks the bearer skips.
      if (bearer && carriesSessionCookie(request.headers))
        throw new ApiError({
          status: 400,
          code: "bad_request",
          message: "Send either a bearer token or a session cookie, not both.",
        });
      if (options.public && options.webOnly && isAppClientRequest(request.headers))
        throw new ApiError({
          status: 422,
          code: "validation_failed",
          message: "Check the submitted fields.",
          fields: { client: ["The client must match the X-Arrivo-Client header."] },
        });
      const actor = options.public ? undefined : await requireApiUser({ allowEnrollment: options.allowEnrollment });
      // A bearer token or `X-Arrivo-Client: app` is something a browser cannot attach to a cross-site request without
      // a preflight (and there is no CORS), so the cookie-era origin checks have nothing to guard. Sign-in has no
      // token yet, so the header alone stands for an app there; the service refuses a body that disagrees with it.
      const appRequest = options.public ? isAppClientRequest(request.headers) : bearer;
      if (appRequest) {
        if (endpoint.method !== "GET") assertJsonContentType(request, !options.requireJsonBody && !options.public);
      } else if (endpoint.method === "GET") assertWebRead(request);
      else assertWebMutation(request, !options.requireJsonBody && !options.public);
      if (actor) {
        if (options.admin) await requireApiAdmin(actor);
        assertWithinRateLimit("api", actor.userId);
        // App-only instances never render a web layout, so authenticated API traffic keeps the sweep running. Throttled
        // per process, and a failure here must never touch the response.
        try {
          scheduleActivityMaintenance();
        } catch (error) {
          console.error(
            `[api-route] maintenance schedule failed (${error instanceof Error ? error.name : "UnknownError"})`
          );
        }
      }
      const header = request.headers.get("idempotency-key");
      if (header !== null && (endpoint.method === "GET" || !options.idempotent))
        throw new ApiError({
          status: 400,
          code: "bad_request",
          message: "Idempotency-Key is not supported for this endpoint.",
        });
      const ifMatch = request.headers.get("if-match");
      if (ifMatch !== null && !options.ifMatch)
        throw new ApiError({
          status: 400,
          code: "bad_request",
          message: "If-Match is not supported for this endpoint.",
        });
      const expectedVersion = ifMatch === null ? undefined : parseIfMatch(ifMatch);
      const params = endpoint.params.parse((await context.params) ?? {});
      let file: File | undefined;
      let raw: unknown;
      if (endpoint.method === "GET") {
        const fields: Record<string, string> = Object.create(null);
        for (const [name, value] of new URL(request.url).searchParams) {
          if (Object.hasOwn(fields, name))
            throw new ApiError({ status: 400, code: "bad_request", message: "Repeated query field." });
          fields[name] = value;
        }
        raw = fields;
      } else if (endpoint.multipart) {
        ({ fields: raw, file } = await readMultipart(request, endpoint.multipart.maxFileBytes));
      } else {
        try {
          raw = await request.json();
        } catch {
          throw invalidJson("Malformed JSON body.");
        }
        if (raw === null || typeof raw !== "object" || Array.isArray(raw))
          throw invalidJson("Expected an object body.");
      }
      const body = endpoint.body.parse(raw);
      let replay: IdempotentRequest | undefined;
      if (header !== null && options.idempotent) {
        replay = {
          key: parseIdempotencyKey(header)!,
          method: endpoint.method,
          path: concretePath(endpoint.path, params as Record<string, string>),
          ...(options.idempotent.expiryMs === undefined ? {} : { expiryMs: options.idempotent.expiryMs }),
        };
      }
      const result = actor
        ? await (handler as (input: SessionRouteInput<Params, Body>) => Promise<Result>)({
            actor,
            params,
            body,
            ...(file ? { file } : {}),
            ...(replay ? { replay } : {}),
            ...(expectedVersion === undefined ? {} : { expectedVersion }),
          })
        : await (handler as (input: PublicRouteInput<Params, Body>) => Promise<Result>)({
            headers: request.headers,
            params,
            body,
          });
      if (endpoint.status === 204 || (endpoint.noContentWhenNull && result === null))
        return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
      if (options.response) checkResponse(options.response, result, `${endpoint.method} ${endpoint.path}`);
      if (options.etag && endpoint.method === "GET") {
        const serialized = JSON.stringify(result);
        const etag = `"${createHash("sha256").update(serialized).digest("hex")}"`;
        const headers = { ETag: etag, "Cache-Control": "private, no-cache" };
        if (matchesEtag(request.headers.get("if-none-match"), etag))
          return new Response(null, { status: 304, headers });
        return new Response(serialized, { headers: { ...headers, "Content-Type": "application/json" } });
      }
      return Response.json(result, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return errorResponse(error);
    }
  }
}
