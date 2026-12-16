import { apiRoute } from "@/lib/api/route";
import { updatedProfileResponse, userProfileResponse } from "@/lib/api/response/profile";
import { getProfile, updateProfile } from "@/lib/api/contract/profile";
import { getProfile as read, updateProfile as update } from "@/lib/services/profile";

export const GET = apiRoute(getProfile, ({ actor, body }) => read(actor, body), { response: userProfileResponse });

export const PATCH = apiRoute(updateProfile, ({ actor, body, replay }) => update(actor, body, replay), {
  idempotent: {},
  response: updatedProfileResponse,
});
