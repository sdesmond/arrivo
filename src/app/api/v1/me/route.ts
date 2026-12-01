import { apiRoute } from "@/lib/api/route";
import { getProfile, updateProfile } from "@/lib/api/contract/profile";
import { getProfile as read, updateProfile as update } from "@/lib/services/profile";

export const GET = apiRoute(getProfile, ({ actor, body }) => read(actor, body));

export const PATCH = apiRoute(updateProfile, ({ actor, body, replay }) => update(actor, body, replay), {
  idempotent: {},
});
