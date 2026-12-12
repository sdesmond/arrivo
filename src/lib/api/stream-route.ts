import "server-only";
import type { Actor } from "@/data/types";
import { carriesSessionCookie, readBearerToken } from "@/lib/session-policy";
import { requireApiUser } from "./auth";
import { ApiError, errorResponse } from "./errors";

interface StreamRouteInput<Params> {
  request: Request;
  actor: Actor;
  params: Params;
}

/**
 * For the live-update streams and stored files, which keep their addresses outside `/api/v1` and answer with bytes
 * rather than JSON. Authenticates a bearer token or the session cookie and answers every failure in the API error
 * envelope, never a redirect. There is no CSRF check, rate limit or replay: these are GETs a browser's EventSource and
 * `<img>` cannot add headers to. A stream checks the session only when it opens.
 */
export function streamRoute<Params = Record<string, string>>(
  handler: (input: StreamRouteInput<Params>) => Promise<Response>
): (request: Request, context?: { params: Promise<Params> }) => Promise<Response> {
  return async (request, context) => {
    try {
      // Same rule as `apiRoute`: two credentials leave no way to say which one is meant.
      if (readBearerToken(request.headers) !== undefined && carriesSessionCookie(request.headers))
        throw new ApiError({
          status: 400,
          code: "bad_request",
          message: "Send either a bearer token or a session cookie, not both.",
        });
      const actor = await requireApiUser();
      return await handler({ request, actor, params: (await context?.params) ?? ({} as Params) });
    } catch (error) {
      return errorResponse(error);
    }
  };
}
