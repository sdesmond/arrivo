import "server-only";
import { z } from "zod";
import type { TripEvent } from "@/data/types";
import { defineResponse, OMIT } from "./define-response";

/** What `PATCH /api/v1/events/:eventId` sends: the mapped row. The nested and derived fields are never filled. */
export const eventResponse = defineResponse<TripEvent>()("TripEvent", {
  version: z.number().int().min(1),
  id: z.uuid(),
  tripId: z.uuid().optional(),
  dayId: z.uuid().optional(),
  name: z.string(),
  note: z.string().optional(),
  startAt: z.iso.datetime().optional(),
  endAt: z.iso.datetime().optional(),
  displacedDate: z.iso.date().optional(),
  location: OMIT,
  locationName: z.string().optional(),
  locationAddress: z.string().optional(),
  locationLat: z.number().optional(),
  locationLng: z.number().optional(),
  expense: OMIT,
  confirmationNumber: z.string().optional(),
  docs: OMIT,
  position: z.number().int(),
  linkedReservationId: OMIT,
  reservationType: OMIT,
  createdAt: OMIT,
  updatedAt: OMIT,
});
