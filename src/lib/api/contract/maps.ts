import { z } from "zod";
import { MAP_TILE_COVER_PATH } from "@/lib/url-policy";
import { defineEndpoint } from "../endpoint";

/** A required query value that is a finite number within `-limit` to `limit`. */
function coordinate(limit: number) {
  const message = `Must be a number from -${limit} to ${limit}.`;
  // The blank check matters: `Number("")` is 0, which would pass as the equator or meridian.
  return z
    .string(message)
    .refine((value) => value.trim() !== "" && Math.abs(Number(value)) <= limit, message)
    .transform(Number);
}

/**
 * Streams a map tile image rather than JSON, so its route is exempt from `apiRoute`. Extra query fields are ignored.
 */
export const getStaticMap = defineEndpoint<Blob>()({
  method: "GET",
  path: MAP_TILE_COVER_PATH,
  params: z.object({}),
  body: z.object({ lat: coordinate(90), lng: coordinate(180) }),
});
