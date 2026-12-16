import { API_META } from "@/lib/api/contract/meta";
import { errorResponse } from "@/lib/api/errors";
import { checkResponse } from "@/lib/api/response/define-response";
import { metaResponse } from "@/lib/api/response/meta";

// Unauthenticated by design (`/api/v1` is in PUBLIC_PATHS in src/proxy.ts) so a client can discover the API before
// signing in, so it is exempt from `apiRoute` and checks its own response; every exemption is listed in EXEMPT in
// src/lib/api/handler-coverage.test.ts.
export function GET() {
  try {
    checkResponse(metaResponse, API_META, "GET /api/v1/meta");
  } catch (error) {
    return errorResponse(error);
  }
  return Response.json(API_META, { headers: { "Cache-Control": "no-store" } });
}
