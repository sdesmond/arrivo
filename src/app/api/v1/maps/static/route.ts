import { requireApiUser } from "@/lib/api/auth";
import { getStaticMap } from "@/lib/api/contract/maps";
import { ApiError, errorResponse } from "@/lib/api/errors";
import { assertWithinRateLimit } from "@/lib/rate-limit";
import { PROVIDER_TIMED_OUT, withMapboxTimeout } from "@/lib/services/mapbox";

const MAPBOX_STATIC_STYLE = "mapbox/outdoors-v12";
const MAPBOX_STATIC_ZOOM = 10;
const MAPBOX_STATIC_SIZE = "600x400@2x";
const E2E_STUB_TILE_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==";

function tileResponse(body: BodyInit, contentType: string): Response {
  return new Response(body, {
    status: 200,
    headers: { "Cache-Control": "private, max-age=3600", "Content-Type": contentType },
  });
}

/**
 * Logs only the upstream status, a timeout or a client disconnect: a fetch error is dropped on purpose, since its
 * message or cause can carry the request URL, which holds the token.
 *
 * The timeout covers the wait for response headers; `clientSignal` also stops the body once the client goes away.
 */
async function fetchTile(url: string, clientSignal: AbortSignal): Promise<Response> {
  let outcome = "network error";
  const upstream = await withMapboxTimeout(
    (timeoutSignal) =>
      fetch(url, { headers: { Accept: "image/*" }, signal: AbortSignal.any([clientSignal, timeoutSignal]) }),
    (cause) => {
      if (cause === PROVIDER_TIMED_OUT) outcome = cause;
    }
  ).catch(() => null);
  if (!upstream?.ok || !upstream.body) {
    if (clientSignal.aborted) outcome = "client disconnected";
    console.error("[maps] Map tile request failed:", upstream?.status ?? outcome);
    throw new ApiError({ status: 502, code: "upstream_error", message: "Could not load map tile." });
  }
  return tileResponse(upstream.body, upstream.headers.get("content-type") ?? "image/jpeg");
}

// Exempt from `apiRoute` (see EXEMPT in src/lib/api/handler-coverage.test.ts): the response is an image, and the
// `<img>` that requests it cannot send `X-Arrivo-Client`, so there is no CSRF or origin check.
export async function GET(request: Request): Promise<Response> {
  try {
    // Spends the server's Mapbox quota, so it must not be an open proxy.
    const actor = await requireApiUser();
    assertWithinRateLimit("api", actor.userId);
    if (request.headers.has("idempotency-key"))
      throw new ApiError({
        status: 400,
        code: "bad_request",
        message: "Idempotency-Key is not supported for this endpoint.",
      });
    assertWithinRateLimit("mapboxStatic", actor.userId);
    const query = new URL(request.url).searchParams;
    const { lat, lng } = getStaticMap.body.parse({
      lat: query.get("lat") ?? undefined,
      lng: query.get("lng") ?? undefined,
    });
    if (process.env.E2E_MAPBOX_STUB === "true")
      return tileResponse(Buffer.from(E2E_STUB_TILE_BASE64, "base64"), "image/png");
    const token = process.env.MAPBOX_ACCESS_TOKEN;
    if (!token) {
      console.error("[maps] Map tile request failed:", "not configured");
      throw new Error("MAPBOX_ACCESS_TOKEN is not configured");
    }
    return await fetchTile(
      `https://api.mapbox.com/styles/v1/${MAPBOX_STATIC_STYLE}/static/${lng},${lat},${MAPBOX_STATIC_ZOOM}/${MAPBOX_STATIC_SIZE}?access_token=${token}`,
      request.signal
    );
  } catch (error) {
    return errorResponse(error);
  }
}
