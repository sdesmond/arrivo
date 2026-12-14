import { apiRoute } from "@/lib/api/route";
import { reservationResponse } from "@/lib/api/response/reservations";
import { deleteReservation, getReservation, updateReservation } from "@/lib/api/contract/reservations";
import {
  deleteReservation as remove,
  getReservation as read,
  updateReservation as update,
} from "@/lib/services/reservations";

export const GET = apiRoute(getReservation, ({ actor, params, body }) => read(actor, params.reservationId, body), {
  response: reservationResponse,
});
export const PATCH = apiRoute(
  updateReservation,
  ({ actor, params, body, replay, expectedVersion }) =>
    update(actor, params.reservationId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true, response: reservationResponse }
);
export const DELETE = apiRoute(
  deleteReservation,
  ({ actor, params, body, expectedVersion }) => remove(actor, params.reservationId, body, expectedVersion),
  { ifMatch: true }
);
