import { apiRoute } from "@/lib/api/route";
import { tripNoteResponse } from "@/lib/api/response/notes";
import { updateTripNote, deleteTripNote } from "@/lib/api/contract/trip-notes";
import { updateTripNote as update, deleteTripNote as remove } from "@/lib/services/trip-notes";
export const PATCH = apiRoute(
  updateTripNote,
  ({ actor, params, body, replay, expectedVersion }) => update(actor, params.noteId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true, response: tripNoteResponse }
);
export const DELETE = apiRoute(
  deleteTripNote,
  ({ actor, params, body, replay, expectedVersion }) => remove(actor, params.noteId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true }
);
