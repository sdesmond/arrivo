import { apiRoute } from "@/lib/api/route";
import { noteResponse } from "@/lib/api/response/notes";
import { updateDayNote, deleteDayNote } from "@/lib/api/contract/itinerary-notes";
import { updateDayNote as update, deleteDayNote as remove } from "@/lib/services/itinerary-notes";
export const PATCH = apiRoute(
  updateDayNote,
  ({ actor, params, body, replay, expectedVersion }) => update(actor, params.noteId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true, response: noteResponse }
);
export const DELETE = apiRoute(
  deleteDayNote,
  ({ actor, params, body, replay, expectedVersion }) => remove(actor, params.noteId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true }
);
