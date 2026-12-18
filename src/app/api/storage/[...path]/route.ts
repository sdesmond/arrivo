import "server-only";
import { ApiError, errorResponse } from "@/lib/api/errors";
import { matchesEtag } from "@/lib/api/etag";
import { streamRoute } from "@/lib/api/stream-route";
import { requireTripRole } from "@/lib/services/trip-access";
import { parseByteRange, type ByteRange } from "@/lib/storage/byte-range";
import { getStorageAdapter, isStorageNotFoundError, isStorageOwnerNotFoundError } from "@/lib/storage/storage-adapter";
import { resolveOwningTripId } from "@/lib/storage/trip-resolution";
import { EXTENSION_MIME_TYPES, MalformedKeyError, parseUploadStorageName } from "@/lib/upload-policy";

const notFound = () => new ApiError({ status: 404, code: "not_found", message: "Resource not found." });

function rangeNotSatisfiable(size: number): Response {
  const response = errorResponse(
    new ApiError({ status: 416, code: "range_not_satisfiable", message: "The requested range is outside the file." })
  );
  response.headers.set("Content-Range", `bytes */${size}`);
  return response;
}

export const GET = streamRoute<{ path: string[] }>(async ({ request, actor, params }) => {
  const key = params.path.join("/");

  let tripId: string | undefined;
  let isAvatar = false;
  try {
    // Avatars belong to a user, not a trip: any signed-in user may read them.
    isAvatar = parseUploadStorageName(key).scope === "user-avatar";
    if (!isAvatar) {
      tripId = await resolveOwningTripId(key);
    }
  } catch (error) {
    if (error instanceof MalformedKeyError)
      throw new ApiError({ status: 400, code: "bad_request", message: "Malformed storage key." });
    // The event or reservation behind the key is gone and no document row keeps the file reachable.
    if (isStorageOwnerNotFoundError(error)) throw notFound();
    throw error;
  }

  if (tripId !== undefined) {
    await requireTripRole(tripId, actor.userId, "viewer");
  }

  const extension = key.split(".").pop()!;
  const mimeType = EXTENSION_MIME_TYPES[extension];
  if (!mimeType)
    throw new ApiError({
      status: 400,
      code: "bad_request",
      message: `Unsupported storage file extension: ${extension}`,
    });

  try {
    const adapter = getStorageAdapter();
    const { size, modifiedAt } = await adapter.stat(key);
    // Stored files are UUID-named and never rewritten, so size and time identify the bytes without hashing them.
    const etag = `"${size.toString(16)}-${modifiedAt.getTime().toString(16)}"`;
    const validators = {
      ETag: etag,
      // Avatar files are UUID-named and never rewritten, so browsers can keep them across navigations.
      ...(isAvatar ? { "Cache-Control": "private, max-age=31536000, immutable" } : {}),
    };

    if (matchesEtag(request.headers.get("if-none-match"), etag))
      return new Response(null, { status: 304, headers: validators });

    // Range is defined for GET only. A stale `If-Range` means the client's partial copy is of other bytes.
    const rangeHeader = request.method === "GET" ? request.headers.get("range") : null;
    const ifRange = request.headers.get("if-range");
    const range: ByteRange =
      rangeHeader !== null && (ifRange === null || ifRange === etag)
        ? parseByteRange(rangeHeader, size)
        : { kind: "ignore" };
    if (range.kind === "unsatisfiable") return rangeNotSatisfiable(size);

    const headers = {
      ...validators,
      "Content-Type": mimeType,
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Accept-Ranges": "bytes",
    };

    // Next answers HEAD with this handler.
    if (request.method === "HEAD") return new Response(null, { headers });

    if (range.kind === "range") {
      const { start, end } = range;
      return new Response(await adapter.read(key, { start, end }), {
        status: 206,
        headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}` },
      });
    }

    return new Response(await adapter.read(key), { headers });
  } catch (error) {
    if (isStorageNotFoundError(error)) throw notFound();
    throw error;
  }
});
