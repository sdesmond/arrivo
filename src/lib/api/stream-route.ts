import "server-only";
import type { Actor } from "@/data/types";
import { requireApiUser } from "./auth";
import { assertSingleCredential } from "./csrf";
import { errorResponse } from "./errors";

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
      assertSingleCredential(request.headers);
      const actor = await requireApiUser();
      return await handler({ request, actor, params: (await context?.params) ?? ({} as Params) });
    } catch (error) {
      return errorResponse(error);
    }
  };
}
