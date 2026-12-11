import { apiRoute } from "@/lib/api/route";
import { updateEvent, deleteEvent } from "@/lib/api/contract/events";
import { eventResponse } from "@/lib/api/response/events";
import { updateEvent as update, deleteEvent as remove } from "@/lib/services/events";
export const PATCH = apiRoute(
  updateEvent,
  ({ actor, params, body, replay, expectedVersion }) => update(actor, params.eventId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true, response: eventResponse }
);
export const DELETE = apiRoute(
  deleteEvent,
  ({ actor, params, body, replay, expectedVersion }) => remove(actor, params.eventId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true }
);
