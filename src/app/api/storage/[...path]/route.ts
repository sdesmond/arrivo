import "server-only";
import { ApiError } from "@/lib/api/errors";
import { streamRoute } from "@/lib/api/stream-route";
import { requireTripRole } from "@/lib/services/trip-access";
import { getStorageAdapter, isStorageNotFoundError, isStorageOwnerNotFoundError } from "@/lib/storage/storage-adapter";
import { resolveOwningTripId } from "@/lib/storage/trip-resolution";
import { EXTENSION_MIME_TYPES, MalformedKeyError, parseUploadStorageName } from "@/lib/upload-policy";

const notFound = () => new ApiError({ status: 404, code: "not_found", message: "Resource not found." });

export const GET = streamRoute<{ path: string[] }>(async ({ actor, params }) => {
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

  try {
    const adapter = getStorageAdapter();
    const stream = await adapter.read(key);
    const extension = key.split(".").pop()!;
    const mimeType = EXTENSION_MIME_TYPES[extension];

    if (!mimeType)
      throw new ApiError({
        status: 400,
        code: "bad_request",
        message: `Unsupported storage file extension: ${extension}`,
      });

    return new Response(stream, {
      headers: {
        "Content-Type": mimeType,
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        // Avatar files are UUID-named and never rewritten, so browsers can keep them across navigations.
        ...(isAvatar ? { "Cache-Control": "private, max-age=31536000, immutable" } : {}),
      },
    });
  } catch (error) {
    if (isStorageNotFoundError(error)) throw notFound();
    throw error;
  }
});
