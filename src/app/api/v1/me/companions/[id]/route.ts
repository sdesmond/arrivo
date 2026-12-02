import { apiRoute } from "@/lib/api/route";
import { deleteCompanion, updateCompanion } from "@/lib/api/contract/profile";
import { deleteCompanion as remove, updateCompanion as update } from "@/lib/services/companions";

export const PATCH = apiRoute(
  updateCompanion,
  ({ actor, params, body, replay }) => update(actor, params.id, body, replay),
  { idempotent: {} }
);

export const DELETE = apiRoute(
  deleteCompanion,
  ({ actor, params, body, replay }) => remove(actor, params.id, body, replay),
  { idempotent: {} }
);
