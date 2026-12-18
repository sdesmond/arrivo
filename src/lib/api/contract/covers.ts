import { z } from "zod";
import { isHttpUrl, isUnsplashDownloadUrl, isValidCoverImageUrl, parseOwnStorageUrl } from "@/lib/url-policy";
import { MAX_COVER_IMAGE_UPLOAD_BYTES } from "@/lib/utils";
import { defineEndpoint } from "../endpoint";
const params = z.object({ tripId: z.uuid().toLowerCase() });

/** Longest photographer name the cover PUT stores; Unsplash names are far shorter. */
export const MAX_COVER_PHOTOGRAPHER_LENGTH = 200;
export const setTripCover = defineEndpoint<null>()({
  method: "PUT",
  path: "/api/v1/trips/:tripId/cover",
  status: 204,
  params,
  body: z.strictObject({
    coverImageUrl: z.string().refine((value) => {
      const stored = parseOwnStorageUrl(value);
      return isValidCoverImageUrl(value, stored?.ownerId);
    }, "Invalid cover image URL."),
    coverPhotographer: z.string().trim().min(1).max(MAX_COVER_PHOTOGRAPHER_LENGTH).nullable().optional(),
    coverPhotographerUrl: z.string().refine(isHttpUrl, "Invalid photographer URL.").nullable().optional(),
    coverDownloadUrl: z.string().refine(isUnsplashDownloadUrl, "Invalid download URL.").nullable().optional(),
  }),
});
/**
 * Uploads an image (multipart `file` part) as the trip's custom cover and clears its attribution. There is no
 * `Idempotency-Key`: an optional client ID identifies an upload retry.
 */
export const uploadTripCoverImage = defineEndpoint<null>()({
  method: "POST",
  path: "/api/v1/trips/:tripId/cover/image",
  status: 204,
  params,
  body: z.strictObject({ id: z.uuid().toLowerCase().optional() }),
  multipart: { maxFileBytes: MAX_COVER_IMAGE_UPLOAD_BYTES },
});
export const deleteTripCover = defineEndpoint<null>()({
  method: "DELETE",
  path: "/api/v1/trips/:tripId/cover",
  status: 204,
  params,
  body: z.strictObject({}),
});
